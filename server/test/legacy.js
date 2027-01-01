// 0.35 가 만든 모양의 DB. 계정이 생기기 전이라 core 의 계정 테이블도, 0.36 에서 더한 테이블도 없다.
import { coreDbSource, grantAppLogin, runMigrations } from '@sillplate/db';
import { Migrator } from 'kysely/migration';
import { openPgForMigration } from '../src/pg/client.ts';
import { init } from '../src/pg/migrations/0001-init.ts';
import { testDb } from './pg.js';

/** 0.35 의 `migrate` 가 하던 일. kysely 는 모르는 마이그레이션이 적혀 있으면 던진다. 되돌릴 수 있는지를 이것으로 본다. */
export async function migrate035(handle) {
  const migrator = new Migrator({ db: handle.db, provider: { getMigrations: async () => ({ '0001-init': init }) }, migrationTableSchema: 'public' });
  await runMigrations({
    pool: handle.pool, sources: [coreDbSource],
    service: {
      name: 'guideline-server',
      async migrate() {
        const { error } = await migrator.migrateToLatest();
        if (error) throw error;
      },
      pending: async () => 0,
    },
  });
}

/** 0.35 의 `grant-app-login` 이 하던 일. */
export const grant035 = (handle, login) => grantAppLogin({
  pool: handle.pool, login,
  grants: [
    { tables: ['public.kysely_migration', 'public.sqlite_import'], privileges: ['SELECT'] },
    { tables: ['public.ended_sessions'], privileges: ['SELECT', 'INSERT', 'DELETE'] },
  ],
});

/** @param {import('node:test').TestContext} t */
export async function legacyDb(t) {
  const db = await testDb(t, { migrated: false });
  const handle = openPgForMigration({ DATABASE_URL: db.ownerUrl, DATABASE_POOL_MAX: 2 });
  db.onClose(() => handle.close());
  await migrate035(handle);
  await grant035(handle, db.app);
  return { db, handle };
}
