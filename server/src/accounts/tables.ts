import { sql } from 'kysely'
import type { Pg } from '../pg/client.ts'

/**
 * 계정을 들이면서(0.36.0) 더한 테이블. kysely 의 마이그레이션에 넣지 않는다.
 * 넣으면 0.35 의 `migrate` 가 모르는 마이그레이션을 보고 멈춰, 되돌릴 때 평소처럼 배포할 수 없다. 0.35 로 되돌릴 일이 없어지면 다음 것부터는 마이그레이션에 넣는다.
 */
const PREVIOUS_ADMIN_TOKEN = sql`
  CREATE TABLE public.previous_admin_token (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    -- NULL 이면 옮기지 않기로 정한 것이다. 줄이 있으면 환경 변수를 다시 읽지 않는다.
    hash text COLLATE "C",
    created_at timestamptz(3) NOT NULL,
    expires_at timestamptz(3),
    last_used_at timestamptz(3),
    revoked_at timestamptz(3),
    CHECK ((hash IS NULL) = (expires_at IS NULL))
  )`
const ORG_SETTING = sql`
  CREATE TABLE public.org_setting (
    org_id uuid PRIMARY KEY,
    -- 로그인하지 않은 사람이 지침을 읽을 수 있는가. 줄이 없으면 읽을 수 없다.
    public_read boolean NOT NULL
  )`

async function exists(pg: Pg, table: string): Promise<boolean> {
  const { rows } = await sql<{ found: boolean }>`SELECT to_regclass(${`public.${table}`}) IS NOT NULL AS found`.execute(pg.db)
  return rows[0]!.found
}

export const hasAccountTables = async (pg: Pg): Promise<boolean> => (await exists(pg, 'previous_admin_token')) && (await exists(pg, 'org_setting'))

/** 이 서버의 첫 스키마가 있는가. 없으면 빈 DB 다. */
export const hasServerSchema = (pg: Pg): Promise<boolean> => exists(pg, 'sqlite_import')

/** `migrate` 가 잠금을 쥔 채 부른다. 두 번 돌려도 된다. */
export async function addAccountTables(pg: Pg): Promise<void> {
  if (await hasAccountTables(pg)) return
  await pg.db.transaction().execute(async (trx) => {
    await PREVIOUS_ADMIN_TOKEN.execute(trx)
    await ORG_SETTING.execute(trx)
    await sql`SELECT core.enable_tenant_rls('public.org_setting'::regclass)`.execute(trx)
  })
}
