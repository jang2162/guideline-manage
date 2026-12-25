import { sql } from 'kysely'
import { writeProblems } from '../../../../cli/src/store-paths.js'
import { t } from '../../../../cli/src/i18n.js'
import { lockOrg, nextId } from '../tenant.ts'
import type { OrgTx } from '../tenant.ts'
import { below, hasNul, isId, iso, sha256 } from '../values.ts'

export class ConflictError extends Error {
  readonly paths: string[]
  /** @param paths 지금 해시가 base 와 다른 경로 */
  constructor(paths: string[]) {
    super(t('store.conflict', { paths: paths.join(', ') }))
    this.paths = paths
  }
}

export type Problem = { path: string; message: string }

export class WriteError extends Error {
  readonly problems: Problem[]
  constructor(problems: Problem[]) {
    super(problems.map((p) => (p.path ? `${p.path}: ${p.message}` : p.message)).join('\n'))
    this.problems = problems
  }
}

export type Source = 'import' | 'web' | 'revert' | 'proposal' | 'seed'
export type Meta = { author: string; tokenId?: number | null; message?: string }
export type Commit = {
  changes: Record<string, Buffer | string | null>
  /** 경로 → 쓰기 전에 본 해시(null 은 없던 파일). 하나라도 지금과 다르면 ConflictError */
  base?: Record<string, string | null>
  author: string
  tokenId?: number | null
  message: string
  source: Source
}
export type Revision = { id: number; createdAt: string; author: string; tokenId: number | null; message: string; source: string }
type Page = { before?: number; limit?: number; offset?: number }

const byFirst = ([a]: [string, ...unknown[]], [b]: [string, ...unknown[]]): number => (a < b ? -1 : a > b ? 1 : 0)
/** 한 번에 넣는 줄 수. 파일 하나가 1MB 까지다. */
const BATCH = 50

/** 경로별 파일과 그 이력. 한 번의 쓰기가 리비전 하나다. 함수는 모두 tx 의 트랜잭션 안에서 돈다. */
export function createStore(tx: OrgTx, { now = () => new Date() }: { now?: () => Date } = {}) {
  const { trx, orgId } = tx

  /** 최신 리비전 번호. 없으면 0. */
  async function headRevision(): Promise<number> {
    return (await nextId(tx, 'revisions')) - 1
  }

  /** 지금 있는 파일의 경로 → 해시. 경로순. */
  async function headHashes(): Promise<Map<string, string>> {
    const rows = await trx.selectFrom('head').select(['path', 'hash']).orderBy('path').execute()
    return new Map(rows.map((r) => [r.path, r.hash]))
  }

  async function versionAt(path: string, rev: number) {
    if (hasNul(path)) return undefined
    return trx.selectFrom('file_versions').select(['content', 'hash']).where('path', '=', path).where('revision_id', '<=', below(rev))
      .orderBy('revision_id', 'desc').limit(1).executeTakeFirst()
  }

  /** 리비전 rev 시점의 내용. 없거나 지워졌으면 null. */
  async function fileAt(path: string, rev: number): Promise<Buffer | null> {
    return (await versionAt(path, rev))?.content ?? null
  }

  /** 리비전 rev 시점의 파일과 내용 전부. 경로순. */
  async function filesAt(rev: number): Promise<{ path: string; hash: string; content: Buffer }[]> {
    const { rows } = await sql<{ path: string; hash: string; content: Buffer }>`SELECT path, hash, content FROM (
        SELECT DISTINCT ON (path) path, hash, content FROM file_versions WHERE revision_id <= ${below(rev)} ORDER BY path, revision_id DESC
      ) last WHERE hash IS NOT NULL ORDER BY path`.execute(trx)
    return rows
  }

  /** 해시마다의 내용. 없는 해시는 담지 않는다. */
  async function contentsByHash(hashes: string[]): Promise<Map<string, Buffer>> {
    if (hashes.length === 0) return new Map()
    const rows = await trx.selectFrom('file_versions').distinctOn('hash').select(['hash', 'content']).where('hash', 'in', [...new Set(hashes)]).orderBy('hash').execute()
    return new Map(rows.map((r) => [r.hash!, r.content!]))
  }

  /** path 가 내용 hash 였던 마지막 리비전. 없으면 null. 옛 버전으로 되돌리는 제안을 알아볼 때 쓴다. */
  async function lastRevisionWithHash(path: string, hash: string): Promise<number | null> {
    if (hasNul(path)) return null
    const row = await trx.selectFrom('file_versions').select((eb) => eb.fn.max('revision_id').as('r')).where('path', '=', path).where('hash', '=', hash).executeTakeFirst()
    return row?.r ?? null
  }

  /**
   * 바뀐 것만으로 리비전 하나를 만든다. 남는 변경이 없으면 리비전을 만들지 않는다.
   * @returns 새 리비전 번호
   */
  async function commit({ changes, base, author, tokenId = null, message, source }: Commit): Promise<number | null> {
    if (!message || !message.trim()) throw new WriteError([{ path: '', message: t('store.emptyMessage') }])
    if (hasNul(message)) throw new WriteError([{ path: '', message: t('store.nulText') }])
    const normalized: Record<string, Buffer | null> = {}
    const duplicated: Problem[] = []
    for (const [p, c] of Object.entries(changes)) {
      const n = p.normalize('NFC')
      if (Object.hasOwn(normalized, n)) duplicated.push({ path: n, message: t('store.duplicatePath') })
      normalized[n] = c === null ? null : Buffer.isBuffer(c) ? c : Buffer.from(c)
    }
    if (duplicated.length) throw new WriteError(duplicated)

    await lockOrg(tx)
    const hashes = await headHashes()
    const problems = writeProblems(normalized, hashes.keys())
    if (problems.length) throw new WriteError(problems)
    if (base) {
      const stale = Object.entries(base)
        .map(([p, h]): [string, string | null] => [p.normalize('NFC'), h])
        .filter(([p, h]) => (hashes.get(p) ?? null) !== h)
        .map(([p]) => p)
      if (stale.length) throw new ConflictError(stale)
    }

    const effective = Object.entries(normalized)
      .map(([p, c]): [string, Buffer | null, string | null] => [p, c, c === null ? null : sha256(c)])
      .filter(([p, c, h]) => (c === null ? hashes.has(p) : hashes.get(p) !== h))
      .sort(byFirst)
    if (effective.length === 0) return null

    const id = await nextId(tx, 'revisions')
    await trx.insertInto('revisions').values({ org_id: orgId, id, created_at: now(), author, token_id: tokenId, message, source }).execute()
    for (let i = 0; i < effective.length; i += BATCH) {
      const part = effective.slice(i, i + BATCH)
      await trx.insertInto('file_versions').values(part.map(([path, content, hash]) => ({ org_id: orgId, path, revision_id: id, content, hash }))).execute()
      const kept = part.flatMap(([path, , hash]) => (hash === null ? [] : [{ org_id: orgId, path, revision_id: id, hash }]))
      if (kept.length) {
        await trx.insertInto('head').values(kept)
          .onConflict((oc) => oc.columns(['org_id', 'path']).doUpdateSet((eb) => ({ revision_id: eb.ref('excluded.revision_id'), hash: eb.ref('excluded.hash') }))).execute()
      }
      const gone = part.filter(([, c]) => c === null).map(([p]) => p)
      if (gone.length) await trx.deleteFrom('head').where('path', 'in', gone).execute()
    }
    return id
  }

  const COLUMNS = ['id', 'created_at', 'author', 'token_id', 'message', 'source'] as const
  type Row = { id: number; created_at: Date; author: string; token_id: number | null; message: string; source: string }
  const toRevision = (r: Row): Revision => ({ id: r.id, createdAt: iso(r.created_at), author: r.author, tokenId: r.token_id, message: r.message, source: r.source })

  /** 리비전 하나의 정보. 없으면 null. */
  async function revision(id: number): Promise<Revision | null> {
    if (!isId(id)) return null
    const row = await trx.selectFrom('revisions').select(COLUMNS).where('id', '=', id).executeTakeFirst()
    return row ? toRevision(row) : null
  }

  /** 리비전 목록, 최신순. before 보다 작은 번호만, 앞에서 offset 개 건너뜀. */
  async function revisions({ before = Number.MAX_SAFE_INTEGER, limit = 50, offset = 0 }: Page = {}): Promise<(Revision & { files: number })[]> {
    const rows = await trx.selectFrom('revisions as r').select(['r.id', 'r.created_at', 'r.author', 'r.token_id', 'r.message', 'r.source'])
      .select((eb) => eb.selectFrom('file_versions as f').select((e) => e.fn.countAll<string>().as('n')).whereRef('f.revision_id', '=', 'r.id').as('files'))
      .where('r.id', '<', below(before)).orderBy('r.id', 'desc').limit(limit).offset(offset).execute()
    return rows.map((r) => ({ ...toRevision(r), files: Number(r.files) }))
  }

  /** 리비전 id 가 바꾼 파일. 경로순. */
  async function changes(id: number): Promise<{ path: string; kind: 'add' | 'modify' | 'delete'; before: string | null; after: string | null }[]> {
    if (!isId(id)) return []
    const { rows } = await sql<{ path: string; before: string | null; after: string | null }>`SELECT f.path, f.hash AS after,
        (SELECT p.hash FROM file_versions p WHERE p.path = f.path AND p.revision_id < f.revision_id ORDER BY p.revision_id DESC LIMIT 1) AS before
      FROM file_versions f WHERE f.revision_id = ${id} ORDER BY f.path`.execute(trx)
    return rows.map(({ path, before, after }) => ({ path, kind: after === null ? 'delete' : before === null ? 'add' : 'modify', before, after }))
  }

  /** 파일 하나를 바꾼 리비전, 최신순. hash 가 null 이면 그 리비전에서 지운 것이다. */
  async function fileHistory(path: string, { before = Number.MAX_SAFE_INTEGER, limit = 50, offset = 0 }: Page = {}): Promise<(Revision & { hash: string | null })[]> {
    if (hasNul(path)) return []
    const rows = await trx.selectFrom('file_versions as f').innerJoin('revisions as r', (j) => j.onRef('r.org_id', '=', 'f.org_id').onRef('r.id', '=', 'f.revision_id'))
      .select(['r.id', 'r.created_at', 'r.author', 'r.token_id', 'r.message', 'r.source', 'f.hash'])
      .where('f.path', '=', path).where('r.id', '<', below(before)).orderBy('r.id', 'desc').limit(limit).offset(offset).execute()
    return rows.map((r) => ({ ...toRevision(r), hash: r.hash }))
  }

  /** 파일 하나를 리비전 rev 시점의 내용으로 되돌린다. 그 시점에 없던 파일이면 지운다. */
  async function revertFile(path: string, rev: number, { author, tokenId = null, message }: Meta): Promise<number | null> {
    return commit({ changes: { [path]: await fileAt(path, rev) }, author, tokenId, source: 'revert', message: message || t('store.revertFile', { path, rev }) })
  }

  /** 리비전 rev 를 되돌릴 때 쓸 내용과, rev 뒤에 또 바뀌어 함께 덮어써질 파일. 없는 리비전이면 null. */
  async function revertPlan(rev: number): Promise<{ changes: Record<string, Buffer | null>; laterTouched: string[] } | null> {
    if (!(await revision(rev))) return null
    const { rows } = await sql<{ path: string; content: Buffer | null; later: boolean }>`SELECT f.path,
        (SELECT p.content FROM file_versions p WHERE p.path = f.path AND p.revision_id < f.revision_id ORDER BY p.revision_id DESC LIMIT 1) AS content,
        EXISTS (SELECT FROM file_versions n WHERE n.path = f.path AND n.revision_id > f.revision_id) AS later
      FROM file_versions f WHERE f.revision_id = ${rev} ORDER BY f.path`.execute(trx)
    return { changes: Object.fromEntries(rows.map((r) => [r.path, r.content])), laterTouched: rows.filter((r) => r.later).map((r) => r.path) }
  }

  /** 리비전 rev 가 바꾼 파일을 모두 바로 앞 시점으로 되돌린다. */
  async function revertRevision(rev: number, { author, tokenId = null, message }: Meta): Promise<number | null> {
    const plan = await revertPlan(rev)
    if (!plan) return null
    return commit({ changes: plan.changes, author, tokenId, source: 'revert', message: message || t('store.revertRevision', { rev }) })
  }

  return { headRevision, headHashes, fileAt, filesAt, contentsByHash, lastRevisionWithHash, commit, revision, revisions, changes, fileHistory, revertFile, revertPlan, revertRevision }
}

export type Store = ReturnType<typeof createStore>
