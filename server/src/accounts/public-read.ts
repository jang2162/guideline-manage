import type { ClientBase } from 'pg'
import type { OrgTx, Tenant } from '../pg/tenant.ts'
import type { Instance } from './instance.ts'

/**
 * 로그인하지 않은 사람이 지침을 읽을 수 있는가. 요청은 언제나 DB 의 값을 본다.
 *
 * 환경 변수(`GUIDELINE_PUBLIC_READ`)가 있으면 그것이 이긴다. 뜰 때마다 DB 에도 적으므로, 줄을 지워도 마지막 상태가 남는다.
 */
const save = ({ trx, orgId }: OrgTx, open: boolean) =>
  trx
    .insertInto('org_setting')
    .values({ org_id: orgId, public_read: open })
    .onConflict((oc) => oc.column('org_id').doUpdateSet({ public_read: open }))
    .execute()

/** 정한 적이 없으면 null. */
export async function savedPublicRead({ trx }: OrgTx): Promise<boolean | null> {
  return (await trx.selectFrom('org_setting').select('public_read').executeTakeFirst())?.public_read ?? null
}

/**
 * 서버가 듣기 전에 부른다.
 * 쓰던 서버는 지금 상태를 지킨다. 0.35 까지는 환경 변수가 없으면 공개였으므로, 정한 적이 없으면 공개로 적는다. 새 서버는 첫 설정에서 묻는다.
 */
export async function settlePublicRead(tenant: Tenant, fromEnv: boolean | null, { adopted, completed }: Instance): Promise<void> {
  await tenant.run(async (tx) => {
    if (fromEnv !== null) return void (await save(tx, fromEnv))
    // 첫 설정을 기다리는 새 서버에서 환경 변수를 지웠다. 화면에서 묻게 되돌린다.
    if (!adopted && !completed) return void (await tx.trx.deleteFrom('org_setting').execute())
    if (adopted && (await savedPublicRead(tx)) === null) await save(tx, true)
  })
}

/** 첫 설정의 답을 적는다. 환경 변수로 정한 서버에는 이미 줄이 있어 그대로 둔다. `client` 는 조직으로 좁힌 트랜잭션이다. */
export async function answerPublicRead(client: ClientBase, orgId: string, open: boolean): Promise<void> {
  await client.query('INSERT INTO public.org_setting (org_id, public_read) VALUES ($1, $2) ON CONFLICT (org_id) DO NOTHING', [orgId, open])
}

/** 빈 DB 에 백업을 복원하기 전에 부른다. 잃은 서버가 비공개였는지 백업에는 없으므로 닫아 둔다. 정한 적이 있으면 그대로다. */
export async function closeUnlessSet(tenant: Tenant): Promise<void> {
  await tenant.run(({ trx, orgId }) =>
    trx
      .insertInto('org_setting')
      .values({ org_id: orgId, public_read: false })
      .onConflict((oc) => oc.doNothing())
      .execute(),
  )
}
