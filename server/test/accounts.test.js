// 계정이 없던 서버(0.35 까지)를 올릴 때와 새로 설치할 때: 옛 관리자 토큰, 공개 읽기, 첫 설정 전의 문.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpDir } from '../../cli/test/helpers.js';
import { runCli } from '../src/cli.ts';
import { start } from '../src/main.js';
import { request } from './helpers.js';
import { grant035, legacyDb, migrate035 } from './legacy.js';
import { ADMIN, AUTH_SECRET, ENCRYPTION_KEYS, PASSWORD } from './login-config.js';
import { testDb } from './pg.js';

const DAY = 86_400_000;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const ORIGIN = 'http://guideline.test';

/** 서버 하나를 여러 번 껐다 켠다. 환경은 켤 때마다 다르게 줄 수 있다. */
function serverOn(t, db, dir = tmpDir('guideline-accounts-')) {
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const base = { HOST: '127.0.0.1', DATABASE_URL: db.appUrl, AUTH_SECRET, SECRET_ENCRYPTION_KEYS: ENCRYPTION_KEYS, PUBLIC_URL: ORIGIN, GUIDELINE_DATA_DIR: dir, GUIDELINE_SEED: 'off', GUIDELINE_LANG: 'en' };
  let running = null;
  const stop = async () => {
    await running?.close();
    running = null;
  };
  db.onClose(stop);
  return {
    dir, stop,
    /** @returns 로그, 첫 설정의 글, 요청하는 함수 */
    async up(env = {}) {
      await stop();
      const logs = [];
      const printed = [];
      running = await start({ port: 0, env: { ...base, ...env }, log: m => logs.push(m), error: m => logs.push(m), print: m => printed.push(m) });
      assert.equal(running.code, 0, logs.join('\n'));
      const at = `http://127.0.0.1:${running.port}`;
      const req = (p, opts = {}) => request(at, p, opts);
      const post = (p, body, headers = {}) => req(p, { method: 'POST', body: JSON.stringify(body), headers: { ...JSON_TYPE, Origin: ORIGIN, ...headers } });
      return { logs, text: logs.join('\n'), printed: printed.join('\n'), key: /\/setup#([0-9A-Z-]{23})/.exec(printed.join('\n'))?.[1], req, post };
    },
    async cli(...args) {
      const out = [];
      const code = await runCli(args, { ...base, DATABASE_URL: db.ownerUrl }, { out: l => out.push(l), err: l => out.push(l) });
      return { code, text: out.join('\n') };
    },
  };
}

/** 0.35 로 쓰던 서버를 새 버전의 migrate 까지 돌린 상태. */
async function upgraded(t) {
  const { db, handle } = await legacyDb(t);
  const s = serverOn(t, db);
  assert.equal((await s.cli('migrate')).code, 0);
  assert.equal((await s.cli('grant-app-login', db.app)).code, 0);
  return { db, handle, ...s };
}
const freshServer = async t => {
  const db = await testDb(t, { account: false });
  return { db, ...serverOn(t, db) };
};
const treeStatus = async (s, auth) => (await s.req('/api/v1/tree', auth ? { auth } : {})).status;
const account = { username: 'mina', password: PASSWORD, organizationName: 'Team', signInPolicy: 'password' };
const revoke = (s, cookie) => s.req('/tokens/previous-admin-token/revoke', { method: 'POST', body: '', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: ORIGIN, Cookie: cookie } });
const cookieOf = r => r.headers['set-cookie'].map(c => c.split(';')[0]).join('; ');

test('쓰던 서버: 관리자 토큰은 올린 뒤 계정을 만들기 전에도 통하고, 90일 뒤 만료된다', async t => {
  const { db, up } = await upgraded(t);
  const s = await up({ GUIDELINE_ADMIN_TOKEN: ADMIN });
  assert.deepEqual((await s.req('/api/v1/whoami', { auth: ADMIN })).json(), { kind: 'admin', name: null, scope: 'admin' });
  assert.equal((await s.req('/api/v1/whoami', { auth: `${ADMIN}x` })).status, 401);
  const [row] = await db.sql('SELECT * FROM previous_admin_token');
  assert.equal(row.expires_at - row.created_at, 90 * DAY);
  assert.ok(!JSON.stringify(await db.sql('SELECT * FROM previous_admin_token')).includes(ADMIN), '원문은 저장하지 않는다');
  assert.match(s.text, new RegExp(`keeps working until ${row.expires_at.toISOString().slice(0, 10)}`));
  assert.ok(!s.text.includes(ADMIN));
  await db.sql("UPDATE previous_admin_token SET expires_at = now() - interval '1 second'");
  const expired = await s.req('/api/v1/whoami', { auth: ADMIN });
  assert.equal(expired.status, 401);
  assert.match(expired.json().error ?? expired.json().detail, /expired/i);
});

test('관리자 토큰은 한 번만 옮긴다. 환경 변수가 남아 있어도 기한이 늘지 않고, 폐기한 것이 살아나지 않는다', async t => {
  const { db, up } = await upgraded(t);
  let s = await up({ GUIDELINE_ADMIN_TOKEN: ADMIN });
  const made = await s.post('/api/auth/setup', { previousToken: ADMIN, ...account });
  assert.equal(made.status, 200, made.text);
  await db.sql("UPDATE previous_admin_token SET created_at = created_at - interval '30 days', expires_at = expires_at - interval '30 days'");
  const before = await db.sql('SELECT hash, created_at, expires_at FROM previous_admin_token');
  s = await up({ GUIDELINE_ADMIN_TOKEN: ADMIN });
  assert.equal((await s.req('/api/v1/whoami', { auth: ADMIN })).status, 200);
  assert.match(s.text, /GUIDELINE_ADMIN_TOKEN is no longer used/);
  // 다른 값을 적어도 그것이 관리자 토큰이 되지 않는다.
  s = await up({ GUIDELINE_ADMIN_TOKEN: 'another-token-'.padEnd(40, 'y') });
  assert.equal((await s.req('/api/v1/whoami', { auth: 'another-token-'.padEnd(40, 'y') })).status, 401);
  assert.deepEqual(await db.sql('SELECT hash, created_at, expires_at FROM previous_admin_token'), before);

  assert.equal((await revoke(s, cookieOf(made))).status, 303);
  assert.equal((await s.req('/api/v1/whoami', { auth: ADMIN })).status, 401);
  s = await up({ GUIDELINE_ADMIN_TOKEN: ADMIN });
  assert.equal((await s.req('/api/v1/whoami', { auth: ADMIN })).status, 401, '폐기한 토큰은 다시 띄워도 죽어 있다');
});

test('옮길 때 환경 변수가 비어 있으면 로그로 알린다. 계정을 만들기 전에 채우면 옮기고, 만든 뒤에는 옮기지 않는다', async t => {
  const a = await upgraded(t);
  let s = await a.up();
  assert.match(s.text, /GUIDELINE_ADMIN_TOKEN is empty[\s\S]*before you create an account/);
  assert.equal((await s.req('/api/v1/whoami', { auth: ADMIN })).status, 401);
  s = await a.up({ GUIDELINE_ADMIN_TOKEN: ADMIN });
  assert.equal((await s.req('/api/v1/whoami', { auth: ADMIN })).status, 200);

  const b = await upgraded(t);
  s = await b.up();
  assert.equal((await s.post('/api/auth/setup', { key: s.key, ...account })).status, 200);
  s = await b.up({ GUIDELINE_ADMIN_TOKEN: ADMIN });
  assert.equal((await s.req('/api/v1/whoami', { auth: ADMIN })).status, 401);
  assert.doesNotMatch(s.text, /is empty|keeps working/);
});

test('새로 설치한 서버는 GUIDELINE_ADMIN_TOKEN 이 있어도 받지 않는다', async t => {
  const { db, up } = await freshServer(t);
  let s = await up({ GUIDELINE_ADMIN_TOKEN: ADMIN });
  assert.equal((await s.req('/api/v1/whoami', { auth: ADMIN })).status, 401);
  assert.equal((await s.post('/api/auth/setup', { previousToken: ADMIN, ...account })).status, 401);
  assert.equal((await s.post('/api/auth/setup', { key: s.key, ...account })).status, 200);
  s = await up({ GUIDELINE_ADMIN_TOKEN: ADMIN });
  assert.equal((await s.req('/api/v1/whoami', { auth: ADMIN })).status, 401);
  assert.deepEqual(await db.sql('SELECT * FROM previous_admin_token'), []);
});

test('쓰던 서버의 공개 상태는 그대로다: 정한 적이 없으면 공개, 0 이면 비공개. 계정을 만들어도, 줄을 지워도 같다', async t => {
  for (const [env, want] of [[{}, 200], [{ GUIDELINE_PUBLIC_READ: '' }, 200], [{ GUIDELINE_PUBLIC_READ: '1' }, 200], [{ GUIDELINE_PUBLIC_READ: '0' }, 401], [{ GUIDELINE_PUBLIC_READ: 'false' }, 401]]) {
    const { up } = await upgraded(t);
    let s = await up({ ...env, GUIDELINE_ADMIN_TOKEN: ADMIN });
    const label = JSON.stringify(env);
    assert.equal(await treeStatus(s), want, `${label}: 계정을 만들기 전`);
    assert.equal(await treeStatus(s, ADMIN), 200, label);
    // 화면이 보내는 답이 무엇이든 쓰던 서버의 상태는 바뀌지 않는다.
    assert.equal((await s.post('/api/auth/setup', { previousToken: ADMIN, ...account, options: { publicRead: want !== 200 } })).status, 200, label);
    assert.equal(await treeStatus(s), want, `${label}: 계정을 만든 뒤`);
    s = await up();
    assert.equal(await treeStatus(s), want, `${label}: 줄을 지운 뒤`);
  }
});

test('닫아 둔 서버는 요청을 받는 첫 순간부터 닫혀 있다', async t => {
  const { db, up } = await upgraded(t);
  // 앞서 공개로 적혀 있어도 환경 변수가 이긴다. 적기 전에 듣기 시작하면 잠깐 열린다.
  await up({ GUIDELINE_PUBLIC_READ: '1' });
  const s = await up({ GUIDELINE_PUBLIC_READ: '0' });
  const paths = ['/api/v1/tree', '/api/v1/catalog', '/api/v1/archive', '/api/v1/revisions', '/api/v1/orgs/default/tree'];
  assert.deepEqual(await Promise.all(paths.map(async p => (await s.req(p)).status)), paths.map(() => 401));
  assert.deepEqual(await db.sql('SELECT public_read FROM org_setting'), [{ public_read: false }]);
});

test('새 서버: 첫 설정을 마치기 전에는 무엇으로도 읽지 못하고, 답한 대로 열린다. 답하지 않으면 닫힌다', async t => {
  for (const [options, want] of [[undefined, 401], [{}, 401], [{ publicRead: false }, 401], [{ publicRead: true }, 200]]) {
    const { up } = await freshServer(t);
    const s = await up();
    const shut = ['/api/v1/tree', '/api/v1/health', '/api/v1/whoami', '/api/v1/orgs/default/archive', '/api/v1/cli/logins'];
    for (const p of shut) assert.equal((await s.req(p)).status, 401, p);
    for (const p of ['/', '/docs', '/s/base', '/raw/rules/base/README.md', '/history', '/login', '/llms.txt', '/tokens', '/cli/login', '/%73/base', '/SETUP']) {
      const r = await s.req(p);
      assert.deepEqual([r.status, r.headers.location], [303, '/setup'], p);
    }
    assert.equal((await s.req('/ready')).status, 200);
    assert.equal((await s.req('/api/config')).json().publicRead, false);
    const done = await s.post('/api/auth/setup', { key: s.key, ...account, ...(options ? { options } : {}) });
    assert.equal(done.status, 200, done.text);
    assert.equal(await treeStatus(s), want, JSON.stringify(options));
    assert.equal((await s.req('/api/config')).json().publicRead, want === 200);
  }
});

test('새 서버에 환경 변수가 있으면 그것이 이긴다. 그래도 첫 설정 전에는 닫혀 있다', async t => {
  const a = await freshServer(t);
  let s = await a.up({ GUIDELINE_PUBLIC_READ: '1' });
  assert.equal(await treeStatus(s), 401);
  // 첫 설정 전에 줄을 지우면 다시 묻는다.
  s = await a.up();
  assert.equal((await s.post('/api/auth/setup', { key: s.key, ...account })).status, 200);
  assert.equal(await treeStatus(s), 401);

  const b = await freshServer(t);
  s = await b.up({ GUIDELINE_PUBLIC_READ: '0' });
  assert.equal((await s.post('/api/auth/setup', { key: s.key, ...account, options: { publicRead: true } })).status, 200);
  assert.equal(await treeStatus(s), 401);
});

test('명령으로 첫 관리자를 만들면 새 서버는 닫히고, 쓰던 서버는 처음 뜰 때 지금 상태를 지킨다', async t => {
  const create = async cli => assert.equal((await cli('admin', 'create', 'mina')).code, 0);
  // 비밀번호는 표준 입력으로 받는다.
  const withPassword = async work => {
    const { stdin } = process;
    const { Readable } = await import('node:stream');
    Object.defineProperty(process, 'stdin', { value: Readable.from([`${PASSWORD}\n`]), configurable: true });
    try {
      await work();
    } finally {
      Object.defineProperty(process, 'stdin', { value: stdin, configurable: true });
    }
  };
  const fresh = await freshServer(t);
  await withPassword(() => create(fresh.cli));
  let s = await fresh.up();
  assert.equal(s.printed, '', '계정이 있으면 키를 내지 않는다');
  assert.equal(await treeStatus(s), 401);

  const old = await upgraded(t);
  await withPassword(() => create(old.cli));
  s = await old.up();
  assert.equal(await treeStatus(s), 200);
});

test('0.35 로 되돌려도 migrate 가 지나가고, 다시 올리면 계정과 상태가 그대로다', async t => {
  const { db, handle, up, stop } = await upgraded(t);
  let s = await up({ GUIDELINE_ADMIN_TOKEN: ADMIN, GUIDELINE_PUBLIC_READ: '0' });
  assert.equal((await s.post('/api/auth/setup', { previousToken: ADMIN, ...account })).status, 200);
  const kept = () => db.sql('SELECT (SELECT json_agg(p) FROM previous_admin_token p) AS token, (SELECT json_agg(o) FROM org_setting o) AS setting, (SELECT json_agg(u.username) FROM core."user" u) AS users');
  const before = await kept();
  await stop();
  await migrate035(handle);
  await grant035(handle, db.app);
  await db.sql("INSERT INTO tokens VALUES ('00000000-0000-4000-8000-000000000001', 1, 'made-in-035', 'h', 'read', now())").catch(async () => {
    const [{ id }] = await db.sql('SELECT id FROM core.organization');
    await db.sql("INSERT INTO tokens (org_id, id, name, hash, scope, created_at) VALUES ($1, 1, 'made-in-035', 'h', 'read', now())", [id]);
  });
  assert.deepEqual(await kept(), before);
  s = await up({ GUIDELINE_ADMIN_TOKEN: ADMIN });
  assert.deepEqual(await kept(), before);
  assert.equal(await treeStatus(s), 401);
  assert.equal((await s.post('/api/auth/sign-in', { login: 'mina', password: PASSWORD })).status, 200);
});

test('빈 DB 에 백업을 복원하면 토큰은 바로 통하고, 공개 읽기와 옛 관리자 토큰은 닫혀 있다', async t => {
  const source = await upgraded(t);
  let s = await source.up({ GUIDELINE_ADMIN_TOKEN: ADMIN });
  const applied = await s.post('/api/v1/proposals', { title: 'x', apply: true, changes: [{ path: 'rules/a/00-x.md', text: 'x', base: null }] }, { Authorization: `Bearer ${ADMIN}` });
  assert.equal(applied.status, 201, applied.text);
  const made = await s.post('/api/auth/setup', { previousToken: ADMIN, ...account });
  const issued = await s.req('/tokens', { method: 'POST', body: 'name=ci&scope=read', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: ORIGIN, Cookie: cookieOf(made) } });
  const token = /glt_[A-Za-z0-9_-]{43}/.exec(issued.text)[0];
  await source.stop();
  const file = path.join(source.dir, 'copy.db');
  assert.equal((await source.cli('backup', '--out', file)).code, 0);

  const target = await freshServer(t);
  const restored = await target.cli('restore', file);
  assert.equal(restored.code, 0, restored.text);
  assert.match(restored.text, /create an account[\s\S]*GUIDELINE_PUBLIC_READ=1/);
  s = await target.up({ GUIDELINE_ADMIN_TOKEN: ADMIN });
  assert.equal(await treeStatus(s), 401);
  assert.equal(await treeStatus(s, token), 200);
  assert.equal(await treeStatus(s, ADMIN), 401, '폐기했을 수 있는 토큰을 살리지 않는다');
  assert.match(s.printed, /needs an account to sign in with/);

  // 도는 서버의 DB 에 복원하는 것은 지금 상태를 건드리지 않는다.
  await source.cli('restore', file);
  s = await source.up();
  assert.deepEqual([await treeStatus(s), await treeStatus(s, ADMIN)], [200, 200]);
});

test('0.34 까지의 guideline.db 를 옮긴 서버도 쓰던 서버다', async t => {
  const db = await testDb(t, { account: false });
  const s = serverOn(t, db);
  fs.copyFileSync(new URL('./fixtures/0.33.1/guideline.db', import.meta.url), path.join(s.dir, 'guideline.db'));
  const moved = await s.cli('migrate');
  assert.equal(moved.code, 0, moved.text);
  const up = await s.up({ GUIDELINE_ADMIN_TOKEN: ADMIN });
  assert.equal(await treeStatus(up), 200);
  assert.equal(await treeStatus(up, ADMIN), 200);
  const { read } = JSON.parse(fs.readFileSync(new URL('./fixtures/0.33.1/tokens.json', import.meta.url), 'utf8'));
  if (read) assert.equal(await treeStatus(up, read), 200);
  assert.match(up.printed, /needs an account to sign in with/);
});
