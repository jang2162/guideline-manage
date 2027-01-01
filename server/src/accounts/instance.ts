import { adoptInstance } from '@sillplate/auth'
import type pg from 'pg'
import type { Pg } from '../pg/client.ts'

export type Instance = { /** 계정이 생기기 전부터 쓰던 서버인가 */ adopted: boolean; /** 첫 계정을 만들었는가 */ completed: boolean }

export async function readInstance(pool: pg.Pool): Promise<Instance> {
  const { rows } = await pool.query<Instance>('SELECT adopted_at IS NOT NULL AS adopted, setup_completed_at IS NOT NULL AS completed FROM core.instance')
  return rows[0]!
}

/**
 * 0.34 까지의 파일을 옮겼거나 백업을 복원한 서버도 쓰던 서버로 적는다. core 는 `public` 에 테이블이 있었는지로만 가려, 빈 DB 에 옮긴 것을 새 서버로 본다.
 * 적지 않으면 옮긴 토큰이 계정을 만들 때까지 모두 막힌다. 옮긴 뒤 여기까지 오지 못하고 꺼졌어도 다음 `migrate` 가 적는다.
 */
export async function adoptImported({ pool }: Pg): Promise<void> {
  const { rows } = await pool.query<{ moved: boolean }>('SELECT EXISTS (SELECT FROM public.sqlite_import) AS moved')
  if (rows[0]!.moved) await adoptInstance(pool)
}
