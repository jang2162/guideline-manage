import crypto from 'node:crypto'
import { t } from '../../../../cli/src/i18n.js'
import { lockOrg, nextId } from '../tenant.ts'
import type { OrgTx } from '../tenant.ts'
import { isId, iso, isoOrNull, sha256 } from '../values.ts'

export class TokenError extends Error {}

const NAME = /^[A-Za-z0-9._-]{1,64}$/
const SCOPES = ['read', 'propose', 'admin']
const TOUCH_EVERY_MS = 60_000
const hashOf = (token: string): string => sha256(Buffer.from(token, 'utf8'))

/** 에이전트용 발급 토큰. 원문은 발급할 때 한 번만 돌려주고 해시만 저장한다. */
export function createTokens(tx: OrgTx, { now = () => new Date() }: { now?: () => Date } = {}) {
  const { trx, orgId } = tx

  async function issue({ name, scope }: { name: string; scope: string }): Promise<{ id: number; token: string }> {
    if (!NAME.test(name ?? '')) throw new TokenError(t('tokens.badName'))
    if (!SCOPES.includes(scope)) throw new TokenError(t('tokens.badScope'))
    await lockOrg(tx)
    if (await trx.selectFrom('tokens').select('id').where('name', '=', name).where('deleted_at', 'is', null).executeTakeFirst()) {
      throw new TokenError(t('tokens.nameTaken', { name }))
    }
    const token = `glt_${crypto.randomBytes(32).toString('base64url')}`
    const id = await nextId(tx, 'tokens')
    await trx.insertInto('tokens').values({ org_id: orgId, id, name, hash: hashOf(token), scope, created_at: now() }).execute()
    return { id, token }
  }

  async function list() {
    const rows = await trx.selectFrom('tokens').select(['id', 'name', 'scope', 'created_at', 'last_used_at', 'revoked_at']).where('deleted_at', 'is', null).orderBy('id').execute()
    return rows.map((r) => ({ id: r.id, name: r.name, scope: r.scope, createdAt: iso(r.created_at), lastUsedAt: isoOrNull(r.last_used_at), revokedAt: isoOrNull(r.revoked_at) }))
  }

  /** @returns 이번에 폐기했으면 true */
  async function revoke(id: number): Promise<boolean> {
    if (!isId(id)) return false
    const r = await trx.updateTable('tokens').set({ revoked_at: now() }).where('id', '=', id).where('revoked_at', 'is', null).executeTakeFirst()
    return r.numUpdatedRows > 0n
  }

  /**
   * 폐기한 토큰을 목록에서 숨긴다. 행은 리비전이 가리키므로 지우지 않는다.
   * @returns 이번에 숨겼으면 true(쓰는 중이거나 이미 숨긴 토큰이면 false)
   */
  async function remove(id: number): Promise<boolean> {
    if (!isId(id)) return false
    const r = await trx.updateTable('tokens').set({ deleted_at: now() }).where('id', '=', id).where('revoked_at', 'is not', null).where('deleted_at', 'is', null).executeTakeFirst()
    return r.numUpdatedRows > 0n
  }

  /** 없거나 폐기됐으면 null. */
  async function verify(token: string): Promise<{ id: number; name: string; scope: string } | null> {
    if (typeof token !== 'string' || !token.startsWith('glt_')) return null
    const row = await trx.selectFrom('tokens').select(['id', 'name', 'scope', 'last_used_at', 'revoked_at']).where('hash', '=', hashOf(token)).executeTakeFirst()
    if (!row || row.revoked_at) return null
    const at = now()
    if (!row.last_used_at || at.getTime() - row.last_used_at.getTime() >= TOUCH_EVERY_MS) {
      await trx.updateTable('tokens').set({ last_used_at: at }).where('id', '=', row.id).execute()
    }
    return { id: row.id, name: row.name, scope: row.scope }
  }

  return { issue, list, revoke, remove, verify }
}
