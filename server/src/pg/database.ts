import { setTimeout as sleep } from 'node:timers/promises'
import { DEFAULT_ORG_ID } from '@sillplate/config'
import { createProbeDb, getDbMode } from '@sillplate/db'
import type { DbMode, ReadinessCheck } from '@sillplate/db'
import type { DatabaseConfig } from '../config.ts'
import { dataState, describeState } from '../sqlite-file/import.ts'
import { hasOrgData } from '../sqlite-file/transfer.ts'
import { SqliteFileError } from '../sqlite-file/source.ts'
import { openPg } from './client.ts'
import type { Pg } from './client.ts'
import { assertSchema, readinessOf } from './migrate.ts'
import { SERVER_LOCK, tenantOf } from './tenant.ts'
import type { Tenant } from './tenant.ts'
import type { ServerDatabase } from './types.ts'

/** 서버가 쓰는 DB. 조직의 데이터는 `tenant` 로만, 조직이 없는 테이블은 `pg.db` 로 다룬다. */
export type Database = {
  readonly pg: Pg
  readonly mode: DbMode
  tenant(orgId: string): Tenant
  /** `/ready` 가 보는 것. 요청의 풀이 가득 차 있어도 답하도록 따로 연결한다. */
  readonly readiness: ReadinessCheck[]
  close(): Promise<void>
}

/**
 * 서버가 도는 동안 잠금 하나를 함께 잡는다. 그동안 `restore` 는 거절된다. 연결이 끊기면 다시 잡는다.
 * 풀의 연결 하나를 늘 쥔다.
 */
async function holdServerLock(pg: Pg): Promise<() => void> {
  let stopped = false
  let release = () => {}
  const take = async (): Promise<void> => {
    const client = await pg.pool.connect()
    try {
      await client.query('SELECT pg_advisory_lock_shared($1)', [SERVER_LOCK])
    } catch (e) {
      client.release(true)
      throw e
    }
    let ended = false
    const end = () => {
      if (ended) return
      ended = true
      // 잠금은 연결의 것이라, 풀에 돌려주지 않고 끊는다.
      client.release(true)
    }
    client.once('error', () => {
      end()
      void again()
    })
    release = end
  }
  const again = async (): Promise<void> => {
    while (!stopped) {
      await sleep(1000, undefined, { ref: false })
      if (stopped) return
      try {
        return await take()
      } catch {
        // DB 가 다시 뜰 때까지 되풀이한다. 끊긴 것은 풀이 기록한다.
      }
    }
  }
  await take()
  return () => {
    stopped = true
    release()
  }
}

/** 스키마를 올리지 않았거나, 데이터 폴더와 맞지 않는 DB 면 할 일을 담아 던진다. */
export async function openDatabase(config: DatabaseConfig, onError?: (e: Error) => void, connectionTimeoutMs?: number): Promise<Database> {
  // 하나는 서버의 잠금이 늘 쥐고 있다.
  const pg = openPg({ ...config, DATABASE_POOL_MAX: Math.max(2, config.DATABASE_POOL_MAX) + 1 }, onError, connectionTimeoutMs)
  const probe = createProbeDb<ServerDatabase>(config)
  let unlock = () => {}
  const close = async () => {
    unlock()
    await Promise.all([pg.close(), probe.close()])
  }
  try {
    await assertSchema(pg)
    const mode = await getDbMode(pg.pool)
    if (!mode) throw new Error('the database has no schema yet. Run guideline-server migrate')
    const tenant = (orgId: string) => tenantOf(pg, mode, orgId)
    const isEmpty = () => tenant(DEFAULT_ORG_ID).run(async ({ trx }) => !(await hasOrgData(trx, DEFAULT_ORG_ID)))
    const problem = describeState(await dataState(pg, config.dataDir, isEmpty), config.dataDir)
    if (problem) throw new SqliteFileError(problem)
    unlock = await holdServerLock(pg)
    return {
      pg,
      mode,
      tenant,
      readiness: readinessOf(probe),
      close,
    }
  } catch (e) {
    await close()
    throw e
  }
}
