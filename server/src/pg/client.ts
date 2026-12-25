import { createDb } from '@sillplate/db'
import type { DbHandle } from '@sillplate/db'
import type { Kysely } from 'kysely'
import type { DatabaseConfig } from '../config.ts'
import type { ServerDatabase } from './types.ts'

export type Pg = Omit<DbHandle, 'db'> & { db: Kysely<ServerDatabase> }

const report = (error: Error) => console.error(`lost a database connection: ${error.message}`)

/** 서버가 쓰는 풀. DB 가 답하지 않을 때 요청이 끝없이 기다리지 않게 시간을 제한한다. */
export function openPg(config: DatabaseConfig, onError: (e: Error) => void = report): Pg {
  return createDb(config, { onError, connectionTimeoutMs: 5_000, queryTimeoutMs: 30_000 }) as Pg
}

/** `/ready` 만 쓰는 풀. 요청의 풀이 가득 차 있어도 답하고, 2초 안에 답이 나오게 짧게 기다린다. */
export function openProbe(config: DatabaseConfig): Pg {
  // 끊긴 것은 요청의 풀이 이미 기록한다.
  return createDb({ ...config, DATABASE_POOL_MAX: 1 }, { onError: () => undefined, connectionTimeoutMs: 1_500, queryTimeoutMs: 1_500 }) as Pg
}

/** 마이그레이션, 옮기기, 복원이 쓰는 풀. 한 문장이 오래 걸릴 수 있어 질의 시간을 제한하지 않는다. */
export function openPgForMigration(config: DatabaseConfig): Pg {
  // 마이그레이션은 잠금 연결 말고 하나를 더 쓴다.
  return createDb({ ...config, DATABASE_POOL_MAX: Math.max(2, config.DATABASE_POOL_MAX) }, { onError: report, connectionTimeoutMs: 5_000 }) as Pg
}
