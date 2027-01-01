// compose.yaml 의 backup 단계. DB 를 바꾸는 버전을 처음 적용하기 전에만 백업해야 한다.
// 마이그레이션이 늘었는데 이 단계를 고치지 않으면 백업 없이 조용히 지나간다. 그것을 여기서 막는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runMigrations } from '@sillplate/db';
import { Migrator } from 'kysely/migration';
import { tmpDir } from '../../cli/test/helpers.js';
import { addAccountTables } from '../src/accounts/tables.ts';
import { openPgForMigration } from '../src/pg/client.ts';
import { migrations, SOURCES } from '../src/pg/migrate.ts';
import { testDb } from './pg.js';

/**
 * 버전마다 처음 나간 마이그레이션. 오래된 것부터다. 낸 버전의 줄은 고치지 않는다.
 *
 * 마이그레이션을 더했으면 다음 버전의 줄을 새로 만들어 적고, compose.yaml 의 backup 을 함께 고친다:
 * 파일 이름(before-<버전>.dump), state 의 판정(새 마이그레이션이 만드는 것이 있는가), 주석과 echo 의 버전.
 */
const SHIPPED = {
  '0.35.0': ['@sillplate/db 0001_core_foundation.sql', '@sillplate/db 0002_service_adoption.sql', 'server 0001-init'],
  '0.36.0': ['@sillplate/auth 0001_auth.sql', '@sillplate/auth 0002_second_factor.sql', 'server account tables'],
};
const versions = Object.keys(SHIPPED);
const newest = versions.at(-1);

const compose = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../compose.yaml'), 'utf8');
const step = /^ {2}backup:\n([\s\S]*?)^ {2}\w/m.exec(compose)[1].replaceAll('$$', '$');
const stateSql = /psql -XAtc "(select case [^"]+)"/.exec(step)[1];

/** names 에 든 마이그레이션만 적용한 DB. */
async function databaseWith(t, names) {
  const db = await testDb(t, { migrated: false });
  if (names.length === 0) return db;
  const handle = openPgForMigration({ DATABASE_URL: db.ownerUrl, DATABASE_POOL_MAX: 2 });
  db.onClose(() => handle.close());
  const sources = SOURCES.flatMap(source => {
    const files = fs.readdirSync(source.dir).filter(f => names.includes(`${source.name} ${f}`));
    if (files.length === 0) return [];
    const dir = tmpDir('guideline-migrations-');
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    for (const f of files) fs.copyFileSync(path.join(source.dir, f), path.join(dir, f));
    return [{ ...source, dir }];
  });
  const own = Object.fromEntries(Object.entries(migrations).filter(([name]) => names.includes(`server ${name}`)));
  await runMigrations({
    pool: handle.pool, sources,
    service: {
      name: 'guideline-server',
      async migrate() {
        const { error } = await new Migrator({ db: handle.db, provider: { getMigrations: async () => own }, migrationTableSchema: 'public' }).migrateToLatest();
        if (error) throw error;
        if (names.includes('server account tables')) await addAccountTables(handle);
      },
      pending: async () => 0,
    },
  });
  return db;
}
const stateOf = async db => Object.values((await db.sql(stateSql))[0])[0];

test('backup: 마이그레이션이 늘면 다음 버전의 줄과 compose.yaml 의 판정을 고쳐야 한다', () => {
  const now = [...SOURCES.flatMap(s => fs.readdirSync(s.dir).map(f => `${s.name} ${f}`)), ...Object.keys(migrations).map(m => `server ${m}`), 'server account tables'];
  const known = Object.values(SHIPPED).flat();
  assert.deepEqual(now.filter(m => !known.includes(m)), [], '새 마이그레이션이 있다. 이 파일의 SHIPPED 에 적힌 대로 compose.yaml 의 backup 을 고친다');
  assert.deepEqual(known.filter(m => !now.includes(m)), [], '낸 마이그레이션은 지우거나 이름을 바꾸지 않는다');
});

test('backup: 파일 이름과 글이 마지막으로 DB 를 바꾼 버전을 말한다', () => {
  const before = compose.slice(compose.indexOf('# Before the migrations of'), compose.indexOf('\n  backup:\n'));
  const named = [...`${before}${step}`.matchAll(/\b(\d+\.\d+\.\d+)\b/g)].map(m => m[1]);
  assert.ok(step.includes(`file=/backups/before-${newest}.dump`));
  assert.deepEqual([...new Set(named)], [newest]);
});

test('backup: 빈 DB 와 이미 적용한 DB 는 지나가고, 앞 버전의 DB 는 백업한다', async t => {
  assert.equal(await stateOf(await databaseWith(t, [])), 'empty');
  for (const [i, version] of versions.entries()) {
    const db = await databaseWith(t, Object.values(SHIPPED).slice(0, i + 1).flat());
    assert.equal(await stateOf(db), version === newest ? 'applied' : 'before', version);
  }
});

test('backup: migrate 는 백업이 성공한 뒤에만 시작한다', () => {
  const migrate = /^ {2}migrate:\n([\s\S]*?)^ {2}\w/m.exec(compose.replace(/^ {2}#.*\n/gm, ''))[1];
  assert.match(migrate, /depends_on:\n {6}backup:\n {8}condition: service_completed_successfully\n/);
  assert.match(step, /entrypoint: \['sh', '-euc'\]/);
  assert.match(step, /umask 077/);
});
