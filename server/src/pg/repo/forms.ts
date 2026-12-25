import crypto from 'node:crypto'
import { sql } from 'kysely'
import { safeEqual } from '../../session.js'
import { lockForms } from '../tenant.ts'
import type { OrgTx } from '../tenant.ts'
import { iso, isoOrNull, sha256 } from '../values.ts'

/** 폼 수명. 열지 않으면 10분, 연 뒤 ping 이 90초 없으면 만료. 하루 지난 폼은 지운다. */
export const FORM_TIMERS = { notOpenedMs: 10 * 60 * 1000, gapMs: 90 * 1000, keepMs: 24 * 60 * 60 * 1000 }

/**
 * 저장해 두는 폼의 상한. 토큰 없이 만든 폼이 한 몫을 함께 쓰고, 토큰은 저마다, 환경 변수의 관리자 토큰도 따로 한 몫을 갖는다.
 * 그래서 한쪽이 차도 다른 쪽의 새 폼을 막지 않는다. 이미 만든 폼은 어느 때도 막지 않는다.
 */
export const FORM_LIMITS = {
  shared: { pending: 120, bytes: 48 * 1024 * 1024 },
  owned: { pending: 60, bytes: 32 * 1024 * 1024 },
  /** 폼 하나의 결과. */
  selectionBytes: 512 * 1024,
  /** 자리가 모자라면 끝난 지 이만큼 지난 결과부터 지운다. 기다리는 CLI 는 30초 안에 결과를 받아 간다. */
  graceMs: 10 * 60 * 1000,
}

/** 환경 변수의 관리자 토큰으로 만든 폼의 token_id. 발급 토큰의 번호는 1부터다. */
export const ADMIN_OWNER = 0

/** 자리가 없어 폼을 만들지 못했다. */
export class FormsFullError extends Error {}
/** 폼의 결과가 상한보다 크다. */
export class SelectionTooLargeError extends Error {}

type Payload = Record<string, any>
type Status = 'submitted' | 'cancelled' | 'expired'

/** 끝난 폼에 남기는 재료: 닫힌 화면의 제목과 부제에 쓰는 것만. */
function closedPayload(payload: Payload): string {
  const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, 1000) : undefined)
  const p = payload.project ?? {}
  return JSON.stringify({
    mode: text(payload.mode), ...(payload.personal ? { personal: { role: text(payload.personal.role) } } : {}),
    project: { name: text(p.name), path: text(p.path), isNew: p.isNew === true, nested: p.nested === true }, items: [], overrides: [],
  })
}
// 0.33.0 까지는 끝난 폼도 재료를 다 갖고 있었다. 그런 행은 읽지 않고 이것으로 바꾼다.
const EMPTY_PAYLOAD = JSON.stringify({ project: { path: '' }, items: [], overrides: [] })
const CLOSED_MAX = 8 * 1024
/** create 가 만드는 모양. 다른 글자는 DB 에 묻지 않는다. */
const ID = /^[A-Za-z0-9_-]{1,64}$/

type Options = { now?: () => Date; timers?: typeof FORM_TIMERS; limits?: typeof FORM_LIMITS }

/** 내보내기 폼. 링크 토큰은 해시만 저장한다. 만료는 읽을 때와 sweep 이 기록한다. 끝나면 재료(payload)를 비우고 상태와 결과만 하루 남긴다. */
export function createForms(tx: OrgTx, { now = () => new Date(), timers = FORM_TIMERS, limits = FORM_LIMITS }: Options = {}) {
  const { trx, orgId } = tx
  const hashOf = (link: string): string => sha256(Buffer.from(String(link), 'utf8'))
  const ago = (ms: number): Date => new Date(now().getTime() - ms)

  function expired(row: { status: string; created_at: Date; opened_at: Date | null; ping_at: Date | null }): boolean {
    if (row.status !== 'pending') return false
    const at = now().getTime()
    if (!row.opened_at) return at - row.created_at.getTime() >= timers.notOpenedMs
    return at - (row.ping_at ?? row.opened_at).getTime() >= timers.gapMs
  }

  const rowOf = (id: string) => trx.selectFrom('forms').selectAll().where('id', '=', id).executeTakeFirst()

  /** 끝난 것으로 적고 재료를 비운다. @returns 이번에 끝냈으면 true */
  async function close(id: string, status: Status, selection: string | null): Promise<boolean> {
    const row = ID.test(id) ? await rowOf(id) : undefined
    if (row?.status !== 'pending') return false
    const r = await trx.updateTable('forms').set({ status, selection, payload: closedPayload(JSON.parse(row.payload)), finished_at: now() })
      .where('id', '=', id).where('status', '=', 'pending').executeTakeFirst()
    return r.numUpdatedRows > 0n
  }

  async function load(id: string) {
    let row = ID.test(id) ? await rowOf(id) : undefined
    if (row && expired(row)) {
      await close(id, 'expired', null)
      row = await rowOf(id)
    }
    if (!row) return null
    return {
      id: row.id, linkHash: row.link_hash, tokenId: row.token_id, revision: row.revision, payload: JSON.parse(row.payload) as Payload, status: row.status,
      selection: row.selection ? (JSON.parse(row.selection) as Payload) : null, createdAt: iso(row.created_at), openedAt: isoOrNull(row.opened_at),
    }
  }

  /** 하루 지난 폼을 지우고, 만료된 폼을 닫고, 끝난 폼에 남은 재료를 비운다. */
  async function sweep(): Promise<void> {
    await trx.deleteFrom('forms').where('created_at', '<', ago(timers.keepMs)).execute()
    const pending = await trx.selectFrom('forms').select(['id', 'status', 'created_at', 'opened_at', 'ping_at']).where('status', '=', 'pending').execute()
    for (const row of pending) if (expired(row)) await close(row.id, 'expired', null)
    await trx.updateTable('forms').set({ payload: EMPTY_PAYLOAD }).where('status', '<>', 'pending').where(sql<boolean>`octet_length(payload) > ${CLOSED_MAX}`).execute()
  }

  async function usage(tokenId: number | null): Promise<{ pending: number; bytes: number }> {
    const { rows } = await sql<{ pending: string; bytes: string }>`SELECT count(*) FILTER (WHERE status = 'pending') AS pending,
      COALESCE(sum(octet_length(payload) + COALESCE(octet_length(selection), 0)), 0) AS bytes FROM forms WHERE token_id IS NOT DISTINCT FROM ${tokenId}::integer`.execute(trx)
    return { pending: Number(rows[0]!.pending), bytes: Number(rows[0]!.bytes) }
  }

  /** 그 몫에 크기가 bytes 인 폼이 들어갈 자리가 있는가. 모자라면 끝난 폼부터 지워 본다. */
  async function hasRoom(tokenId: number | null, bytes: number): Promise<boolean> {
    const max = tokenId === null ? limits.shared : limits.owned
    const used = await usage(tokenId)
    if (used.pending >= max.pending) return false
    if (used.bytes + bytes <= max.bytes) return true
    await trx.deleteFrom('forms').where(sql<boolean>`token_id IS NOT DISTINCT FROM ${tokenId}::integer`).where('status', '<>', 'pending').where('finished_at', '<', ago(limits.graceMs)).execute()
    return (await usage(tokenId)).bytes + bytes <= max.bytes
  }

  return {
    /** 자리가 없으면 FormsFullError. */
    async create({ tokenId, revision, payload }: { tokenId: number | null; revision: number; payload: Payload }): Promise<{ id: string; link: string; createdAt: string }> {
      // 함께 온 요청들이 남은 자리 하나를 저마다 보고 모두 들어오지 못하게 한다.
      await lockForms(tx)
      await sweep()
      const text = JSON.stringify(payload)
      if (!(await hasRoom(tokenId ?? null, Buffer.byteLength(text)))) throw new FormsFullError()
      const id = crypto.randomBytes(9).toString('base64url')
      const link = crypto.randomBytes(24).toString('base64url')
      const at = now()
      await trx.insertInto('forms').values({ org_id: orgId, id, link_hash: hashOf(link), token_id: tokenId ?? null, revision, payload: text, status: 'pending', created_at: at }).execute()
      return { id, link, createdAt: iso(at) }
    },
    load,
    async checkLink(id: string, link: string | undefined) {
      const f = await load(id)
      return f && typeof link === 'string' && safeEqual(hashOf(link), f.linkHash) ? f : null
    },
    async open(id: string): Promise<void> {
      const at = now()
      await trx.updateTable('forms').set((eb) => ({ opened_at: eb.fn.coalesce('opened_at', eb.val(at)), ping_at: at })).where('id', '=', id).where('status', '=', 'pending').execute()
    },
    async ping(id: string): Promise<void> {
      await trx.updateTable('forms').set({ ping_at: now() }).where('id', '=', id).where('status', '=', 'pending').execute()
    },
    /** 결과가 너무 크면 SelectionTooLargeError. @returns 이번에 끝냈으면 true */
    async finish(id: string, status: Status, selection: Payload | null = null): Promise<boolean> {
      const text = selection === null ? null : JSON.stringify(selection)
      if (text !== null && Buffer.byteLength(text) > limits.selectionBytes) throw new SelectionTooLargeError()
      return close(id, status, text)
    },
    sweep,
  }
}
