import { sql } from 'kysely'
import type { Transaction } from 'kysely'
import { SqliteFileError } from './source.ts'
import type { SqliteFile } from './source.ts'
import { Digester, TABLES } from './tables.ts'
import type { Row, TableDigest, TableSpec } from './tables.ts'

/** 한 번에 넣거나 읽는 줄 수. 파일 하나가 1MB 까지라 크게 잡지 않는다. */
const BATCH = 100
/** 한 번에 넣는 내용의 크기. */
const BATCH_BYTES = 8 * 1024 * 1024

type Trx = Transaction<any>

/** 조직 하나의 테이블을 차례로 읽는다. */
export async function* orgRows(trx: Trx, orgId: string, spec: TableSpec): AsyncGenerator<Row> {
  const columns = sql.join(Object.keys(spec.columns).map((c) => sql.ref(c)))
  const order = sql.join(spec.order.map((c) => sql.ref(c)))
  // 커서의 문장은 매개변수를 받지 않는다. orgId 는 서버가 정한 UUID 다.
  await sql`DECLARE org_rows NO SCROLL CURSOR FOR SELECT ${columns} FROM ${sql.table(spec.name)} WHERE org_id = ${sql.lit(orgId)} ORDER BY ${order}`.execute(trx)
  for (;;) {
    const { rows } = await sql<Row>`FETCH ${sql.lit(BATCH)} FROM org_rows`.execute(trx)
    yield* rows
    if (rows.length < BATCH) break
  }
  await sql`CLOSE org_rows`.execute(trx)
}

export async function orgDigests(trx: Trx, orgId: string): Promise<TableDigest[]> {
  const digests: TableDigest[] = []
  for (const spec of TABLES) {
    const digester = new Digester(spec)
    for await (const row of orgRows(trx, orgId, spec)) digester.add(row)
    digests.push(digester.result())
  }
  return digests
}

/** 폼 말고 하나라도 있는가. */
export async function hasOrgData(trx: Trx, orgId: string): Promise<boolean> {
  const { rows } = await sql<{ any: boolean }>`SELECT EXISTS (SELECT FROM revisions WHERE org_id = ${orgId})
    OR EXISTS (SELECT FROM tokens WHERE org_id = ${orgId}) OR EXISTS (SELECT FROM proposals WHERE org_id = ${orgId}) AS any`.execute(trx)
  return rows[0]!.any
}

export async function deleteOrgData(trx: Trx, orgId: string): Promise<void> {
  for (const spec of TABLES.toReversed()) await trx.deleteFrom(spec.name).where('org_id', '=', orgId).execute()
}

async function insertRows(trx: Trx, orgId: string, spec: TableSpec, rows: Iterable<Row>): Promise<void> {
  let batch: Row[] = []
  let bytes = 0
  const flush = async () => {
    if (batch.length > 0) await trx.insertInto(spec.name).values(batch).execute()
    batch = []
    bytes = 0
  }
  for (const row of rows) {
    // node:sqlite 는 BLOB 을 Uint8Array 로 준다. pg 는 Buffer 만 bytea 로 보낸다.
    const values = Object.entries(row).map(([k, v]) => [k, v instanceof Uint8Array ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : v])
    batch.push({ ...Object.fromEntries(values), org_id: orgId })
    for (const v of Object.values(row)) if (v instanceof Uint8Array) bytes += v.length
    if (batch.length === BATCH || bytes > BATCH_BYTES) await flush()
  }
  await flush()
}

export type Comparison = { table: string; file: TableDigest; postgres: TableDigest; same: boolean }

export const compare = (file: TableDigest[], postgres: TableDigest[]): Comparison[] =>
  file.map((a, i) => ({ table: a.table, file: a, postgres: postgres[i]!, same: a.rows === postgres[i]!.rows && a.sha256 === postgres[i]!.sha256 }))

export const formatComparison = ({ table, file, postgres, same }: Comparison): string =>
  `${table.padEnd(18)}${String(file.rows).padStart(7)} rows  ${file.sha256.slice(0, 16)}  ${same ? 'same' : `DIFFERENT  PostgreSQL has ${postgres.rows} rows  ${postgres.sha256.slice(0, 16)}`}`

/** 시험용. 넣은 뒤 비교하기 전에 부른다. */
export type LoadHooks = { beforeCompare?: (trx: Trx) => Promise<void> }

/**
 * 파일의 데이터를 조직에 넣고, 다시 읽어 견준다. 하나라도 다르면 던지므로 트랜잭션째 되돌아간다. 조직은 비어 있어야 한다.
 * 파일에는 조직이 없고, 넣을 때 언제나 받는 조직의 것이 된다.
 */
export async function loadFile(trx: Trx, orgId: string, source: SqliteFile, digests: TableDigest[], log: (line: string) => void, hooks: LoadHooks = {}): Promise<void> {
  for (const spec of TABLES) await insertRows(trx, orgId, spec, source.rows(spec))
  await hooks.beforeCompare?.(trx)
  const result = compare(digests, await orgDigests(trx, orgId))
  for (const c of result) log(formatComparison(c))
  const different = result.filter((c) => !c.same).map((c) => c.table)
  // 내용의 해시는 PostgreSQL 이 가진 바이트로 한 번 더 센다. 드라이버를 거치지 않는다.
  const { rows } = await sql<{ n: string }>`SELECT count(*) AS n FROM file_versions
    WHERE org_id = ${orgId} AND encode(sha256(content), 'hex') IS DISTINCT FROM hash`.execute(trx)
  if (rows[0]!.n !== '0') different.push(`the content of ${rows[0]!.n} files`)
  if (different.length > 0) throw new SqliteFileError(`the data in PostgreSQL differs from the file: ${different.join(', ')}. Nothing was saved to PostgreSQL`)
}
