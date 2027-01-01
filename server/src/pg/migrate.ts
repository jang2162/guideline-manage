import { authGrants, authSource } from '@sillplate/auth'
import { assertMigrationsApplied, coreDbSource, dbReadiness, getMigrationStatus, grantAppLogin as grantLogin, runMigrations } from '@sillplate/db'
import type { MigrationStatus, ReadinessCheck, ServiceMigrator } from '@sillplate/db'
import { Migrator } from 'kysely/migration'
import type { Migration } from 'kysely/migration'
import { addAccountTables, hasAccountTables } from '../accounts/tables.ts'
import type { Pg } from './client.ts'
import { init } from './migrations/0001-init.ts'

export const SOURCES = [coreDbSource, authSource]

/** 이름순으로 적용한다. 배포한 항목은 고치지 않고 새 항목을 더한다. */
export const migrations: Record<string, Migration> = {
  '0001-init': init,
}

// 기록 테이블의 스키마는 한 번 정하면 바꾸지 않는다.
const migratorOf = (pg: Pg): Migrator =>
  new Migrator({ db: pg.db, provider: { getMigrations: async () => migrations }, migrationTableSchema: 'public' })

function serviceMigrator(pg: Pg): ServiceMigrator {
  const migrator = migratorOf(pg)
  return {
    name: 'guideline-server',
    async migrate() {
      const { error } = await migrator.migrateToLatest()
      if (error) throw error
      await addAccountTables(pg)
    },
    pending: async () => (await migrator.getMigrations()).filter((m) => !m.executedAt).length + ((await hasAccountTables(pg)) ? 0 : 1),
  }
}

/** core 다음에 이 서버의 스키마를 올린다. 두 번 돌려도 된다. */
export async function migrateSchema(pg: Pg, log: (line: string) => void): Promise<void> {
  await runMigrations({ pool: pg.pool, sources: SOURCES, service: serviceMigrator(pg), log })
}

export function schemaStatus(pg: Pg): Promise<MigrationStatus> {
  return getMigrationStatus({ pool: pg.pool, sources: SOURCES, service: serviceMigrator(pg) })
}

/** 올리지 않은 것이 있으면 던진다. 서버가 뜨기 전에 부른다. */
export async function assertSchema(pg: Pg): Promise<void> {
  await assertMigrationsApplied({ pool: pg.pool, sources: SOURCES, service: serviceMigrator(pg), command: 'guideline-server migrate' })
}

/** `/ready` 의 검사. 서버의 남은 마이그레이션까지 본다. */
export const readinessOf = (probe: Pg): ReadinessCheck[] => dbReadiness(probe.pool, SOURCES, { service: serviceMigrator(probe) })

/**
 * 서버(`serve`)의 DB 로그인에 필요한 권한만 준다. `migrate` 를 돌린 로그인으로 부른다. password 를 주면 로그인을 만들거나 비밀번호를 맞춘다.
 * 조직의 테이블은 주지 않는다. `Tenant.run` 을 빠뜨린 질의가 권한 오류로 드러나야 한다.
 */
export async function grantAppLogin({ pool }: Pg, login: string, password?: string): Promise<void> {
  await grantLogin({
    pool, login, password,
    grants: [
      // 뜰 때와 /ready 에서 남은 마이그레이션과 옮긴 기록을 읽는다.
      { tables: ['public.kysely_migration', 'public.sqlite_import'], privileges: ['SELECT'] },
      { tables: ['public.previous_admin_token'], privileges: ['SELECT', 'INSERT', 'UPDATE'] },
      ...authGrants,
    ],
  })
}
