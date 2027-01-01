import type { ColumnType, Generated } from 'kysely'

/** 읽으면 Date 이고, 쓸 때는 ISO 글자도 받는다. */
type Time = ColumnType<Date, Date | string>
type NullableTime = ColumnType<Date | null, Date | string | null | undefined, Date | string | null>

/** 조직의 데이터. `Tenant.run` 이 주는 트랜잭션에서만 보인다. */
export type OrgDatabase = {
  tokens: {
    org_id: string
    id: number
    name: string
    hash: string
    scope: string
    created_at: Time
    last_used_at: NullableTime
    revoked_at: NullableTime
    deleted_at: NullableTime
  }
  revisions: { org_id: string; id: number; created_at: Time; author: string; token_id: number | null; message: string; source: string }
  file_versions: { org_id: string; path: string; revision_id: number; content: Buffer | null; hash: string | null }
  head: { org_id: string; path: string; revision_id: number; hash: string }
  forms: {
    org_id: string
    id: string
    link_hash: string
    token_id: number | null
    revision: number
    payload: string
    status: string
    selection: string | null
    created_at: Time
    opened_at: NullableTime
    ping_at: NullableTime
    finished_at: NullableTime
  }
  proposals: {
    org_id: string
    id: number
    title: string
    description: string
    project: string | null
    token_id: number | null
    author: string
    status: string
    created_at: Time
    decided_at: NullableTime
    note: string | null
    revision_id: number | null
  }
  proposal_changes: { org_id: string; proposal_id: number; path: string; content: Buffer | null; base_hash: string | null }
  org_setting: { org_id: string; public_read: boolean }
}

/** 조직과 상관없는 테이블. 풀에서 바로 쓴다. 조직의 테이블은 여기 없어, 감싸지 않은 질의가 타입 검사에서 걸린다. */
export type ServerDatabase = {
  previous_admin_token: { id: Generated<boolean>; hash: string | null; created_at: Time; expires_at: NullableTime; last_used_at: NullableTime; revoked_at: NullableTime }
  sqlite_import: { id: Generated<boolean>; files: string; digest: string; tables: ColumnType<unknown, string>; imported_at: Time }
}
