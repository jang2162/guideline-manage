import { withTenant } from '@sillplate/db'
import type { DbMode } from '@sillplate/db'
import { sql } from 'kysely'
import type { Transaction } from 'kysely'
import type { Pg } from './client.ts'
import type { OrgDatabase } from './types.ts'

/** 조직 하나의 행만 보이는 트랜잭션. 저장 계층의 함수는 이것을 받는다. 넣는 행의 org_id 는 여기서만 온다. */
export type OrgTx = { readonly orgId: string; readonly trx: Transaction<OrgDatabase> }

/**
 * 조직의 데이터에 닿는 유일한 길. `run` 하나가 트랜잭션 하나이고, 던지면 모두 되돌린다.
 *
 * - `run` 안에서 요청 본문을 읽거나 폼의 결과를 기다리지 않는다. 연결을 쥔 채라 풀이 마른다.
 * - `run` 안에서 풀이나 다른 `run` 을 쓰지 않는다. 연결을 둘 쥐면 풀이 찼을 때 서로 기다린다.
 */
export type Tenant = {
  readonly orgId: string
  run<T>(work: (tx: OrgTx) => Promise<T>): Promise<T>
}

/** orgId 는 요청이 보낸 값이 아니라 서버가 정한 조직의 것이어야 한다. */
export function tenantOf(pg: Pg, mode: DbMode, orgId: string): Tenant {
  return {
    orgId,
    run: (work) => withTenant(pg.db, orgId, (trx) => work({ orgId, trx: trx as Transaction<OrgDatabase> }), mode),
  }
}

/** 다른 advisory lock 과 겹치지 않게 하는 고정값. */
const ORG_LOCK_SEED = 35020261225
const FORMS_LOCK_SEED = 35020261227
/** 도는 서버가 함께 잡고 있는 잠금. 복원은 혼자 잡을 수 있을 때만 한다. */
export const SERVER_LOCK = 35020261226

/** 조직의 잠금을 이미 잡은 트랜잭션. 저장 계층의 함수가 서로 부를 때 거듭 묻지 않는다. */
const locked = new WeakSet<object>()

/**
 * 조직의 데이터를 고치는 다른 트랜잭션이 끝나기를 기다리고, 끝날 때까지 새로 들어오지 못하게 한다.
 * 리비전, 제안, 토큰을 고치는 트랜잭션은 **맨 먼저** 이것을 잡고 그다음에 읽는다. 읽은 뒤에 잡으면 겹친 저장이 같은 번호를 만들거나 서로를 덮어쓴다.
 */
export async function lockOrg({ trx, orgId }: OrgTx): Promise<void> {
  if (locked.has(trx)) return
  await sql`SELECT pg_advisory_xact_lock(hashtextextended(${orgId}, ${sql.lit(ORG_LOCK_SEED)}))`.execute(trx)
  locked.add(trx)
}

/** 폼을 만드는 요청끼리만 차례를 세운다. 리비전의 저장과는 서로 기다리지 않는다. */
export async function lockForms({ trx, orgId }: OrgTx): Promise<void> {
  await sql`SELECT pg_advisory_xact_lock(hashtextextended(${orgId}, ${sql.lit(FORMS_LOCK_SEED)}))`.execute(trx)
}

/** 다음 번호. `lockOrg` 를 잡은 뒤에 부른다. */
export async function nextId({ trx }: OrgTx, table: 'tokens' | 'revisions' | 'proposals'): Promise<number> {
  const { id } = await trx.selectFrom(table).select((eb) => eb.fn.coalesce(eb.fn.max('id'), eb.lit(0)).as('id')).executeTakeFirstOrThrow()
  return Number(id) + 1
}
