import { createDb } from '@sillplate/db'
import type { DbHandle } from '@sillplate/db'
import type { DatabaseConfig } from '../config.ts'
import type { ServerDatabase } from './types.ts'

export type Pg = DbHandle<ServerDatabase>

const report = (error: Error) => console.error(`lost a database connection: ${error.message}`)

/** 서버가 쓰는 풀. DB 가 답하지 않을 때 요청이 끝없이 기다리지 않게 시간을 제한한다. */
export function openPg(config: DatabaseConfig, onError: (e: Error) => void = report, connectionTimeoutMs = 5_000): Pg {
  return createDb(config, { onError, connectionTimeoutMs, queryTimeoutMs: 30_000 })
}

/** 마이그레이션, 옮기기, 복원이 쓰는 풀. 한 문장이 오래 걸릴 수 있어 질의 시간을 제한하지 않는다. */
export function openPgForMigration(config: DatabaseConfig): Pg {
  // 마이그레이션은 잠금 연결 말고 하나를 더 쓴다.
  return createDb({ ...config, DATABASE_POOL_MAX: Math.max(2, config.DATABASE_POOL_MAX) }, { onError: report, connectionTimeoutMs: 5_000 })
}
