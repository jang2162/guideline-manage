import { test } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { getDbMode } from '@sillplate/db';
import { runCli } from '../src/cli.ts';
import { openPgForMigration } from '../src/pg/client.ts';
import { grantAppLogin, schemaStatus } from '../src/pg/migrate.ts';
import { TENANT_TABLES } from '../src/pg/migrations/0001-init.ts';
import { MODES, testDb } from './pg.js';

async function cli(args, env) {
  const out = [];
  const err = [];
  const code = await runCli(args, env, { out: l => out.push(l), err: l => err.push(l) });
  return { code, out: out.join('\n'), err: err.join('\n') };
}
const connect = async url => {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return client;
};

for (const mode of MODES) {
  test(`migrate 는 빈 DB 를 올리고, 두 번째에는 할 일이 없다: ${mode}`, async t => {
    const db = await testDb(t, { mode, migrated: false });
    const env = { DATABASE_URL: db.ownerUrl };
    assert.match((await cli(['migrate', 'status'], env)).out, /mode: not set yet[\s\S]*server migrations: 2 left/);
    assert.deepEqual([(await cli(['migrate'], env)).code, (await cli(['migrate'], env)).code], [0, 0]);
    const status = await cli(['migrate', 'status'], env);
    assert.match(status.out, new RegExp(`mode: ${mode}[\\s\\S]* 0 left[\\s\\S]*server migrations: 0 left`));
    const handle = openPgForMigration({ DATABASE_URL: db.ownerUrl, DATABASE_POOL_MAX: 2 });
    db.onClose(() => handle.close());
    assert.equal(await getDbMode(handle.pool), mode);
    assert.equal((await schemaStatus(handle)).servicePending, 0);
  });
}

test('org_id 가 있는 테이블은 모두 RLS 가 걸려 있고, 없는 테이블은 정한 것뿐이다', async t => {
  const db = await testDb(t);
  const rows = await db.sql(`SELECT c.relname AS name, c.relrowsecurity AND c.relforcerowsecurity AS forced,
      EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'org_id' AND NOT a.attisdropped) AS tenant,
      EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'org_id' AND a.attnotnull) AS required,
      EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = 'tenant_isolation') AS policy
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' ORDER BY 1`);
  assert.deepEqual(rows.filter(r => r.tenant).map(r => r.name), [...TENANT_TABLES, 'org_setting'].sort());
  for (const r of rows.filter(x => x.tenant)) assert.ok(r.forced && r.policy && r.required, r.name);
  assert.deepEqual(rows.filter(r => !r.tenant).map(r => r.name), ['ended_sessions', 'kysely_migration', 'kysely_migration_lock', 'previous_admin_token', 'sqlite_import']);
});

test('앱 로그인은 조직의 테이블을 바로 읽지 못하고, 옮긴 기록은 읽기만 한다', async t => {
  const db = await testDb(t);
  const app = await connect(db.appUrl);
  db.onClose(() => app.end());
  for (const table of [...TENANT_TABLES, 'org_setting']) await assert.rejects(app.query(`SELECT * FROM ${table}`), { code: '42501' }, table);
  await app.query('SELECT * FROM sqlite_import');
  await assert.rejects(app.query('DELETE FROM sqlite_import'), { code: '42501' });
  // 0.35 까지의 관리자 토큰을 없앨 수는 있어도 지울 수는 없다. 지우면 환경 변수를 다시 읽는다.
  await assert.rejects(app.query('DELETE FROM previous_admin_token'), { code: '42501' });
});

test('grant-app-login 은 로그인을 만들고, 다시 돌리면 비밀번호를 맞춘다. 기호가 든 비밀번호도 된다', async t => {
  const db = await testDb(t);
  const login = `${db.name}_login`;
  const url = password => Object.assign(new URL(db.adminUrl), { username: login, password: encodeURIComponent(password) }).toString();
  // 주소에 비밀번호가 있으면 그것으로 붙고, PGPASSWORD 는 만들 로그인의 것이 된다.
  for (const password of ['first', `p@ss/w:o#r%d$'"\\ x`]) {
    const r = await cli(['grant-app-login', login], { DATABASE_URL: db.adminUrl, PGPASSWORD: password });
    assert.equal(r.code, 0, r.err);
    assert.ok(!r.out.includes(password));
    await (await connect(url(password))).end();
  }
  await assert.rejects(connect(url('first')), { code: '28P01' });
  await db.sql(`DROP OWNED BY ${login}; DROP ROLE ${login}`);
});

test('슈퍼유저는 앱 로그인으로 쓸 수 없고, 비밀번호도 바꾸지 않는다', async t => {
  const db = await testDb(t);
  const login = `${db.name}_super`;
  await db.sql(`CREATE ROLE ${login} LOGIN SUPERUSER PASSWORD 'before'`);
  const handle = openPgForMigration({ DATABASE_URL: db.adminUrl, DATABASE_POOL_MAX: 2 });
  db.onClose(() => handle.close());
  await assert.rejects(grantAppLogin(handle, login, 'after'));
  await (await connect(Object.assign(new URL(db.adminUrl), { username: login, password: 'before' }).toString())).end();
  await db.sql(`DROP ROLE ${login}`);
});

test('DB 명령은 DATABASE_URL 만 있으면 돌고, 없거나 붙지 못하면 이유를 내고 1 로 끝난다', async () => {
  assert.deepEqual(await cli(['migrate'], {}), { code: 1, out: '', err: 'DATABASE_URL is not set' });
  const down = await cli(['migrate'], { DATABASE_URL: 'postgres://u:secret-pw@127.0.0.1:1/x' });
  assert.equal(down.code, 1);
  assert.match(down.err, /ECONNREFUSED/);
  assert.ok(!down.err.includes('secret-pw'));
  assert.equal((await cli(['grant-app-login'], {})).code, 2);
});
