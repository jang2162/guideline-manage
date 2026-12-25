import { createHash } from 'node:crypto'

/** 값의 종류. 두 DB 의 값을 같은 글자로 바꿔 비교한다. */
export type Kind = 'text' | 'integer' | 'time' | 'blob'

export type TableSpec = {
  name: 'tokens' | 'revisions' | 'file_versions' | 'head' | 'proposals' | 'proposal_changes' | 'forms'
  columns: Record<string, Kind>
  nullable: string[]
  /** 줄을 세우는 열. 두 DB 가 같은 순서로 내야 해시가 맞는다. */
  order: string[]
}

/** guideline.db(스키마 5)와 PostgreSQL 이 함께 갖는 것. 넣는 순서다. 부모가 먼저다. */
export const TABLES: TableSpec[] = [
  {
    name: 'tokens',
    columns: { id: 'integer', name: 'text', hash: 'text', scope: 'text', created_at: 'time', last_used_at: 'time', revoked_at: 'time', deleted_at: 'time' },
    nullable: ['last_used_at', 'revoked_at', 'deleted_at'],
    order: ['id'],
  },
  {
    name: 'revisions',
    columns: { id: 'integer', created_at: 'time', author: 'text', token_id: 'integer', message: 'text', source: 'text' },
    nullable: ['token_id'],
    order: ['id'],
  },
  {
    name: 'file_versions',
    columns: { path: 'text', revision_id: 'integer', content: 'blob', hash: 'text' },
    nullable: ['content', 'hash'],
    order: ['revision_id', 'path'],
  },
  { name: 'head', columns: { path: 'text', revision_id: 'integer', hash: 'text' }, nullable: [], order: ['path'] },
  {
    name: 'proposals',
    columns: {
      id: 'integer', title: 'text', description: 'text', project: 'text', token_id: 'integer', author: 'text', status: 'text',
      created_at: 'time', decided_at: 'time', note: 'text', revision_id: 'integer',
    },
    nullable: ['project', 'token_id', 'decided_at', 'note', 'revision_id'],
    order: ['id'],
  },
  {
    name: 'proposal_changes',
    columns: { proposal_id: 'integer', path: 'text', content: 'blob', base_hash: 'text' },
    nullable: ['content', 'base_hash'],
    order: ['proposal_id', 'path'],
  },
  {
    name: 'forms',
    columns: {
      id: 'text', link_hash: 'text', token_id: 'integer', revision: 'integer', payload: 'text', status: 'text', selection: 'text',
      created_at: 'time', opened_at: 'time', ping_at: 'time', finished_at: 'time',
    },
    nullable: ['token_id', 'selection', 'opened_at', 'ping_at', 'finished_at'],
    order: ['id'],
  },
]

export type Row = Record<string, unknown>
export type TableDigest = { table: string; rows: number; sha256: string }

export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** 값을 비교할 글자로 바꾼다. NULL, 빈 글자, 0바이트를 가른다. */
function canonical(value: unknown, kind: Kind): string | null {
  if (value === null || value === undefined) return null
  if (kind === 'time') return (value instanceof Date ? value : new Date(String(value))).toISOString()
  if (kind === 'blob') return sha256(value as Uint8Array)
  return String(value)
}

/** 줄을 차례로 받아 줄 수와 해시를 낸다. 열의 순서는 `columns` 의 순서다. */
export class Digester {
  readonly #spec: TableSpec
  readonly #hash = createHash('sha256')
  #rows = 0

  constructor(spec: TableSpec) {
    this.#spec = spec
  }

  add(row: Row): void {
    // JSON 배열이라 값의 경계가 섞이지 않는다.
    const values = Object.entries(this.#spec.columns).map(([column, kind]) => canonical(row[column], kind))
    this.#hash.update(`${JSON.stringify(values)}\n`)
    this.#rows++
  }

  result(): TableDigest {
    return { table: this.#spec.name, rows: this.#rows, sha256: this.#hash.digest('hex') }
  }
}

/** 파일 하나에 담긴 데이터 전체의 해시. 폼은 하루면 없어지는 것이라 뺀다. */
export function overallDigest(digests: TableDigest[]): string {
  const lines = digests.filter((d) => d.table !== 'forms').map((d) => `${d.table} ${d.rows} ${d.sha256}\n`)
  return createHash('sha256').update(lines.join('')).digest('hex')
}

export const formatDigest = (d: TableDigest): string => `${d.table.padEnd(18)}${String(d.rows).padStart(7)} rows  ${d.sha256.slice(0, 16)}`
