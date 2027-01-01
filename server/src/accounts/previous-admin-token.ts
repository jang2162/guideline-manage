import type { Kysely } from 'kysely'
import type { ServerDatabase } from '../pg/types.ts'
import { iso, isoOrNull, sha256 } from '../pg/values.ts'
import type { Instance } from './instance.ts'

/**
 * 0.35 까지 `GUIDELINE_ADMIN_TOKEN` 이던 토큰. CLI 와 에이전트가 갑자기 멈추지 않게 90일 동안 더 받는다. 1.0.0 에서 이 파일째 지운다.
 *
 * 0.35 는 이 토큰을 DB 에 두지 않았다. 그래서 새 버전이 처음 뜰 때 환경 변수를 한 번 읽는다. 줄이 생긴 뒤에는 다시 읽지 않는다.
 * 다시 읽으면 기한이 늘고, 폐기한 토큰이 살아난다.
 */
type Db = Kysely<ServerDatabase>

const DAYS = 90
const MIN_LENGTH = 32
const TOUCH_EVERY_MS = 60_000
const hashOf = (token: string): string => sha256(Buffer.from(token, 'utf8'))

/** 토큰 목록에서의 id. 나머지 토큰은 번호다. */
export const PREVIOUS_ADMIN_TOKEN_ID = 'previous-admin-token'

export type PreviousAdminToken = { createdAt: string; expiresAt: string; lastUsedAt: string | null }

/**
 * 서버가 듣기 전에 부른다.
 * - `carried`: 이번에 옮겼다
 * - `known`: 앞서 정했다. 환경 변수를 보지 않았다
 * - `missing`: 옮겨야 하는데 환경 변수가 비었다. 계정을 만들기 전이면 채우고 다시 띄울 수 있다
 * - `none`: 옮길 것이 없는 서버다
 */
export type CarryResult = { kind: 'carried'; expiresAt: string } | { kind: 'known' | 'missing' | 'none' }

export async function carryOver(db: Db, token: string | undefined, { adopted, completed }: Instance, now: Date = new Date()): Promise<CarryResult> {
  if (await db.selectFrom('previous_admin_token').select('id').executeTakeFirst()) return { kind: 'known' }
  if (!adopted) return { kind: 'none' }
  if (completed) {
    // 계정이 생겼으니 더 기다리지 않는다. 나중에 환경 변수가 생겨도 관리자 토큰이 되지 않는다.
    await refuse(db, now)
    return { kind: 'none' }
  }
  if (!token || token.length < MIN_LENGTH) return { kind: 'missing' }
  const expires = new Date(now.getTime() + DAYS * 86_400_000)
  await db
    .insertInto('previous_admin_token')
    .values({ hash: hashOf(token), created_at: now, expires_at: expires })
    .onConflict((oc) => oc.doNothing())
    .execute()
  return { kind: 'carried', expiresAt: expires.toISOString() }
}

/** 옮기지 않기로 적는다. 이미 정했으면 그대로 둔다. */
export async function refuse(db: Db, now: Date = new Date()): Promise<void> {
  await db
    .insertInto('previous_admin_token')
    .values({ hash: null, created_at: now, expires_at: null })
    .onConflict((oc) => oc.doNothing())
    .execute()
}

const stored = (db: Db) =>
  db
    .selectFrom('previous_admin_token')
    .select(['hash', 'created_at', 'expires_at', 'last_used_at'])
    .where('hash', 'is not', null)
    .where('revoked_at', 'is', null)
    .executeTakeFirst()

/** 폐기하지 않은 것. 만료됐어도 준다. 목록에서 왜 끊겼는지 볼 수 있어야 한다. */
export async function get(db: Db): Promise<PreviousAdminToken | null> {
  const row = await stored(db)
  return row ? { createdAt: iso(row.created_at), expiresAt: iso(row.expires_at!), lastUsedAt: isoOrNull(row.last_used_at) } : null
}

/** 맞지만 기한이 지났으면 `expired` 다. 토큰을 가진 사람에게만 만료를 알린다. */
export type Verdict = 'ok' | 'expired' | 'no'

/** `use` 면 마지막으로 쓴 때를 남긴다. 해시끼리 비교하므로 걸린 시간으로는 토큰을 알아낼 수 없다. */
export async function verify(db: Db, token: string, { use, now = new Date() }: { use: boolean; now?: Date }): Promise<Verdict> {
  const row = await stored(db)
  if (!row || row.hash !== hashOf(token)) return 'no'
  if (row.expires_at! <= now) return 'expired'
  if (use && (!row.last_used_at || now.getTime() - row.last_used_at.getTime() >= TOUCH_EVERY_MS)) {
    await db.updateTable('previous_admin_token').set({ last_used_at: now }).execute()
  }
  return 'ok'
}

/** @returns 이번에 폐기했으면 true */
export async function revoke(db: Db, now: Date = new Date()): Promise<boolean> {
  const r = await db.updateTable('previous_admin_token').set({ revoked_at: now }).where('hash', 'is not', null).where('revoked_at', 'is', null).executeTakeFirst()
  return r.numUpdatedRows > 0n
}
