import { createLogger } from '@sillplate/telemetry'
import { check } from './config.ts'
import { start } from './main.js'

type Io = { out(line: string): void; err(line: string): void }

const USAGE = `Usage: guideline-server [command]
  serve         start the server (default)
  config check  check the settings and print the final values (secrets hidden)
  help          print this help`

/** 종료 코드: 성공 0, 설정이나 시작 오류 1, 사용법 오류 2. serve 는 종료 신호를 받을 때까지 돌아오지 않는다. */
export async function runCli(args: string[], env: NodeJS.ProcessEnv, io: Io): Promise<number> {
  switch (args.join(' ')) {
    case '':
    case 'serve':
      return serve(env)
    case 'config check': {
      const { config, problems, warnings, shown } = check(env)
      for (const w of warnings) io.err(w)
      for (const p of problems) io.err(p)
      for (const [k, v] of Object.entries(shown)) io.out(`${k}=${v ?? ''}`)
      return config ? 0 : 1
    }
    case 'help':
    case '--help':
      io.out(USAGE)
      return 0
    default:
      io.err(USAGE)
      return 2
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
