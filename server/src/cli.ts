import { existsSync } from 'node:fs'
import { text } from 'node:stream/consumers'
import { adoptInstance, authUsageIn, parseAuthCommand, runAuthCommand } from '@sillplate/auth'
import type { AuthCommand } from '@sillplate/auth'
import { DEFAULT_ORG_ID } from '@sillplate/config'
import { getDbMode, MigrationError, MigrationPendingError } from '@sillplate/db'
import { createLogger } from '@sillplate/telemetry'
import { createI18n } from '../../cli/src/i18n.js'
import { adoptImported, readInstance } from './accounts/instance.ts'
import { createLogin } from './accounts/login.ts'
import { refuse } from './accounts/previous-admin-token.ts'
import { closeUnlessSet } from './accounts/public-read.ts'
import { hasServerSchema } from './accounts/tables.ts'
import { check, ConfigError, loadConfig, loadDatabaseConfig } from './config.ts'
import { errorLine } from './error-line.ts'
import { start } from './main.js'
import { openPg, openPgForMigration } from './pg/client.ts'
import type { Pg } from './pg/client.ts'
import { assertSchema, grantAppLogin, migrateSchema, schemaStatus } from './pg/migrate.ts'
import { tenantOf } from './pg/tenant.ts'
import { exportFile } from './sqlite-file/export.ts'
import { describeState, importIfNeeded, restoreFile, stateForMigration } from './sqlite-file/import.ts'
import { preflight } from './preflight.ts'
import { legacyFile, SqliteFile, SqliteFileError } from './sqlite-file/source.ts'
import { formatDigest } from './sqlite-file/tables.ts'

type Io = { out(line: string): void; err(line: string): void }

const USAGE = `Usage: guideline-server [command]
  serve                    start the server (default)
  migrate                  upgrade the database. Moves the guideline.db of 0.34 or older on the first run
  migrate status           show what is left to upgrade
  grant-app-login <login>  give the server's database login what it needs. Run it with the login that ran migrate.
                           With PGPASSWORD set, it also creates the login and gives it that password
  backup --out <file>      write the data to a file. A 0.34 server can open it as guideline.db
  restore <file>           replace the data with such a file. Stop the server first. Run it with the login that ran migrate
${authUsageIn('en').join('\n')}
  sqlite check [file]      check whether a guideline.db can be moved, without saving anything
  preflight                check before a deploy that the server will start. scripts/preflight.sh runs it
  config check             check the settings and print the final values (secrets hidden)
  help                     print this help`

async function withPg<T>(env: NodeJS.ProcessEnv, work: (pg: Pg, dataDir: string) => Promise<T>): Promise<T> {
  const config = loadDatabaseConfig(env)
  const pg = openPgForMigration(config)
  try {
    return await work(pg, config.dataDir)
  } finally {
    await pg.close()
  }
}

function configCheck(env: NodeJS.ProcessEnv, io: Io): number {
  const { config, problems, warnings, shown } = check(env)
  for (const w of warnings) io.err(w)
  for (const p of problems) io.err(p)
  for (const [k, v] of Object.entries(shown)) io.out(`${k}=${v ?? ''}`)
  return config ? 0 : 1
}

async function backup(pg: Pg, file: string, io: Io): Promise<void> {
  const mode = await getDbMode(pg.pool)
  if (!mode) throw new SqliteFileError('the database has no schema yet. Run guideline-server migrate')
  for (const d of await tenantOf(pg, mode, DEFAULT_ORG_ID).run((tx) => exportFile(tx, file))) if (d.table !== 'forms') io.out(formatDigest(d))
  io.out(`wrote ${file}`)
}

/** PostgreSQL 에 붙지 않는다. 옛 서버를 멈추지 않고도 미리 볼 수 있다. */
async function sqliteCheck(file: string, io: Io): Promise<number> {
  if (!existsSync(file)) {
    io.out(`${file} does not exist. There is nothing to move`)
    return 0
  }
  const source = await SqliteFile.open(file)
  try {
    const { problems, digests, revision } = source.check()
    if (problems.length > 0) {
      for (const p of problems) io.err(`- ${p}`)
      io.err(`${file} cannot be moved`)
      return 1
    }
    for (const d of digests) io.out(formatDigest(d))
    io.out(`${file} can be moved. Its schema is v${source.version} and its latest revision is r${revision}`)
    return 0
  } finally {
    source.close()
  }
}

async function migrateStatus(pg: Pg, dataDir: string, io: Io): Promise<number> {
  const { applied, pending, ahead, servicePending } = await schemaStatus(pg)
  io.out(`mode: ${(await getDbMode(pg.pool)) ?? 'not set yet'}`)
  io.out(`core migrations: ${applied.length} applied, ${pending.length} left`)
  io.out(`server migrations: ${servicePending ?? 0} left`)
  if (ahead.length > 0) io.out(`unknown to this version: ${ahead.map((m) => m.name).join(', ')}`)
  if (await hasServerSchema(pg)) io.out(`data: ${describeState(await stateForMigration(pg, dataDir), dataDir) ?? 'ready'}`)
  return 0
}

/** 첫 설정과 계정의 명령. 서버가 떠 있어도, 처음 뜨기 전이어도 된다. */
async function accounts(command: AuthCommand, env: NodeJS.ProcessEnv, io: Io): Promise<number> {
  const config = loadConfig(env)
  const pg = openPg(config.database)
  try {
    await assertSchema(pg)
    const { adopted } = await readInstance(pg.pool)
    const { lang } = createI18n({ env, dataDir: config.dataDir })
    return await runAuthCommand(createLogin({ config, pg, adopted, lang, onWarning: io.err }), command, io)
  } finally {
    await pg.close()
  }
}

/** 빈 DB 에 복원하는 것이면 잃은 서버의 상태를 알 수 없는 것(공개 읽기, 폐기했을 수 있는 관리자 토큰)을 닫아 둔다. */
async function restore(pg: Pg, dataDir: string, file: string, io: Io): Promise<void> {
  await migrateSchema(pg, io.out)
  const mode = await getDbMode(pg.pool)
  const { adopted, completed } = await readInstance(pg.pool)
  const fresh = !adopted && !completed
  if (fresh) {
    await closeUnlessSet(tenantOf(pg, mode!, DEFAULT_ORG_ID))
    await refuse(pg.db)
  }
  await restoreFile(pg, dataDir, file, io.out)
  if (!fresh) return
  await adoptInstance(pg.pool)
  io.out('this database had no accounts, and a backup does not contain them. Start the server and create an account with the link in its log')
  io.out('reading without a login is off. To allow it, set GUIDELINE_PUBLIC_READ=1')
}

/** 종료 코드: 성공 0, 설정이나 DB 나 시작 오류 1, 사용법 오류 2. serve 는 종료 신호를 받을 때까지 돌아오지 않는다. */
export async function runCli(args: string[], env: NodeJS.ProcessEnv, io: Io): Promise<number> {
  const [first, second] = args
  try {
    if (first === 'grant-app-login' && second && args.length === 2) {
      await withPg(env, (pg) => grantAppLogin(pg, second, env.PGPASSWORD))
      io.out(`the database login ${second} is ready`)
      return 0
    }
    if (first === 'backup' && second === '--out' && args[2] && args.length === 3) {
      await withPg(env, (pg) => backup(pg, args[2]!, io))
      return 0
    }
    if (first === 'restore' && second && args.length === 2) {
      // 잃은 볼륨을 새로 만든 뒤일 수 있다.
      await withPg(env, (pg, dataDir) => restore(pg, dataDir, second, io))
      return 0
    }
    const account = parseAuthCommand(args)
    if (account) return await accounts(account, env, io)
    if (first === 'sqlite' && second === 'check' && args.length === 3) return await sqliteCheck(args[2]!, io)
    switch (args.join(' ')) {
      case '':
      case 'serve':
        return await serve(env)
      case 'migrate':
        await withPg(env, async (pg, dataDir) => {
          await migrateSchema(pg, io.out)
          await importIfNeeded(pg, dataDir, io.out)
          await adoptImported(pg)
        })
        return 0
      case 'migrate status':
        return await withPg(env, (pg, dataDir) => migrateStatus(pg, dataDir, io))
      case 'sqlite check':
        return await sqliteCheck(legacyFile(env.GUIDELINE_DATA_DIR || '/data'), io)
      case 'preflight':
        return await preflight(await text(process.stdin), env, io)
      case 'config check':
        return configCheck(env, io)
      case 'help':
      case '--help':
        io.out(USAGE)
        return 0
      default:
        io.err(USAGE)
        return 2
    }
  } catch (e) {
    // 고치는 방법을 담고 비밀값은 담지 않는 오류들이다.
    const known = [ConfigError, MigrationError, MigrationPendingError, SqliteFileError].some((type) => e instanceof type)
    io.err(known ? (e as Error).message : `error: ${errorLine(e)}`)
    return 1
  }
}

async function serve(env: NodeJS.ProcessEnv): Promise<number> {
  // 설정이 틀리면 start 가 사람이 읽는 줄로 이유를 낸다.
  const { config } = check(env)
  const logger = config && createLogger({ ...config.log, name: 'guideline-server' })
  const running = await start({
    env,
    ...(logger ? { log: (m: string) => logger.info(m), error: (m: string) => logger.error(m), onError: (err: unknown) => logger.error({ err }, 'request failed') } : {}),
  })
  if (running.code !== 0) return running.code
  await new Promise((resolve) => {
    // 거듭 와도 정리를 끝까지 한다.
    process.on('SIGTERM', resolve)
    process.on('SIGINT', resolve)
  })
  await running.close?.()
  return 0
}
