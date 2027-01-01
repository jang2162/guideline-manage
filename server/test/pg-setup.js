// 시험이 쓰는 PostgreSQL 을 준비한다. scripts/test.js 가 시험 전체에서 한 번 부른다.
import crypto from 'node:crypto';
import pg from 'pg';
import { adoptInstance } from '@sillplate/auth';
import { createLogin } from '../src/accounts/login.ts';
import { openPgForMigration } from '../src/pg/client.ts';
import { grantAppLogin, migrateSchema } from '../src/pg/migrate.ts';
import { sha256 } from '../src/pg/values.ts';
import { ADMIN, LOGIN_CONFIG, PASSWORD } from './login-config.js';

const at = (url, database, login) => {
  const next = new URL(url);
  next.pathname = `/${database}`;
  if (login) next.username = next.password = login;
  return next.toString();
};

async function run(url, statements) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    for (const s of statements) await client.query(s);
  } finally {
    await client.end();
  }
}

async function using(url, work) {
  const handle = openPgForMigration({ DATABASE_URL: url, DATABASE_POOL_MAX: 2 });
  try {
    await work(handle);
  } finally {
    await handle.close();
  }
}

/**
 * 0.35 에서 올려 계정까지 만든 서버의 상태. 시험 대부분이 여기서 시작한다: 계정 `admin` 과 그 세션, 아직 통하는 관리자 토큰.
 * @returns {Promise<string>} 그 세션의 Cookie 헤더. 본을 복제한 DB 어디서나 통한다
 */
async function addAccount(handle) {
  await adoptInstance(handle.pool);
  await handle.pool.query("INSERT INTO public.previous_admin_token (hash, created_at, expires_at) VALUES ($1, now(), '2999-01-01')", [sha256(Buffer.from(ADMIN))]);
  const auth = createLogin({ config: LOGIN_CONFIG, pg: handle, adopted: true, lang: 'ko' });
  await auth.createAdmin({ username: 'admin', password: PASSWORD });
  const signIn = auth.routes.find(r => r.path === '/api/auth/sign-in');
  const { cookies } = await signIn.handle({ method: 'POST', path: signIn.path, headers: { origin: LOGIN_CONFIG.auth.PUBLIC_URL }, body: { login: 'admin', password: PASSWORD } });
  return cookies.find(c => c.startsWith('guideline.session_token=')).split(';')[0];
}

/**
 * 로그인 둘과, 마이그레이션을 마친 본 DB 셋을 만든다. 시험마다 본을 복제한다. 비밀번호는 로그인의 이름과 같다.
 * - roles: 슈퍼유저가 올린 DB. 서버는 권한이 적은 app 로그인으로 붙는다. compose 와 같다.
 * - single: 역할을 만들 수 없는 로그인이 올린 DB. 관리형 DB 와 같다.
 * - fresh: roles 와 같은데 계정이 없다. 새로 설치한 서버다.
 * @param {string} adminUrl 슈퍼유저의 주소
 */
export async function prepare(adminUrl) {
  const id = `gm_${crypto.randomBytes(4).toString('hex')}`;
  const names = { id, adminUrl, app: `${id}_app`, single: `${id}_single`, templates: { roles: `${id}_tpl_roles`, single: `${id}_tpl_single`, fresh: `${id}_tpl_fresh` } };
  await run(adminUrl, [
    `CREATE ROLE ${names.single} LOGIN PASSWORD '${names.single}'`,
    `CREATE DATABASE ${names.templates.fresh}`,
    `CREATE DATABASE ${names.templates.single} OWNER ${names.single}`,
  ]);
  await using(at(adminUrl, names.templates.fresh), async handle => {
    await migrateSchema(handle, () => {});
    await grantAppLogin(handle, names.app, names.app);
  });
  await run(adminUrl, [`CREATE DATABASE ${names.templates.roles} TEMPLATE ${names.templates.fresh}`]);
  const cookies = {};
  await using(at(adminUrl, names.templates.roles), async handle => { cookies.roles = await addAccount(handle); });
  await using(at(adminUrl, names.templates.single, names.single), async handle => {
    await migrateSchema(handle, () => {});
    cookies.single = await addAccount(handle);
  });
  return { ...names, cookies };
}

/** prepare 와 시험이 만든 것만 치운다. */
export async function cleanup({ id, adminUrl, app, single }) {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const { rows } = await client.query('SELECT datname FROM pg_database WHERE starts_with(datname, $1)', [`${id}_`]);
    for (const { datname } of rows) await client.query(`DROP DATABASE ${datname} WITH (FORCE)`);
    for (const role of [app, single]) await client.query(`DROP ROLE IF EXISTS ${role}`);
  } finally {
    await client.end();
  }
}
