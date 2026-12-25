import { contentProblem, isTextPath, pathProblem } from '../../../../cli/src/store-paths.js'
import { merge3 } from '../../../../cli/src/merge3.js'
import { unifiedDiff } from '../../../../cli/src/diff.js'
import { t } from '../../../../cli/src/i18n.js'
import { lockOrg, nextId } from '../tenant.ts'
import type { OrgTx } from '../tenant.ts'
import { below, hasNul, isId, iso, isoOrNull, sha256 } from '../values.ts'
import { createStore } from './store.ts'
import type { Problem } from './store.ts'

export class ProposalError extends Error {
  readonly status: number
  readonly extra: Record<string, unknown>
  readonly reason: string | undefined
  /**
   * @param status HTTP 상태
   * @param extra 응답에 함께 낼 것
   * @param reason 부르는 쪽이 갈라져야 하는 오류의 고정 이름
   */
  constructor(status: number, message: string, extra: Record<string, unknown> = {}, reason?: string) {
    super(message)
    this.status = status
    this.extra = extra
    this.reason = reason
  }
}

export type Change = { path: string; content: Buffer | null; base: string | null }
export type Input = { title: string; description?: string; project?: string | null; tokenId?: number | null; author: string; changes: Change[] }
export type PlannedFile = { path: string; result: 'same' | 'take' | 'merged' | 'conflict'; content: Buffer | null; headChanged: boolean; reason?: string; conflictText?: string }
export type Plan = { files: PlannedFile[]; conflicts: { path: string; reason: string }[] }

const MAX_CHANGES = 500
/** 한 번에 넣는 줄 수. 파일 하나가 1MB 까지다. */
const BATCH = 50
const utf8 = new TextDecoder('utf-8', { fatal: true })

/** 합칠 수 있는 텍스트면 문자열, 아니면 null. */
function textOf(p: string, buf: Buffer | null): string | null {
  if (buf === null || (!isTextPath(p) && buf.includes(0))) return null
  try {
    return utf8.decode(buf)
  } catch {
    return null
  }
}

/** UTF-8 로 읽히고 NUL 이 없으면 문자열, 아니면 null. 제안 화면·API 가 보일 때 쓴다(경로는 보지 않는다). */
export function readableText(buf: Buffer | null): string | null {
  if (buf === null || buf.includes(0)) return null
  try {
    return utf8.decode(buf)
  } catch {
    return null
  }
}

/**
 * 제안 파일 하나의 기준 대비 unified 차이. 기준(base)이나 제안 내용이 텍스트로 읽히지 않으면 null.
 * 더함(과 기준 내용을 못 찾은 경우)은 빈 기준, 지움은 빈 내용과 비교한다.
 * @param bases 기준의 해시 → 내용(store.contentsByHash)
 */
export function proposalDiff(bases: Map<string, Buffer>, c: { content: Buffer | null; base: string | null }, labels: { aLabel: string; bLabel: string }): string | null {
  const baseBuf = (c.base ? bases.get(c.base) : null) ?? null
  const bt = baseBuf === null ? '' : readableText(baseBuf)
  const pt = c.content === null ? '' : readableText(c.content)
  return bt === null || pt === null ? null : unifiedDiff(bt, pt, labels)
}

/**
 * 제안 저장과 수락 규칙. 고치는 함수는 맨 먼저 조직의 잠금을 잡는다. 그래서 읽은 원본과 제안이 끝날 때까지 바뀌지 않는다.
 * 던지면 트랜잭션째 되돌아가므로 반만 저장된 제안이 남지 않는다.
 */
export function createProposals(tx: OrgTx, { now = () => new Date() }: { now?: () => Date } = {}) {
  const { trx, orgId } = tx
  const store = createStore(tx, { now })

  const textProblem = (...values: (string | null | undefined)[]): void => {
    if (values.some((v) => typeof v === 'string' && hasNul(v))) throw new ProposalError(400, t('store.nulText'))
  }

  /** 입력을 검사하고 NFC 로 맞춘 변경 목록을 돌려준다. */
  async function checked({ title, description, project, changes }: Input): Promise<Change[]> {
    if (typeof title !== 'string' || title.trim() === '' || title.length > 200) throw new ProposalError(400, t('proposal.badTitle'))
    textProblem(title, description, project)
    if (!Array.isArray(changes) || changes.length === 0) throw new ProposalError(400, t('proposal.noChanges'))
    if (changes.length > MAX_CHANGES) throw new ProposalError(400, t('proposal.tooMany', { max: MAX_CHANGES }))
    const seen = new Set<string>()
    const out: Change[] = []
    const problems: Problem[] = []
    for (const c of changes) {
      const p = String(c.path ?? '').normalize('NFC')
      if (seen.has(p)) problems.push({ path: p, message: t('store.duplicatePath') })
      seen.add(p)
      const pp = pathProblem(p) ?? (c.content === null ? null : contentProblem(p, c.content))
      if (pp) problems.push({ path: p, message: pp })
      out.push({ path: p, content: c.content, base: c.base ?? null })
    }
    if (problems.length) throw new ProposalError(400, problems.map((x) => `${x.path}: ${x.message}`).join('; '), { problems })
    const head = await store.headHashes()
    const changed = out.some((c) => (head.get(c.path) ?? null) !== (c.content === null ? null : sha256(c.content)))
    if (!changed) throw new ProposalError(400, t('proposal.nothingChanged'))
    return out
  }

  /** 변경 묶음을 지금 원본에 얹어 본다. 저장하지 않는다. */
  async function plan(changes: Change[]): Promise<Plan> {
    const head = await store.headHashes()
    // 합쳐야 할 수 있는 파일의 기준과 지금 내용만 한 번에 읽는다.
    const wanted = changes.filter((c) => c.content !== null && c.base !== null && head.has(c.path) && head.get(c.path) !== c.base)
    const contents = await store.contentsByHash(wanted.flatMap((c) => [c.base!, head.get(c.path)!]))
    const files = changes.map((c): PlannedFile => {
      const cur = head.get(c.path) ?? null
      const want = c.content === null ? null : sha256(c.content)
      const headChanged = cur !== c.base
      const conflict = (reason: string, extra = {}): PlannedFile => ({ path: c.path, result: 'conflict', content: null, headChanged, reason, ...extra })
      if (cur === want) return { path: c.path, result: 'same', content: c.content, headChanged }
      if (!headChanged) return { path: c.path, result: 'take', content: c.content, headChanged }
      if (c.content === null) return conflict(t('proposal.deleteButChanged'))
      if (cur === null) return conflict(t('proposal.deletedUpstream'))
      if (c.base === null) return conflict(t('proposal.newButExists'))
      const baseContent = contents.get(c.base) ?? null
      if (baseContent === null) return conflict(t('proposal.noBase'))
      const bt = textOf(c.path, baseContent)
      const ct = textOf(c.path, contents.get(cur) ?? null)
      const wt = textOf(c.path, c.content)
      if (bt === null || ct === null || wt === null) return conflict(t('proposal.notText'))
      const m = merge3(bt, ct, wt)
      return m.ok ? { path: c.path, result: 'merged', content: Buffer.from(m.text), headChanged } : conflict(t('proposal.overlap'), { conflictText: m.text })
    })
    return { files, conflicts: files.filter((f) => f.result === 'conflict').map((f) => ({ path: f.path, reason: f.reason! })) }
  }

  /** 검사한 변경을 저장한다. 잠금을 잡은 뒤에 부른다. @returns 제안 번호 */
  async function insert(input: Input, changes: Change[]): Promise<number> {
    const id = await nextId(tx, 'proposals')
    await trx.insertInto('proposals').values({
      org_id: orgId, id, title: input.title.trim(), description: input.description ?? '', project: input.project ?? null, token_id: input.tokenId ?? null,
      author: input.author, status: 'pending', created_at: now(),
    }).execute()
    for (let i = 0; i < changes.length; i += BATCH) {
      await trx.insertInto('proposal_changes').values(changes.slice(i, i + BATCH).map((c) => ({ org_id: orgId, proposal_id: id, path: c.path, content: c.content, base_hash: c.base }))).execute()
    }
    return id
  }

  /** 검사한 뒤 저장한다. @returns 제안 번호 */
  async function create(input: Input): Promise<number> {
    await lockOrg(tx)
    return insert(input, await checked(input))
  }

  async function get(id: number) {
    if (!isId(id)) return null
    const p = await trx.selectFrom('proposals').selectAll().where('id', '=', id).executeTakeFirst()
    if (!p) return null
    const changes = await trx.selectFrom('proposal_changes').select(['path', 'content', 'base_hash']).where('proposal_id', '=', id).orderBy('path').execute()
    return {
      id: p.id, title: p.title, description: p.description, project: p.project, tokenId: p.token_id, author: p.author, status: p.status,
      createdAt: iso(p.created_at), decidedAt: isoOrNull(p.decided_at), note: p.note, revisionId: p.revision_id,
      changes: changes.map((c): Change => ({ path: c.path, content: c.content, base: c.base_hash })),
    }
  }

  async function pendingOf(id: number) {
    await lockOrg(tx)
    const p = await get(id)
    if (!p) throw new ProposalError(404, t('proposal.notFound'))
    if (p.status !== 'pending') throw new ProposalError(409, t('proposal.closed'), {}, 'proposal_closed')
    return p
  }

  const decide = (id: number, status: 'accepted' | 'rejected', note: string | null, revision: number | null) =>
    trx.updateTable('proposals').set({ status, decided_at: now(), note, revision_id: revision }).where('id', '=', id).execute()

  /** 충돌이 없으면 리비전 하나로 넣는다. 바뀐 것이 없으면 null. */
  async function accept(id: number): Promise<number | null> {
    const p = await pendingOf(id)
    const { files, conflicts } = await plan(p.changes)
    if (conflicts.length) throw new ProposalError(409, t('proposal.cannotAccept'), { conflicts }, 'proposal_conflict')
    return put(id, p, files)
  }

  /** 충돌이 없는 것을 확인한 파일을 리비전으로 넣고 수락한 것으로 적는다. */
  async function put(id: number, p: { title: string; author: string; tokenId?: number | null }, files: PlannedFile[]): Promise<number | null> {
    const changes = Object.fromEntries(files.filter((f) => f.result !== 'same').map((f) => [f.path, f.content]))
    const revision = Object.keys(changes).length
      ? await store.commit({ changes, author: p.author, tokenId: p.tokenId, message: t('proposal.revisionMessage', { id, title: p.title }), source: 'proposal' })
      : null
    await decide(id, 'accepted', null, revision)
    return revision
  }

  /** 저장하고, apply 면 바로 수락한다. apply 인데 충돌이면 저장하지 않는다. */
  async function submit(input: Input, { apply = false } = {}): Promise<{ id: number; status: string; revision: number | null }> {
    await lockOrg(tx)
    const changes = await checked(input)
    if (!apply) return { id: await insert(input, changes), status: 'pending', revision: null }
    const { files, conflicts } = await plan(changes)
    if (conflicts.length) throw new ProposalError(409, t('proposal.cannotApply'), { conflicts }, 'proposal_conflict')
    const id = await insert(input, changes)
    return { id, status: 'accepted', revision: await put(id, { ...input, title: input.title.trim() }, files) }
  }

  async function reject(id: number, note = ''): Promise<void> {
    textProblem(note)
    await pendingOf(id)
    await decide(id, 'rejected', note, null)
  }

  /** 파일 하나의 제안 내용을 고친다. 기준은 지금 원본으로 바뀐다. */
  async function setChange(id: number, path: string, content: Buffer): Promise<void> {
    const p = await pendingOf(id)
    if (!p.changes.some((c) => c.path === path)) throw new ProposalError(404, t('proposal.notInProposal'))
    const cp = contentProblem(path, content)
    if (cp) throw new ProposalError(400, `${path}: ${cp}`)
    const base = (await store.headHashes()).get(path) ?? null
    await trx.updateTable('proposal_changes').set({ content, base_hash: base }).where('proposal_id', '=', id).where('path', '=', path).execute()
  }

  async function dropChange(id: number, path: string): Promise<void> {
    const p = await pendingOf(id)
    if (!p.changes.some((c) => c.path === path)) throw new ProposalError(404, t('proposal.notInProposal'))
    if (p.changes.length === 1) throw new ProposalError(400, t('proposal.lastChange'))
    await trx.deleteFrom('proposal_changes').where('proposal_id', '=', id).where('path', '=', path).execute()
  }

  /** 제안 목록, 최신순. limit 이 없으면 전부(옛 API 주소가 그렇게 쓴다). */
  async function list({ status = null, tokenId = null, limit, offset = 0, before = Number.MAX_SAFE_INTEGER }:
    { status?: string | null; tokenId?: number | null; limit?: number; offset?: number; before?: number } = {}) {
    let q = trx.selectFrom('proposals as p').select(['p.id', 'p.title', 'p.project', 'p.author', 'p.status', 'p.created_at', 'p.decided_at', 'p.revision_id'])
      .select((eb) => eb.selectFrom('proposal_changes as c').select((e) => e.fn.countAll<string>().as('n')).whereRef('c.proposal_id', '=', 'p.id').as('n'))
      .where('p.id', '<', below(before)).orderBy('p.id', 'desc').offset(offset)
    if (status !== null) q = q.where('p.status', '=', status)
    if (tokenId !== null) q = q.where('p.token_id', '=', tokenId)
    if (limit !== undefined) q = q.limit(limit)
    return (await q.execute()).map((p) => ({
      id: p.id, title: p.title, project: p.project, author: p.author, status: p.status, createdAt: iso(p.created_at), decidedAt: isoOrNull(p.decided_at),
      revisionId: p.revision_id, changeCount: Number(p.n),
    }))
  }

  async function pendingCount(): Promise<number> {
    const { n } = await trx.selectFrom('proposals').select((eb) => eb.fn.countAll<string>().as('n')).where('status', '=', 'pending').executeTakeFirstOrThrow()
    return Number(n)
  }

  return { create, submit, get, list, pendingCount, plan, accept, reject, setChange, dropChange }
}
