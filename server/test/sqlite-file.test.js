import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ORG_ID } from '@sillplate/config';
import { withSystem } from '@sillplate/db';
import { sql } from 'kysely';
import { tmpDir } from '../../cli/test/helpers.js';
import { runCli } from '../src/cli.ts';
import { MIGRATIONS, openDb } from '../src/sqlite-file/schema.js';
import { openPgForMigration } from '../src/pg/client.ts';
import { tenantOf } from '../src/pg/tenant.ts';
import { TENANT_TABLES } from '../src/pg/migrations/0001-init.ts';
import { exportFile } from '../src/sqlite-file/export.ts';
import { importLegacy, restoreFile } from '../src/sqlite-file/import.ts';
import { MODES, testDb } from './pg.js';

const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/0.33.1/guideline.db');
const OTHER_ORG = '01900000-0000-7000-8000-000000000002';
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const quiet = () => {};

/** 데이터 폴더와 빈 DB. file 을 주면 guideline.db 로 둔다. */
async function setup(t, { file = FIXTURE, mode, migrated } = {}) {
  const dir = tmpDir('guideline-import-');
  const db = await testDb(t, { mode, migrated });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  if (file) fs.copyFileSync(file, path.join(dir, 'guideline.db'));
  const cli = async (...args) => {
    const out = [];
    const code = await runCli(args, { DATABASE_URL: db.ownerUrl, GUIDELINE_DATA_DIR: dir }, { out: l => out.push(l), err: l => out.push(l) });
    return { code, text: out.join('\n') };
  };
  const pgOf = () => {
    const handle = openPgForMigration({ DATABASE_URL: db.ownerUrl, DATABASE_POOL_MAX: 3 });
    db.onClose(() => handle.close());
    return handle;
  };
  return { dir, db, cli, pgOf, legacy: path.join(dir, 'guideline.db'), backups: () => (fs.existsSync(path.join(dir, 'backups')) ? fs.readdirSync(path.join(dir, 'backups')).sort() : []) };
}
/** 파일의 모든 행. 폼은 빼고 본다. */
function dump(file, { forms = false } = {}) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const plain = v => (v instanceof Uint8Array ? `0x${Buffer.from(v).toString('hex')}` : v);
    return Object.fromEntries(TENANT_TABLES.filter(n => forms || n !== 'forms').map(n => [n, db.prepare(`SELECT * FROM ${n} ORDER BY 1, 2`).all().map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, plain(v)])))]));
  } finally {
    db.close();
  }
}
/** 리비전마다 그때 있던 파일과 해시. */
const TREES = `SELECT r.id AS rev, f.path, f.hash FROM revisions r JOIN file_versions f
  ON f.revision_id = (SELECT MAX(x.revision_id) FROM file_versions x WHERE x.path = f.path AND x.revision_id <= r.id)
  WHERE f.hash IS NOT NULL ORDER BY 1, 2`;
const treesOf = file => {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return db.prepare(TREES).all().map(r => ({ ...r }));
  } finally {
    db.close();
  }
};
const total = async db => (await Promise.all(TENANT_TABLES.map(n => db.sql(`SELECT count(*)::int AS n FROM ${n}`)))).reduce((s, [r]) => s + r.n, 0);
/** 표본을 고친 사본. */
function altered(t, change) {
  const dir = tmpDir('guideline-altered-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'x.db');
  fs.copyFileSync(FIXTURE, file);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = OFF');
  change(db);
  db.close();
  return file;
}

for (const mode of MODES) {
  test(`migrate 가 guideline.db 를 옮기고, 모든 리비전의 파일과 해시가 같다. 두 번째에는 할 일이 없다: ${mode}`, async t => {
    const s = await setup(t, { mode, migrated: false });
    const before = sha(fs.readFileSync(s.legacy));
    const first = await s.cli('migrate');
    assert.equal(first.code, 0, first.text);
    assert.match(first.text, /file_versions +\d+ rows +[0-9a-f]{16} +same/);
    assert.ok(!first.text.includes('DIFFERENT'));
    assert.deepEqual(await s.db.sql(TREES), treesOf(FIXTURE));
    assert.deepEqual(await s.db.sql(`SELECT id, encode(sha256(content), 'hex') FROM file_versions f JOIN revisions r ON r.id = f.revision_id WHERE encode(sha256(content), 'hex') IS DISTINCT FROM hash`), []);
    assert.equal(sha(fs.readFileSync(s.legacy)), before, '원본은 그대로다');
    const [backup] = s.backups();
    assert.match(backup, /^guideline-before-postgres-[0-9a-f]{12}\.db$/);
    assert.deepEqual(dump(path.join(s.dir, 'backups', backup), { forms: true }), dump(FIXTURE, { forms: true }));
    const n = await total(s.db);
    const again = await s.cli('migrate');
    assert.equal(again.code, 0, again.text);
    assert.ok(!again.text.includes('moving'));
    assert.equal(await total(s.db), n);
    assert.match((await s.cli('migrate', 'status')).text, /data: ready/);
  });
}

test('옮긴 것을 다시 파일로 내면 처음 파일과 모든 행과 스키마가 같다', async t => {
  const s = await setup(t);
  assert.equal((await s.cli('migrate')).code, 0);
  const out = path.join(s.dir, 'out.db');
  const r = await s.cli('backup', '--out', out);
  assert.equal(r.code, 0, r.text);
  assert.deepEqual(dump(out), dump(FIXTURE));
  const schema = file => {
    const db = new DatabaseSync(file, { readOnly: true });
    const rows = db.prepare("SELECT name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite%' ORDER BY name").all().map(x => ({ ...x }));
    const seq = db.prepare('SELECT seq FROM sqlite_sequence').get()?.seq;
    const version = db.prepare('PRAGMA user_version').get().user_version;
    db.close();
    return { rows, seq, version };
  };
  assert.deepEqual(schema(out), schema(FIXTURE));
  assert.deepEqual(fs.readdirSync(s.dir).filter(n => n.startsWith('out')), ['out.db']);
  assert.match((await s.cli('backup', '--out', out)).text, /already exists/);
});

test('스키마 1~4 의 옛 파일도 바로 옮긴다', async t => {
  for (let v = 1; v <= 4; v++) {
    const dir = tmpDir('guideline-old-');
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'old.db');
    const db = openDb(file, { migrations: MIGRATIONS.slice(0, v) });
    const at = '2026-01-01T00:00:00.000Z';
    db.prepare("INSERT INTO tokens (name, hash, scope, created_at) VALUES ('a', 'h', 'read', ?)").run(at);
    db.prepare("INSERT INTO revisions (created_at, author, token_id, message, source) VALUES (?, 'a', 1, 'm', 'web')").run(at);
    db.prepare("INSERT INTO file_versions VALUES ('rules/a/x.md', 1, ?, ?)").run(Buffer.from('x'), sha('x'));
    db.prepare("INSERT INTO head VALUES ('rules/a/x.md', 1, ?)").run(sha('x'));
    db.close();
    const s = await setup(t, { file });
    const r = await s.cli('migrate');
    assert.equal(r.code, 0, `v${v}: ${r.text}`);
    assert.deepEqual(await s.db.sql('SELECT path, content, hash FROM file_versions'), [{ path: 'rules/a/x.md', content: Buffer.from('x'), hash: sha('x') }]);
  }
});

test('강제로 꺼진 서버의 -wal 에 남은 저장도 옮긴다', async t => {
  const s = await setup(t);
  const dir = tmpDir('guideline-wal-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const live = path.join(dir, 'live.db');
  fs.copyFileSync(FIXTURE, live);
  const db = new DatabaseSync(live);
  db.exec("PRAGMA journal_mode = WAL; UPDATE revisions SET message = 'wal 에만 있다' WHERE id = 1");
  for (const x of ['', '-wal']) fs.copyFileSync(live + x, s.legacy + x);
  db.close();
  assert.equal((await s.cli('migrate')).code, 0);
  assert.deepEqual(await s.db.sql('SELECT message FROM revisions WHERE id = 1'), [{ message: 'wal 에만 있다' }]);
});

test('원본에 문제가 있으면 무엇인지 말하고, PostgreSQL 은 빈 채로 남는다', async t => {
  const cases = [
    ['내용 한 바이트', d => d.exec("UPDATE file_versions SET content = CAST('x' || content AS BLOB) WHERE revision_id = 2 AND path = 'rules/base/00-agent.md'"), /00-agent\.md in r2: the content does not match/],
    ['해시 한 글자', d => d.exec("UPDATE file_versions SET hash = 'f' || substr(hash, 2) || 'x' WHERE revision_id = 3"), /in r3: the content does not match/],
    ['없어진 행', d => d.exec('DELETE FROM file_versions WHERE revision_id = 7'), /the list of current files does not match/],
    ['지금 파일의 목록', d => d.exec("DELETE FROM head WHERE path = 'docs/authoring.md'"), /the list of current files does not match/],
    ['없는 토큰', d => d.exec('UPDATE proposals SET token_id = 99 WHERE id = 1'), /proposals points to a missing row of tokens/],
    ['없는 리비전', d => d.exec('DELETE FROM revisions WHERE id = 1'), /file_versions points to a missing row of revisions/],
    ['시각', d => d.exec("UPDATE revisions SET created_at = '2026-01-01' WHERE id = 1"), /revisions\.created_at, row 1: is not a time/],
    ['NUL', d => d.exec("UPDATE proposals SET title = 'a' || char(0) || 'b' WHERE id = 2"), /proposals\.title, row 2/],
    ['깨진 글자', d => d.exec("UPDATE revisions SET message = CAST(x'ff' AS TEXT) WHERE id = 1"), /revisions\.message, row 1: is not valid text/],
    ['모르는 열', d => d.exec('ALTER TABLE revisions ADD COLUMN extra TEXT'), /the columns of revisions differ/],
    ['모르는 테이블', d => d.exec('CREATE TABLE extra (x)'), /the table extra is unknown/],
    ['쓰지 않던 열의 값', d => d.exec('UPDATE tokens SET user_id = 1 WHERE id = 1'), /tokens\.user_id has a value/],
    ['더 새 스키마', d => d.exec('PRAGMA user_version = 99'), /schema v99, newer/],
  ];
  const s = await setup(t);
  for (const [name, change, want] of cases) {
    const file = altered(t, change);
    fs.copyFileSync(file, s.legacy);
    for (const args of [['sqlite', 'check'], ['migrate']]) {
      const r = await s.cli(...args);
      assert.equal(r.code, 1, `${name}: ${r.text}`);
      assert.match(r.text, want, name);
    }
    assert.equal(await total(s.db), 0, name);
  }
  assert.deepEqual(s.backups(), []);
  fs.writeFileSync(s.legacy, 'not a database at all, but long enough to have a header'.repeat(9));
  assert.match((await s.cli('migrate')).text, /damaged or is not a guideline DB/);
});

test('넣은 것이 한 바이트, 한 글자, 한 줄이라도 원본과 다르면 멈추고 아무것도 남기지 않는다', async t => {
  const s = await setup(t);
  const pg = s.pgOf();
  const cases = {
    'file_versions|the content of 1 files': sql`UPDATE file_versions SET content = content || '\\x00'::bytea WHERE revision_id = 1`,
    revisions: sql`UPDATE revisions SET message = message || ' ' WHERE id = 1`,
    tokens: sql`UPDATE tokens SET created_at = created_at + interval '1 millisecond' WHERE id = 1`,
    proposal_changes: sql`DELETE FROM proposal_changes WHERE proposal_id = 1`,
    proposals: sql`UPDATE proposals SET note = '' WHERE id = 1`,
  };
  for (const [table, change] of Object.entries(cases)) {
    await assert.rejects(importLegacy(pg, s.dir, quiet, { beforeCompare: trx => change.execute(trx) }), e => new RegExp(`differs from the file: .*(${table})`).test(e.message), table);
    assert.equal(await total(s.db), 0, table);
    assert.deepEqual(await s.db.sql('SELECT * FROM sqlite_import'), []);
  }
  assert.ok(!fs.existsSync(path.join(s.dir, 'postgres.json')));
  assert.equal((await s.cli('migrate')).code, 0, '다시 돌리면 옮긴다');
  assert.equal(s.backups().length, 1, '되풀이해도 백업은 하나다');
});

test('옮기는 동안 원본이 바뀌면 멈춘다', async t => {
  const s = await setup(t);
  await assert.rejects(importLegacy(s.pgOf(), s.dir, quiet, { beforeCompare: async () => fs.appendFileSync(s.legacy, 'x') }), /changed while it was moved/);
  assert.equal(await total(s.db), 0);
});

test('옮긴 뒤 옛 서버가 파일에 저장했으면 멈춘다. restore 로 그 파일의 것을 쓴다', async t => {
  const s = await setup(t);
  await s.cli('migrate');
  const touch = new DatabaseSync(s.legacy);
  touch.exec('PRAGMA journal_mode = WAL; PRAGMA journal_mode = DELETE; VACUUM');
  touch.close();
  assert.equal((await s.cli('migrate')).code, 0, '바이트만 달라진 것은 괜찮다');
  const old = new DatabaseSync(s.legacy);
  old.exec("UPDATE proposals SET note = '옛 서버의 저장' WHERE id = 2");
  old.close();
  const stopped = await s.cli('migrate');
  assert.equal(stopped.code, 1);
  assert.match(stopped.text, /changed after it was moved[\s\S]*guideline-server restore/);
  const r = await s.cli('restore', s.legacy);
  assert.equal(r.code, 0, r.text);
  assert.deepEqual(await s.db.sql('SELECT note FROM proposals WHERE id = 2'), [{ note: '옛 서버의 저장' }]);
  assert.equal((await s.cli('migrate')).code, 0);
  const before = s.backups().find(n => n.startsWith('guideline-before-restore-'));
  assert.deepEqual(dump(path.join(s.dir, 'backups', before)), dump(FIXTURE), '갈아 끼우기 전의 것을 백업했다');
});

test('볼륨을 잃어 DB 가 비었으면 다시 옮기거나 빈 서버로 뜨지 않는다. 백업에서 되살린다', async t => {
  const s = await setup(t);
  await s.cli('migrate');
  const saved = path.join(s.dir, 'backups', 'guideline-20261225-000000.db');
  await s.cli('backup', '--out', saved);
  const fresh = await testDb(t);
  const cli = async (...args) => {
    const out = [];
    return { code: await runCli(args, { DATABASE_URL: fresh.ownerUrl, GUIDELINE_DATA_DIR: s.dir }, { out: l => out.push(l), err: l => out.push(l) }), text: out.join('\n') };
  };
  for (const legacy of [true, false]) {
    if (!legacy) fs.renameSync(s.legacy, `${s.legacy}.moved`);
    const r = await cli('migrate');
    assert.equal(r.code, 1);
    assert.match(r.text, /this database is empty[\s\S]*guideline-server restore/);
    assert.equal(await total(fresh), 0);
  }
  assert.equal((await cli('restore', saved)).code, 0);
  assert.equal((await cli('migrate')).code, 0);
  assert.deepEqual(await fresh.sql('SELECT max(id) AS n FROM revisions'), [{ n: 8 }]);
});

test('복원이 실패하면 지금 것이 그대로 남는다', async t => {
  const s = await setup(t);
  await s.cli('migrate');
  const n = await total(s.db);
  const r = await s.cli('restore', altered(t, d => d.exec('DELETE FROM head')));
  assert.equal(r.code, 1);
  assert.match(r.text, /the list of current files does not match/);
  assert.equal(await total(s.db), n);
  assert.match((await s.cli('restore', '/nope.db')).text, /does not exist/);
});

test('한 조직의 파일에는 그 조직의 것만 있고, 다른 조직에 넣으면 그 조직의 것이 된다', async t => {
  const s = await setup(t);
  await s.cli('migrate');
  const pg = s.pgOf();
  const file = path.join(s.dir, 'a.db');
  await tenantOf(pg, 'roles', DEFAULT_ORG_ID).run(tx => exportFile(tx, file));
  const other = altered(t, d => d.exec("UPDATE revisions SET message = 'B 의 것'"));
  await restoreFile(pg, s.dir, other, quiet, { orgId: OTHER_ORG });
  assert.deepEqual(await s.db.sql('SELECT org_id, count(*)::int AS n FROM revisions GROUP BY 1 ORDER BY 1'), [{ org_id: DEFAULT_ORG_ID, n: 8 }, { org_id: OTHER_ORG, n: 8 }]);
  const again = path.join(s.dir, 'b.db');
  await tenantOf(pg, 'roles', OTHER_ORG).run(tx => exportFile(tx, again));
  assert.deepEqual(dump(again), dump(other));
  const same = path.join(s.dir, 'c.db');
  await tenantOf(pg, 'roles', DEFAULT_ORG_ID).run(tx => exportFile(tx, same));
  assert.deepEqual(dump(same), dump(file), 'B 를 넣어도 A 는 그대로다');
  assert.equal(await withSystem(pg.db, async trx => (await trx.selectFrom('head').select('org_id').distinct().execute()).length, 'roles'), 2);
});
