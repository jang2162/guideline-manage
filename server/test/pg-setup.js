// 시험이 쓰는 PostgreSQL 을 준비한다. scripts/test.js 가 시험 전체에서 한 번 부른다.
import crypto from 'node:crypto';
import pg from 'pg';
import { openPgForMigration } from '../src/pg/client.ts';
import { grantAppLogin, migrateSchema } from '../src/pg/migrate.ts';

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
 * 로그인 둘과, 마이그레이션을 마친 본 DB 둘을 만든다. 시험마다 본을 복제한다. 비밀번호는 로그인의 이름과 같다.
 * - roles: 슈퍼유저가 올린 DB. 서버는 권한이 적은 app 로그인으로 붙는다. compose 와 같다.
 * - single: 역할을 만들 수 없는 로그인이 올린 DB. 관리형 DB 와 같다.
 * @param {string} adminUrl 슈퍼유저의 주소
 */
export async function prepare(adminUrl) {
  const id = `gm_${crypto.randomBytes(4).toString('hex')}`;
  const names = { id, adminUrl, app: `${id}_app`, single: `${id}_single`, templates: { roles: `${id}_tpl_roles`, single: `${id}_tpl_single` } };
  await run(adminUrl, [
    `CREATE ROLE ${names.single} LOGIN PASSWORD '${names.single}'`,
    `CREATE DATABASE ${names.templates.roles}`,
    `CREATE DATABASE ${names.templates.single} OWNER ${names.single}`,
  ]);
  await using(at(adminUrl, names.templates.roles), async handle => {
    await migrateSchema(handle, () => {});
    await grantAppLogin(handle, names.app, names.app);
  });
  await using(at(adminUrl, names.templates.single, names.single), handle => migrateSchema(handle, () => {}));
  return names;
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
