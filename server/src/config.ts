import { authConfig } from '@sillplate/auth/config'
import type { AuthValues } from '@sillplate/auth/config'
import { checkConfig, coreBase, encryptionConfig, env as setting, publicConfig, redactValues } from '@sillplate/config'
import type { ConfigFragment, CoreBaseValues, EncryptionValues } from '@sillplate/config'
import { dbConfig } from '@sillplate/db'
import type { DbValues } from '@sillplate/db'
import { telemetryConfig } from '@sillplate/telemetry/config'
import { z } from 'zod'

export type Config = {
  /** `createAuth` 가 그대로 받는 것. */
  auth: Pick<CoreBaseValues, 'PUBLIC_URL' | 'DEPLOYMENT_MODE' | 'TRUST_PROXY'> & AuthValues
  /** 인증 앱의 비밀값을 암호화한다. */
  encryptionKeys: string
  /** 0.35 까지의 관리자 토큰. 쓰던 서버가 처음 뜰 때 한 번만 읽는다(accounts/previous-admin-token.ts). */
  previousAdminToken: string | undefined
  /** 사용자가 여는 주소. 쿠키의 Secure, Origin 검사에 쓴다. */
  publicUrl: URL
  /** 비우면 IPv4 와 IPv6 를 모두 듣는다(0.33 까지와 같다). */
  host: string | undefined
  port: number
  /** DB, 백업, 언어팩을 두는 디렉터리. */
  dataDir: string
  /** 남길 자동 백업 수. */
  backupKeep: number
  /** 지침 보기(웹, 읽기 API)를 로그인과 토큰 없이 여는가. 정하지 않았으면 null 이고, DB 의 값을 쓴다(accounts/public-read.ts). */
  publicRead: boolean | null
  log: { level: string; format: 'json' | 'pretty' }
  database: DatabaseConfig
  /** `/api/config` 로 내는 값. 스키마에서 공개로 표시한 것만 든다. */
  publicValues: Record<string, unknown>
}

/** DB 에 붙는 데 필요한 것. `migrate` 처럼 서버를 띄우지 않는 명령은 이것만 읽는다. */
export type DatabaseConfig = Omit<DbValues, 'MIGRATE_ON_START'> & { dataDir: string }

type Env = Record<string, string | undefined>

/** 설정이 틀렸다. message 는 한 줄에 하나씩, 틀린 것 모두다. */
export class ConfigError extends Error {}

/** 0.33 까지의 이름. `TRUST_PROXY` 는 없다. 그 이름은 0.36 부터 다시 쓴다. 값을 받지 않고, 적혀 있으면 새 이름을 알리고 멈춘다. 말없이 넘어가면 닫아 둔 서버가 기본값으로 열린다. 새 이름에 같은 값이 있으면 잃는 것이 없으니 멈추지 않는다: compose 의 override 파일에 남은 줄은 compose.yaml 의 검사가 보지 못해, 여기서 멈추면 옛 서버가 이미 내려간 뒤다. */
const RENAMED: Record<string, string> = {
  ADMIN_TOKEN: 'GUIDELINE_ADMIN_TOKEN',
  PUBLIC_READ: 'GUIDELINE_PUBLIC_READ',
  BACKUP_KEEP: 'GUIDELINE_BACKUP_KEEP',
  DATA_DIR: 'GUIDELINE_DATA_DIR',
}

/** 0.36 에서 없어진 이름. 값이 남아 있어도 뜨고 알리기만 한다. 0.35 로 되돌리려면 환경에 있어야 한다. */
const RETIRED: Record<string, string> = {
  GUIDELINE_TRUST_PROXY: 'GUIDELINE_TRUST_PROXY is no longer used. Set TRUST_PROXY to the address or range of your proxy. Keep this one while you may go back to 0.35',
}

const BOOLEANS: Record<string, string> = { true: '1', false: '0' }
const sameValue = (a: string | undefined, b: string | undefined) => (BOOLEANS[a ?? ''] ?? a) === (BOOLEANS[b ?? ''] ?? b)

/** 이 저장소의 이름이지만 여기서 읽지 않는 것: 언어와 씨앗은 main.js 와 i18n.js 가, 나머지는 CLI 가 읽는다. */
const OTHERS = new Set(['GUIDELINE_LANG', 'GUIDELINE_SEED', 'GUIDELINE_LOCALES_DIR', 'GUIDELINE_SERVER', 'GUIDELINE_TOKEN', 'GUIDELINE_PROJECTS_DIR'])

const flag = z.enum(['0', '1', 'false', 'true']).transform((v) => v === '1' || v === 'true')

const service = z.object({
  GUIDELINE_ADMIN_TOKEN: setting(z.string().optional(), { description: 'Admin token of 0.35 or older', secret: true }),
  GUIDELINE_DATA_DIR: setting(z.string().default('/data'), { description: 'Data directory' }),
  GUIDELINE_BACKUP_KEEP: setting(z.string().regex(/^\d+$/).transform(Number).pipe(z.number().min(1).max(100_000)).default(14), { description: 'Automatic backups to keep' }),
  GUIDELINE_PUBLIC_READ: setting(flag.optional(), { description: 'Read without login' }),
})

/** MIGRATE_ON_START 는 두지 않는다. 옮기기와 권한 주기는 서버와 다른 로그인이 한다. */
const database = dbConfig.omit({ MIGRATE_ON_START: true })
const schema: ConfigFragment = z.object({ ...coreBase.shape, ...authConfig.shape, ...encryptionConfig.shape, ...database.shape, ...telemetryConfig.shape, ...service.shape })

/** 운영 로그와 설정 오류는 서버 언어와 상관없이 영어다. core 의 문장은 한국어라 쓰지 않는다. */
const RULES: Record<string, string> = {
  AUTH_SECRET: 'must be at least 32 characters. Create one with: openssl rand -base64 32',
  SECRET_ENCRYPTION_KEYS: 'must look like k1:<base64 of 32 bytes>. Create one with: echo "k1:$(openssl rand -base64 32)"',
  TRUST_PROXY: 'must be proxy addresses or ranges separated by commas, such as 172.18.0.0/16, or a name such as uniquelocal',
  GUIDELINE_BACKUP_KEEP: 'must be an integer of 1 or more',
  GUIDELINE_PUBLIC_READ: 'must be 0 or 1',
  PUBLIC_URL: 'must be an address starting with http:// or https://',
  PORT: 'must be an integer from 1 to 65535',
  DEPLOYMENT_MODE: 'must be selfhost',
  LOG_LEVEL: 'must be one of fatal, error, warn, info, debug, trace',
  LOG_FORMAT: 'must be json or pretty',
  TELEMETRY_DISABLED: 'must be true or false',
  OTEL_EXPORTER_OTLP_ENDPOINT: 'must be an address',
  DATABASE_POOL_MAX: 'must be an integer of 1 or more',
}

function explain(key: string, env: Env): string {
  const name = key.replace(/_FILE$/, '')
  if (env[name] && env[`${name}_FILE`]) return `${name} and ${name}_FILE cannot both be set`
  if (key !== name) return `cannot read the file in ${key}`
  if (!env[name] && !env[`${name}_FILE`]) return `${name} is not set`
  return `${name} ${RULES[name] ?? 'is not valid'}`
}

export type Checked = { config: Config | null; problems: string[]; warnings: string[]; shown: Record<string, unknown> }

/** 설정을 모두 검사한다. shown 은 비밀을 가린 최종 값이다. */
export function check(env: Env): Checked {
  const result = checkConfig({
    core: [coreBase, authConfig, encryptionConfig, database, telemetryConfig], service, env,
    // 조직 기능 없이 cloud 로 띄우면 모든 고객의 데이터가 기본 조직 하나에 모인다.
    selfhostOnly: true,
  })
  // checkConfig 의 renamed 는 쓰지 않는다. `true` 와 `1` 을 다른 값으로 봐서, 지금 뜨는 서버가 멈춘다.
  const problems = Object.entries(RENAMED)
    .filter(([old, now]) => env[old] && !sameValue(env[old], env[now]))
    .map(([old, now]) => `${old} was renamed to ${now}. Rename it and start again`)
  if (!result.ok) {
    // 옛 이름만 적었으면 「새 이름이 없다」 를 거듭 말하지 않는다.
    const told = new Set(Object.entries(RENAMED).filter(([old]) => env[old]).map(([, now]) => now))
    problems.push(...new Set(result.issues.filter((i) => env[i.key] || !told.has(i.key)).map((i) => explain(i.key, env))))
  }
  const known = new Set([...Object.keys(schema.shape), 'GUIDELINE_ADMIN_TOKEN_FILE', ...OTHERS])
  const warnings = Object.keys(env)
    .filter((k) => k.startsWith('GUIDELINE_') && env[k] && !known.has(k))
    .map((k) => RETIRED[k] ?? `${k} is not a setting of this server`)
  if (problems.length > 0 || !result.ok) return { config: null, problems, warnings, shown: {} }

  const v = result.values as unknown as z.output<typeof service> & CoreBaseValues & AuthValues & EncryptionValues & DbValues
  return {
    config: {
      auth: { PUBLIC_URL: v.PUBLIC_URL, DEPLOYMENT_MODE: v.DEPLOYMENT_MODE, TRUST_PROXY: v.TRUST_PROXY, AUTH_SECRET: v.AUTH_SECRET },
      encryptionKeys: v.SECRET_ENCRYPTION_KEYS, previousAdminToken: v.GUIDELINE_ADMIN_TOKEN, publicUrl: new URL(v.PUBLIC_URL), host: env.HOST ? v.HOST : undefined, port: v.PORT, dataDir: v.GUIDELINE_DATA_DIR,
      backupKeep: v.GUIDELINE_BACKUP_KEEP, publicRead: v.GUIDELINE_PUBLIC_READ ?? null,
      database: { DATABASE_URL: v.DATABASE_URL, DATABASE_POOL_MAX: v.DATABASE_POOL_MAX, dataDir: v.GUIDELINE_DATA_DIR },
      log: { level: v.LOG_LEVEL, format: v.LOG_FORMAT }, publicValues: publicConfig(result.values, schema),
    },
    problems, warnings, shown: redactValues(result.values, schema),
  }
}

/** 환경 변수에서 설정을 읽는다. 틀렸으면 이유를 모두 담은 ConfigError. */
export function loadConfig(env: Env): Config {
  const { config, problems } = check(env)
  if (!config) throw new ConfigError(problems.join('\n'))
  return config
}

/** DB 명령의 설정. 틀렸으면 이유를 모두 담은 ConfigError. */
export function loadDatabaseConfig(env: Env): DatabaseConfig {
  const result = checkConfig({ core: [database], service: service.pick({ GUIDELINE_DATA_DIR: true }), env })
  if (!result.ok) throw new ConfigError([...new Set(result.issues.map((i) => explain(i.key, env)))].join('\n'))
  const v = result.values as unknown as DbValues & { GUIDELINE_DATA_DIR: string }
  return { DATABASE_URL: v.DATABASE_URL, DATABASE_POOL_MAX: v.DATABASE_POOL_MAX, dataDir: v.GUIDELINE_DATA_DIR }
}
