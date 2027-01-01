import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ORG_ID } from '@sillplate/config';
import { sql } from 'kysely';
import { createLogin } from '../src/accounts/login.ts';
import { settlePublicRead } from '../src/accounts/public-read.ts';
import { createApp } from '../src/app.js';
import { openOrg } from '../src/org.ts';
import { TENANT_TABLES } from '../src/pg/migrations/0001-init.ts';
import { SnapshotCache } from '../src/snapshot.ts';
import { loadUi } from '../src/web/ui.js';
import { openTestDatabase, request, testConfig, META } from './helpers.js';
import { MODES, testDb } from './pg.js';

const A = DEFAULT_ORG_ID;
const B = '01900000-0000-7000-8000-000000000002';
const FILE = 'rules/a/a.md';
const TABLES = [...TENANT_TABLES, 'org_setting'];

/** 두 조직에 번호와 경로가 같고 내용이 다른 데이터를 넣는다. 캐시는 함께 쓴다. */
async function two(t, mode) {
  const db = await testDb(t, { mode });
  const database = await openTestDatabase(db);
  const cache = new SnapshotCache();
  const orgs = {};
  for (const [name, id] of [['A', A], ['B', B]]) {
    const org = openOrg({ tenant: database.tenant(id), cache });
    await settlePublicRead(database.tenant(id), name === 'A', { adopted: true, completed: true });
    await org.store.commit({ ...META, message: `${name} 의 것`, changes: { [FILE]: `# secret-${name}\n` } });
    const token = await org.tokens.issue({ name: 'same-name', scope: 'propose' });
    const proposal = await org.proposals.submit({ title: `${name} 의 제안`, tokenId: token.id, author: 'same-name', changes: [{ path: 'rules/a/b.md', content: Buffer.from(`${name}\n`), base: null }] });
    const form = await org.forms.create({ tokenId: null, revision: 1, payload: { secret: `form-${name}` } });
    orgs[name] = { org, token, proposal, form };
  }
  return { db, database, ...orgs };
}

for (const mode of MODES) {
  test(`번호와 경로와 이름이 같아도 조직마다 자기 것만 보인다: ${mode}`, async t => {
    const s = await two(t, mode);
    for (const [name, other] of [['A', 'B'], ['B', 'A'], ['A', 'B']]) {
      const { org, token, proposal, form } = s[name];
      assert.deepEqual([proposal.id, token.id, (await org.head()).rev], [1, 1, 1]);
      assert.equal((await org.head()).read(FILE).toString(), `# secret-${name}\n`);
      assert.equal((await org.snapshot(1)).read(FILE).toString(), `# secret-${name}\n`);
      assert.deepEqual((await org.store.revisions()).map(r => r.message), [`${name} 의 것`]);
      assert.deepEqual((await org.proposals.list()).map(p => p.title), [`${name} 의 제안`]);
      assert.equal((await org.tokens.list()).length, 1);
      assert.equal(await org.tokens.verify(s[other].token.token), null);
      assert.equal(await org.forms.load(s[other].form.id), null);
      assert.equal(await org.forms.checkLink(s[other].form.id, s[other].form.link), null);
      assert.equal(await org.forms.finish(s[other].form.id, 'cancelled'), false);
      assert.equal((await org.forms.load(form.id)).payload.secret, `form-${name}`);
      const foreign = (await s[other].org.head()).hash(FILE);
      assert.equal((await org.store.contentsByHash([foreign])).size, 0);
      assert.equal(await org.store.lastRevisionWithHash(FILE, foreign), null);
    }
  });

  test(`남의 행은 고치거나 지울 수 없고, 남의 조직으로 넣거나 옮길 수 없다: ${mode}`, async t => {
    const s = await two(t, mode);
    const before = Object.fromEntries(await Promise.all(TABLES.map(async n => [n, await s.db.sql(`SELECT * FROM ${n} WHERE org_id = $1`, [B])])));
    const inA = work => s.database.tenant(A).run(({ trx }) => work(trx));
    for (const n of TABLES) {
      const table = sql.table(n);
      assert.ok(before[n].length > 0, n);
      const seen = await inA(trx => sql`SELECT count(*)::int AS n FROM ${table} WHERE org_id = ${B}`.execute(trx));
      assert.equal(seen.rows[0].n, 0, n);
      for (const change of [sql`UPDATE ${table} SET org_id = org_id WHERE org_id = ${B}`, sql`DELETE FROM ${table} WHERE org_id = ${B}`]) {
        assert.equal((await inA(trx => change.execute(trx))).numAffectedRows, 0n, n);
      }
      await assert.rejects(inA(trx => sql`UPDATE ${table} SET org_id = ${B}`.execute(trx)), /row-level security/, n);
      assert.deepEqual(await s.db.sql(`SELECT * FROM ${n} WHERE org_id = $1`, [B]), before[n], n);
    }
    await assert.rejects(inA(trx => sql`INSERT INTO revisions VALUES (${B}, 9, now(), 'x', NULL, 'x', 'web')`.execute(trx)), /row-level security/);
    // B 에만 있는 번호를 A 의 행이 가리키지 못한다.
    await s.B.org.store.commit({ ...META, changes: { [FILE]: '# 2\n' } });
    await s.B.org.tokens.issue({ name: 'second', scope: 'read' });
    await assert.rejects(inA(trx => sql`UPDATE proposals SET revision_id = 2`.execute(trx)), { code: '23503' });
    await assert.rejects(inA(trx => sql`UPDATE revisions SET token_id = 2`.execute(trx)), { code: '23503' });
    await assert.rejects(inA(trx => sql`INSERT INTO file_versions VALUES (${A}, 'rules/x.md', 2, NULL, NULL)`.execute(trx)), { code: '23503' });
  });
}

test('조직을 감싸지 않은 질의는 아무것도 보여 주지 않고 권한 오류다', async t => {
  const s = await two(t, 'roles');
  for (const n of TABLES) await assert.rejects(sql`SELECT * FROM ${sql.table(n)}`.execute(s.database.pg.db), { code: '42501' }, n);
});

test('A 가 공개여도 로그인 없이 B 의 것은 나오지 않는다', async t => {
  const s = await two(t, 'roles');
  const { server } = createApp({ config: testConfig(), database: s.database, auth: createLogin({ config: testConfig(), pg: s.database.pg, adopted: true, lang: 'ko' }), log: () => {}, ui: await loadUi() });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  s.db.onClose(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.deepEqual([await s.A.org.publicRead(), await s.B.org.publicRead()], [true, false]);
  const { hash } = (await request(base, '/api/v1/orgs/default/tree')).json().files[0];
  assert.equal(hash, (await s.A.org.head()).hash(FILE));
  const link = { 'X-Form-Link': s.B.form.link };
  const pages = ['/', '/history', '/r/1', `/raw/${FILE}`, '/llms.txt', `/forms/${s.B.form.id}?k=${s.B.form.link}`, '/api/v1/revisions', '/api/v1/revisions/1?diff=1', `/api/v1/files/${FILE}`,
    `/api/v1/orgs/${B}/tree`, `/api/v1/orgs/default/forms/${s.B.form.id}/result`, `/api/v1/orgs/default/tree?org=${B}`];
  for (const p of pages) {
    const r = await request(base, p, { headers: { ...link, 'X-Org-Id': B } });
    assert.ok(!/secret-B|form-B|B 의/.test(r.text), p);
  }
  assert.equal((await request(base, '/api/v1/whoami', { auth: s.B.token.token })).status, 401);
});
