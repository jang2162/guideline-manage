import { getDbMode, MigrationError, MigrationPendingError } from '@sillplate/db'
import { createLogger } from '@sillplate/telemetry'
import { check, ConfigError, loadDatabaseConfig } from './config.ts'
import { start } from './main.js'
import { openPgForMigration } from './pg/client.ts'
import type { Pg } from './pg/client.ts'
import { grantAppLogin, migrateSchema, schemaStatus } from './pg/migrate.ts'

type Io = { out(line: string): void; err(line: string): void }

const USAGE = `Usage: guideline-server [command]
  serve                    start the server (default)
  migrate                  upgrade the database
  migrate status           show what is left to upgrade
  grant-app-login <login>  give the server's database login what it needs. Run it with the login that ran migrate.
                           With PGPASSWORD set, it also creates the login and gives it that password
  config check             check the settings and print the final values (secrets hidden)
  help                     print this help`

async function withPg<T>(env: NodeJS.ProcessEnv, work: (pg: Pg) => Promise<T>): Promise<T> {
  const pg = openPgForMigration(loadDatabaseConfig(env))
  try {
    return await work(pg)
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

async function migrateStatus(pg: Pg, io: Io): Promise<number> {
  const { applied, pending, ahead, servicePending } = await schemaStatus(pg)
  io.out(`mode: ${(await getDbMode(pg.pool)) ?? 'not set yet'}`)
  io.out(`core migrations: ${applied.length} applied, ${pending.length} left`)
  io.out(`server migrations: ${servicePending ?? 0} left`)
  if (ahead.length > 0) io.out(`unknown to this version: ${ahead.map((m) => m.name).join(', ')}`)
  return 0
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
    switch (args.join(' ')) {
      case '':
      case 'serve':
        return await serve(env)
      case 'migrate':
        await withPg(env, (pg) => migrateSchema(pg, io.out))
        return 0
      case 'migrate status':
        return await withPg(env, (pg) => migrateStatus(pg, io))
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
    const known = [ConfigError, MigrationError, MigrationPendingError].some((type) => e instanceof type)
    io.err(known ? (e as Error).message : `error: ${e instanceof Error ? e.message : String(e)}`)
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
