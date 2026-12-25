import fs from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_ORG_ID } from '@sillplate/config'
import { getDbMode, withSystem } from '@sillplate/db'
import type { DbMode } from '@sillplate/db'
import { sql } from 'kysely'
import type { Transaction } from 'kysely'
import { stamp } from '../backup.js'
import type { Pg } from '../pg/client.ts'
import { lockOrg, SERVER_LOCK } from '../pg/tenant.ts'
import type { OrgTx } from '../pg/tenant.ts'
import { exportFile } from './export.ts'
import { hashFiles, legacyFile, SqliteFile, SqliteFileError } from './source.ts'
import { overallDigest } from './tables.ts'
import { deleteOrgData, hasOrgData, loadFile } from './transfer.ts'
import type { LoadHooks } from './transfer.ts'

type Log = (line: string) => void
type Trx = Transaction<any>

export const backupsDir = (dataDir: string): string => join(dataDir, 'backups')
const markerFile = (dataDir: string): string => join(dataDir, 'postgres.json')

/**
 * 데이터 폴더와 PostgreSQL 이 서로 맞는가.
 * - `ready`: 이대로 뜬다
 * - `pending`: 0.34 까지의 guideline.db 를 아직 옮기지 않았다
 * - `changed`: 옮긴 뒤에 옛 서버가 guideline.db 를 고쳤다
 * - `lost`: 이 폴더의 데이터는 PostgreSQL 에 있어야 하는데, 붙은 DB 가 비어 있다(볼륨을 잃었거나 다른 DB 를 가리킨다)
 */
export type DataState = 'ready' | 'pending' | 'changed' | 'lost'

async function modeOf(pg: Pg): Promise<DbMode> {
  const mode = await getDbMode(pg.pool)
  if (!mode) throw new SqliteFileError('the database has no schema yet. Run guideline-server migrate')
  return mode
}

const hasBackups = (dataDir: string): boolean => fs.existsSync(backupsDir(dataDir)) && fs.readdirSync(backupsDir(dataDir)).some((n) => n.endsWith('.db'))

/** 스키마를 올리기 전의 DB, 곧 빈 DB 에 이 폴더를 붙이면 어떤 상태가 되는가. */
export function stateWithoutSchema(dataDir: string): DataState {
  const marked = fs.existsSync(markerFile(dataDir))
  if (fs.existsSync(legacyFile(dataDir)) && !marked) return 'pending'
  return marked || hasBackups(dataDir) ? 'lost' : 'ready'
}

/** isEmpty 는 조직에 데이터가 하나도 없는가. 서버와 옮기는 명령이 저마다 볼 수 있는 길로 준다. */
export async function dataState(pg: Pg, dataDir: string, isEmpty: () => Promise<boolean>): Promise<DataState> {
  const file = legacyFile(dataDir)
  const record = await pg.db.selectFrom('sqlite_import').select(['files', 'digest']).executeTakeFirst()
  const marked = fs.existsSync(markerFile(dataDir))
  if (!record) {
    if (fs.existsSync(file) && !marked) return 'pending'
    return (marked || hasBackups(dataDir)) && (await isEmpty()) ? 'lost' : 'ready'
  }
  if (!fs.existsSync(file) || (await hashFiles(file)) === record.files) return 'ready'
  // 도구로 열어 보기만 해도 바이트는 달라질 수 있다. 그때는 내용을 비교한다.
  return (await digestOf(file)) === record.digest ? 'ready' : 'changed'
}

/** 읽지 못하는 파일이면 빈 글자. */
async function digestOf(file: string): Promise<string> {
  try {
    const source = await SqliteFile.open(file)
    try {
      const { problems, digests } = source.check()
      return problems.length === 0 ? overallDigest(digests) : ''
    } finally {
      source.close()
    }
  } catch (e) {
    if (e instanceof SqliteFileError) return ''
    throw e
  }
}

/** 이대로 뜨면 옛 데이터나 빈 데이터를 지금 것으로 보이게 되는 상태의 설명. 뜰 수 있으면 null. */
export function describeState(state: DataState, dataDir: string): string | null {
  const file = legacyFile(dataDir)
  if (state === 'pending') return `${file} has not been moved to PostgreSQL yet. Run guideline-server migrate`
  if (state === 'changed') {
    return [
      `${file} changed after it was moved to PostgreSQL: an older server saved to it.`,
      `To go on with the data in that file: guideline-server restore ${file}`,
      'To go on with the data in PostgreSQL: move that file to another folder',
    ].join('\n')
  }
  if (state === 'lost') {
    return [
      `${dataDir} belongs to a server whose data is in PostgreSQL, but this database is empty. Check DATABASE_URL, the database volume and the Compose project name.`,
      `If the database is really lost: guideline-server restore <file>. The backups are in ${backupsDir(dataDir)}`,
      'To start over with an empty server: move everything out of the data folder',
    ].join('\n')
  }
  return null
}

const systemEmpty = async (pg: Pg): Promise<boolean> => withSystem(pg.db, async (trx) => !(await hasOrgData(trx, DEFAULT_ORG_ID)), await modeOf(pg))

/** 옮기는 명령이 보는 상태. 서버의 로그인에는 이 권한이 없다. */
export const stateForMigration = (pg: Pg, dataDir: string): Promise<DataState> => dataState(pg, dataDir, () => systemEmpty(pg))

async function checked(source: SqliteFile, file: string) {
  const result = source.check()
  if (result.problems.length > 0) {
    throw new SqliteFileError([`${file} was not moved. Nothing was saved to PostgreSQL. Problems:`, ...result.problems.map((p) => `- ${p}`)].join('\n'))
  }
  return result
}

async function writeRecord(trx: Trx, record: { files: string; digest: string; tables: unknown }): Promise<void> {
  await trx.deleteFrom('sqlite_import').execute()
  await trx.insertInto('sqlite_import').values({ files: record.files, digest: record.digest, tables: JSON.stringify(record.tables), imported_at: new Date() }).execute()
}

/** DB 를 잃은 뒤 빈 서버로 뜨거나 옛 파일을 다시 옮기지 않게, 데이터가 PostgreSQL 에 있다는 표시를 폴더에도 남긴다. */
function writeMarker(dataDir: string): void {
  const text = { note: 'The data of this server is in PostgreSQL. Do not delete this file.', since: new Date().toISOString() }
  fs.writeFileSync(markerFile(dataDir), `${JSON.stringify(text, null, 2)}\n`)
}

/**
 * 0.34 까지의 guideline.db 를 옮긴다. 원본은 읽기만 하고 지우지 않는다.
 *
 * 먼저 모두 살피고 백업을 뜬다. 그다음 한 트랜잭션에서 넣고, 다시 읽어 견주고, 기록한다. 하나라도 다르면 되돌려 PostgreSQL 은 빈 채로 남는다.
 */
export async function importLegacy(pg: Pg, dataDir: string, log: Log, hooks: LoadHooks = {}): Promise<void> {
  const mode = await modeOf(pg)
  const file = legacyFile(dataDir)
  log(`moving ${file} to PostgreSQL`)
  const source = await SqliteFile.open(file)
  try {
    const { digests, revision } = await checked(source, file)
    fs.mkdirSync(backupsDir(dataDir), { recursive: true })
    // 같은 원본으로 다시 돌려도 백업은 하나다.
    const backup = join(backupsDir(dataDir), `guideline-before-postgres-${source.files.slice(0, 12)}.db`)
    if (!fs.existsSync(backup)) {
      fs.rmSync(`${backup}.part`, { force: true })
      source.saveTo(`${backup}.part`)
      fs.renameSync(`${backup}.part`, backup)
    }
    log(`backup: ${backup}`)
    await withSystem(
      pg.db,
      async (trx: Trx) => {
        if (await hasOrgData(trx, DEFAULT_ORG_ID)) {
          throw new SqliteFileError(`${file} was not moved. PostgreSQL already has data. Use an empty database, or move the file to another folder to go on with the data in PostgreSQL`)
        }
        await loadFile(trx, DEFAULT_ORG_ID, source, digests, log, hooks)
        if ((await hashFiles(file)) !== source.files) throw new SqliteFileError(`${file} changed while it was moved. Nothing was saved to PostgreSQL. Stop the old server and try again`)
        await writeRecord(trx, { files: source.files, digest: overallDigest(digests), tables: digests })
      },
      mode,
    )
    writeMarker(dataDir)
    log(`moved everything up to r${revision}. ${file} is kept as it was`)
  } finally {
    source.close()
  }
}

/** `migrate` 가 스키마를 올린 뒤 부른다. 옮길 것이 없으면 아무것도 하지 않고, 이대로 뜨면 안 되는 상태면 던진다. */
export async function importIfNeeded(pg: Pg, dataDir: string, log: Log): Promise<void> {
  const state = await stateForMigration(pg, dataDir)
  if (state === 'pending') return importLegacy(pg, dataDir, log)
  const problem = describeState(state, dataDir)
  if (problem) throw new SqliteFileError(problem)
  // 커밋한 뒤 표시를 남기기 전에 꺼졌으면 여기서 남긴다.
  if (fs.existsSync(legacyFile(dataDir)) && !fs.existsSync(markerFile(dataDir))) writeMarker(dataDir)
}

/**
 * 조직의 데이터를 파일의 것으로 갈아 끼운다. 먼저 지금 것을 백업한다. 한 트랜잭션이라 실패하면 지금 것이 그대로 남는다.
 * 서버가 도는 동안에는 하지 않는다. 서버는 읽어 둔 리비전이 바뀌지 않는다고 믿는다.
 */
export async function restoreFile(pg: Pg, dataDir: string, file: string, log: Log, { orgId = DEFAULT_ORG_ID, now = new Date() } = {}): Promise<void> {
  const mode = await modeOf(pg)
  const source = await SqliteFile.open(file)
  try {
    const { digests, revision } = await checked(source, file)
    const legacy = legacyFile(dataDir)
    // guideline.db 가 있으면 그 파일도 여기서 본 것으로 적는다. 적지 않으면 뜰 때 옮기지 않은 파일로 본다.
    const seen = fs.existsSync(legacy) ? { files: await hashFiles(legacy), digest: await digestOf(legacy), tables: digests } : null
    await withSystem(
      pg.db,
      async (trx: Trx) => {
        const { rows } = await sql<{ free: boolean }>`SELECT pg_try_advisory_xact_lock(${sql.lit(SERVER_LOCK)}) AS free`.execute(trx)
        if (!rows[0]!.free) throw new SqliteFileError('the server is running. Stop it first')
        const tx = { orgId, trx } as OrgTx
        await lockOrg(tx)
        if (await hasOrgData(trx, orgId)) {
          fs.mkdirSync(backupsDir(dataDir), { recursive: true })
          const backup = join(backupsDir(dataDir), `guideline-before-restore-${stamp(now)}.db`)
          await exportFile(tx, backup)
          log(`backup of the current data: ${backup}`)
        }
        await deleteOrgData(trx, orgId)
        await loadFile(trx, orgId, source, digests, log)
        if (seen) await writeRecord(trx, seen)
      },
      mode,
    )
    writeMarker(dataDir)
    log(`restored ${file}. The latest revision is r${revision}`)
  } finally {
    source.close()
  }
}
