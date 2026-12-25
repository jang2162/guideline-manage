import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDb, SCHEMA_VERSION } from './schema.js'
import { Digester, sha256, TABLES } from './tables.ts'
import type { Kind, Row, TableDigest, TableSpec } from './tables.ts'

/** 사람이 고칠 수 있는 오류. 무엇이 안 됐고 무엇을 할지 담는다. */
export class SqliteFileError extends Error {}

/** `-wal` 에는 강제로 꺼진 서버의 마지막 저장이 남아 있다. `-shm` 은 열 때 다시 만들어진다. */
const SUFFIXES = ['', '-wal', '-journal']
/** 한 테이블에서 보여 줄 문제의 수. */
const MAX_SHOWN = 5

/** 0.34 까지의 서버가 쓰던 DB. */
export const legacyFile = (dataDir: string): string => join(dataDir, 'guideline.db')

/** 파일들의 바이트 해시. 읽는 동안 누가 고쳤는지, 옮긴 뒤에 바뀌었는지 보는 데 쓴다. */
export async function hashFiles(file: string): Promise<string> {
  const total = createHash('sha256')
  for (const suffix of SUFFIXES) {
    if (!existsSync(file + suffix)) continue
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(file + suffix)) hash.update(chunk as Buffer)
    total.update(`${suffix} ${hash.digest('hex')}\n`)
  }
  return total.digest('hex')
}

const quote = (name: string): string => `"${name}"`

function columnsOf(db: DatabaseSync): Map<string, string[]> {
  const tables = db.prepare(`SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'`).all() as { name: string }[]
  return new Map(tables.map(({ name }) => [name, (db.prepare(`PRAGMA table_info(${quote(name)})`).all() as { name: string }[]).map((c) => c.name).sort()]))
}

/** 이 서버가 만드는 스키마와 다른 점. 모르는 열이나 테이블을 두고 가면 그 내용이 말없이 사라진다. */
function schemaProblems(db: DatabaseSync): string[] {
  const reference = openDb(':memory:')
  const expected = columnsOf(reference)
  reference.close()
  const actual = columnsOf(db)
  const problems: string[] = []
  for (const [table, columns] of expected) {
    const found = actual.get(table)
    if (!found) problems.push(`the table ${table} is missing`)
    else if (found.join() !== columns.join()) problems.push(`the columns of ${table} differ: ${found.join(', ')}`)
  }
  for (const table of actual.keys()) if (!expected.has(table)) problems.push(`the table ${table} is unknown`)
  return problems
}

const MAX_INT = 0x7fffffff

/** PostgreSQL 이 같은 값으로 담을 수 없으면 이유를 돌려준다. bytes 는 SQLite 가 가진 바이트 수다. */
function valueProblem(value: unknown, kind: Kind, bytes: number): string | null {
  if (kind === 'integer') return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_INT ? null : 'is not a number this server can keep'
  if (kind === 'blob') return value instanceof Uint8Array ? null : 'is not binary'
  if (typeof value !== 'string') return 'is not text'
  // 읽을 때 깨진 글자가 바뀌었거나 NUL 에서 잘렸으면 길이가 다르다.
  if (Buffer.byteLength(value) !== bytes) return 'is not valid text'
  if (value.includes('\0')) return 'has a NUL character'
  if (kind === 'time') {
    const time = new Date(value)
    if (Number.isNaN(time.getTime()) || time.toISOString() !== value) return 'is not a time in the expected format'
  }
  return null
}

const orderBy = (spec: TableSpec): string => spec.order.map(quote).join(', ')

export type SourceCheck = { problems: string[]; digests: TableDigest[]; revision: number }

/** guideline.db 모양의 파일 하나. 원본이 아니라 임시 폴더에 복사한 사본을 연다. */
export class SqliteFile {
  readonly #db: DatabaseSync
  readonly #dir: string
  /** 복사한 원본 파일들의 해시. */
  readonly files: string
  /** 파일에 적혀 있던 스키마의 버전. 사본은 지금 버전으로 올려 두었다. */
  readonly version: number

  private constructor(db: DatabaseSync, dir: string, files: string, version: number) {
    this.#db = db
    this.#dir = dir
    this.files = files
    this.version = version
  }

  /** 원본은 읽기만 한다. 복사하는 동안 원본이 바뀌었거나 이 서버의 파일이 아니면 던진다. */
  static async open(file: string): Promise<SqliteFile> {
    if (!existsSync(file)) throw new SqliteFileError(`${file} does not exist`)
    const dir = mkdtempSync(join(tmpdir(), 'guideline-sqlite-'))
    const copy = join(dir, 'copy.db')
    let raw: DatabaseSync | null = null
    try {
      const files = await hashFiles(file)
      for (const suffix of SUFFIXES) if (existsSync(file + suffix)) copyFileSync(file + suffix, copy + suffix)
      if ((await hashFiles(copy)) !== files || (await hashFiles(file)) !== files) {
        throw new SqliteFileError(`${file} changed while it was read. Stop the old server and try again`)
      }
      raw = new DatabaseSync(copy)
      let version: number
      try {
        version = (raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
      } catch (e) {
        throw new SqliteFileError(`${file} is damaged or is not a guideline DB: ${(e as Error).message}`)
      }
      if (version > SCHEMA_VERSION) throw new SqliteFileError(`${file} has the schema v${version}, newer than this server knows (v${SCHEMA_VERSION})`)
      if (version < 1) throw new SqliteFileError(`${file} is not a guideline DB`)
      raw.close()
      raw = null
      return new SqliteFile(openDb(copy), dir, files, version)
    } catch (e) {
      raw?.close()
      rmSync(dir, { recursive: true, force: true })
      throw e
    }
  }

  close(): void {
    this.#db.close()
    rmSync(this.#dir, { recursive: true, force: true })
  }

  /** 사본을 파일 하나로 낸다. 옮기기 전 백업이다. */
  saveTo(file: string): void {
    this.#db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`)
  }

  rows(spec: TableSpec): IterableIterator<Row> {
    return this.#db
      .prepare(`SELECT ${Object.keys(spec.columns).map(quote).join(', ')} FROM ${quote(spec.name)} ORDER BY ${orderBy(spec)}`)
      .iterate() as unknown as IterableIterator<Row>
  }

  digests(): TableDigest[] {
    return TABLES.map((spec) => {
      const digester = new Digester(spec)
      for (const row of this.rows(spec)) digester.add(row)
      return digester.result()
    })
  }

  /** 옮길 수 있는지 모두 살핀다. `problems` 가 하나라도 있으면 옮기지 않는다. */
  check(): SourceCheck {
    const none = (problems: string[]): SourceCheck => ({ problems, digests: [], revision: 0 })
    const damaged = this.#integrityProblems()
    if (damaged.length > 0) return none(damaged)
    // 스키마가 다르면 아래 질의가 엉뚱한 오류를 낸다.
    const schema = schemaProblems(this.#db)
    if (schema.length > 0) return none(schema)
    const values = [...this.#referenceProblems(), ...TABLES.flatMap((spec) => this.#valueProblems(spec))]
    if (values.length > 0) return none(values)
    const content = [...this.#contentProblems(), ...this.#headProblems()]
    if (content.length > 0) return none(content)
    return { problems: [], digests: this.digests(), revision: this.#one('SELECT COALESCE(MAX(id), 0) AS n FROM revisions') }
  }

  #one(query: string): number {
    return Number((this.#db.prepare(query).get() as { n: number }).n)
  }

  #integrityProblems(): string[] {
    try {
      const rows = this.#db.prepare('PRAGMA integrity_check(5)').all() as { integrity_check: string }[]
      return rows.map((r) => r.integrity_check).filter((m) => m !== 'ok').map((m) => `the file is damaged: ${m}`)
    } catch (e) {
      return [`the file is damaged: ${(e as Error).message}`]
    }
  }

  #referenceProblems(): string[] {
    const broken = this.#db.prepare('PRAGMA foreign_key_check').all() as { table: string; parent: string }[]
    const problems = [...new Set(broken.map((b) => `${b.table} points to a missing row of ${b.parent}`))]
    // 아래 둘은 SQLite 에 외래 키가 없었다. PostgreSQL 에는 있다.
    for (const [column, parent] of [['token_id', 'tokens'], ['revision_id', 'revisions']]) {
      const n = this.#one(`SELECT COUNT(*) AS n FROM proposals WHERE ${column} IS NOT NULL AND ${column} NOT IN (SELECT id FROM ${parent})`)
      if (n > 0) problems.push(`proposals points to a missing row of ${parent}`)
    }
    if (this.#one('SELECT COUNT(*) AS n FROM tokens WHERE user_id IS NOT NULL') > 0) problems.push('tokens.user_id has a value. No released server wrote it')
    return problems
  }

  #valueProblems(spec: TableSpec): string[] {
    const columns = Object.entries(spec.columns)
    const fields = columns.flatMap(([c], i) => [`${quote(c)} AS v${i}`, `length(CAST(${quote(c)} AS BLOB)) AS b${i}`])
    const problems: string[] = []
    let row = 0
    try {
      for (const r of this.#db.prepare(`SELECT ${fields.join(', ')} FROM ${quote(spec.name)} ORDER BY ${orderBy(spec)}`).iterate() as unknown as Iterable<Row>) {
        row++
        for (const [i, [column, kind]] of columns.entries()) {
          const value = r[`v${i}`]
          const problem = value === null ? (spec.nullable.includes(column) ? null : 'is empty') : valueProblem(value, kind, r[`b${i}`] as number)
          if (problem) problems.push(`${spec.name}.${column}, row ${row}: ${problem}`)
        }
      }
    } catch (e) {
      problems.push(`${spec.name}, row ${row + 1}: ${(e as Error).message}`)
    }
    const more = problems.length - MAX_SHOWN
    return more > 0 ? [...problems.slice(0, MAX_SHOWN), `${spec.name}: ${more} more problems`] : problems
  }

  /** 적힌 해시가 내용의 것인가. 프로젝트의 guideline-lock.json 이 이 해시에 기댄다. */
  #contentProblems(): string[] {
    const problems: string[] = []
    for (const { path, revision_id: rev, content, hash } of this.#db.prepare('SELECT path, revision_id, content, hash FROM file_versions ORDER BY revision_id, path').iterate() as unknown as Iterable<Row>) {
      const real = content === null ? null : sha256(content as Uint8Array)
      if (real !== hash) problems.push(`${path} in r${rev}: the content does not match its recorded hash`)
    }
    return problems.slice(0, MAX_SHOWN)
  }

  /** `head` 가 리비전에서 다시 만든 것과 같은가. */
  #headProblems(): string[] {
    const n = this.#one(`WITH last AS (
        SELECT path, revision_id, hash FROM file_versions f
        WHERE revision_id = (SELECT MAX(revision_id) FROM file_versions WHERE path = f.path) AND hash IS NOT NULL)
      SELECT (SELECT COUNT(*) FROM (SELECT * FROM last EXCEPT SELECT path, revision_id, hash FROM head))
        + (SELECT COUNT(*) FROM (SELECT path, revision_id, hash FROM head EXCEPT SELECT * FROM last)) AS n`)
    return n > 0 ? [`the list of current files does not match the revisions (${n} files)`] : []
  }
}
