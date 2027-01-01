import fs from 'node:fs'
import { hasAccountTables, hasServerSchema } from './accounts/tables.ts'
import { check, loadDatabaseConfig } from './config.ts'
import { errorLine } from './error-line.ts'
import { openPgForMigration } from './pg/client.ts'
import type { Pg } from './pg/client.ts'
import { describeState, stateForMigration, stateWithoutSchema } from './sqlite-file/import.ts'
import type { DataState } from './sqlite-file/import.ts'
import { legacyFile, SqliteFile, SqliteFileError } from './sqlite-file/source.ts'

/**
 * 배포하기 전에, 도는 서버를 두고 새 버전이 뜰 수 있는지 본다. 아무것도 저장하지 않는다.
 *
 * `docker compose up` 은 새 컨테이너를 만들면서 옛 서버를 먼저 내린다. 그 안에서 도는 검사는 언제나 늦다. 그래서 `docker compose run` 으로 따로 돌린다.
 * 서버의 설정은 override 파일까지 합친 것이라야 하므로 `docker compose config --format json` 의 출력으로 받는다.
 */
type Volume = { source?: string; target?: string }
type Service = { environment?: Record<string, string | null>; volumes?: Volume[]; networks?: Record<string, unknown> }
type Compose = { services?: Record<string, Service> }
type Io = { out(line: string): void; err(line: string): void }

const SOCKET_DIR = '/var/run/postgresql'
const sourceOf = (service: Service | undefined, target: string): string | undefined => service?.volumes?.find((v) => v.target?.replace(/\/+$/, '') === target)?.source

/** 파일로 받는 값 대신 검사에 넣는 것. 모양까지 보는 값은 그 모양을 지켜야 한다. */
const stand = (name: string): string => (name === 'SECRET_ENCRYPTION_KEYS' ? `file:${Buffer.alloc(32).toString('base64')}` : 'x'.repeat(32))

/** `docker compose config` 는 값의 `$` 를 `$$` 로 적는다. 파일로 받는 값은 여기서 읽을 수 없어 있는 것으로만 본다. */
function serverEnv(service: Service): { env: Record<string, string>; unread: string[] } {
  const env: Record<string, string> = {}
  const unread: string[] = []
  for (const [k, v] of Object.entries(service.environment ?? {})) if (v !== null) env[k] = v.replaceAll('$$', '$')
  for (const k of Object.keys(env).filter((n) => n.endsWith('_FILE') && env[n])) {
    unread.push(k)
    const name = k.slice(0, -'_FILE'.length)
    env[name] ??= stand(name)
    delete env[k]
  }
  return { env, unread }
}

/** 합친 compose 설정에서 서버가 뜨지 못하게 할 것. */
export function composeProblems(compose: Compose): { problems: string[]; notes: string[]; adminToken: boolean } {
  const { server, postgres, migrate } = compose.services ?? {}
  if (!server) return { problems: ['the merged Compose configuration has no service named server'], notes: [], adminToken: false }
  const { env, unread } = serverEnv(server)
  const { problems, warnings } = check(env)
  const dataDir = env.GUIDELINE_DATA_DIR || '/data'
  const data = sourceOf(server, dataDir)
  if (!data) problems.push(`the server service has no volume at ${dataDir}. If your override file replaces volumes, list ${dataDir} there`)
  else if (migrate && data !== sourceOf(migrate, '/data')) problems.push(`server and migrate use different data folders (${data}, ${sourceOf(migrate, '/data')}). Set DATA_HOST_DIR instead of changing the volume of one service`)
  if (env.DATABASE_URL?.includes(`host=${SOCKET_DIR}`)) {
    const socket = sourceOf(server, SOCKET_DIR)
    if (!socket || (postgres && socket !== sourceOf(postgres, SOCKET_DIR))) problems.push(`the server service does not share ${SOCKET_DIR} with postgres. If your override file replaces volumes, list it there`)
  }
  return { problems, adminToken: !!env.GUIDELINE_ADMIN_TOKEN, notes: [...warnings, ...unread.map((k) => `${k} was not checked: the file is only in the server container`)] }
}

const PASSWORD_REJECTED = '28P01'

/** 계정이 생기기 전의 서버인가: 0.35 의 DB 이거나, 아직 옮기지 않은 0.34 까지의 파일이 있다. */
const hasOldServer = async (pg: Pg, dataDir: string): Promise<boolean> =>
  (await hasServerSchema(pg)) ? !(await hasAccountTables(pg)) : fs.existsSync(legacyFile(dataDir))

async function dataProblems(pg: Pg, dataDir: string, io: Io): Promise<string[]> {
  try {
    fs.accessSync(dataDir, fs.constants.W_OK)
  } catch {
    return [`cannot write to ${dataDir}. Make DATA_HOST_DIR writable by uid 1000 (chown 1000:1000)`]
  }
  let state: DataState
  try {
    await pg.pool.query('SELECT 1')
    state = (await hasServerSchema(pg)) ? await stateForMigration(pg, dataDir) : stateWithoutSchema(dataDir)
  } catch (e) {
    if ((e as { code?: string }).code === PASSWORD_REJECTED) {
      return ['the database rejected POSTGRES_PASSWORD. It keeps the password it was created with: put that one back, or change it in the database first']
    }
    return [`cannot use the database: ${errorLine(e)}`]
  }
  if (state === 'ready') {
    io.out('database: ready')
    return []
  }
  if (state !== 'pending') return [describeState(state, dataDir)!]
  const file = legacyFile(dataDir)
  try {
    const source = await SqliteFile.open(file)
    try {
      const { problems, revision } = source.check()
      if (problems.length === 0) io.out(`database: ${file} will be moved to PostgreSQL (up to r${revision}). It is kept as it is`)
      return problems.map((p) => `${file} cannot be moved: ${p}`)
    } finally {
      source.close()
    }
  } catch (e) {
    if (e instanceof SqliteFileError) return [e.message]
    throw e
  }
}

/** @param input `docker compose config --format json` 의 출력 */
export async function preflight(input: string, env: NodeJS.ProcessEnv, io: Io): Promise<number> {
  let compose: Compose
  try {
    compose = JSON.parse(input)
  } catch {
    io.err('preflight reads the output of `docker compose config --format json` from standard input. Run scripts/preflight.sh')
    return 2
  }
  const { problems, notes, adminToken } = composeProblems(compose)
  const config = loadDatabaseConfig(env)
  const pg = openPgForMigration(config)
  try {
    problems.push(...(await dataProblems(pg, config.dataDir, io)))
    // 옮기는 것은 새 버전이 처음 뜰 때 한 번뿐이다. 여기서 놓치면 쓰던 CLI 와 에이전트가 모두 끊긴 뒤에 안다.
    if (problems.length === 0 && !adminToken && (await hasOldServer(pg, config.dataDir))) notes.push('GUIDELINE_ADMIN_TOKEN is empty. CLIs and agents that use the admin token of 0.35 or older will be refused. Keep the old value for the upgrade to give them 90 more days')
  } finally {
    await pg.close()
  }
  for (const n of notes) io.err(`note: ${n}`)
  for (const p of problems) io.err(`- ${p}`)
  io.out(problems.length === 0 ? 'ready to deploy' : `not ready to deploy: ${problems.length} problem${problems.length === 1 ? '' : 's'}. The running server was not touched`)
  return problems.length === 0 ? 0 : 1
}
