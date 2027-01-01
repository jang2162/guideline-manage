import { EventEmitter, once } from 'node:events'
import { DEFAULT_ORG_SLUG } from '@sillplate/config'
import { savedPublicRead } from './accounts/public-read.ts'
import { createForms, FORM_TIMERS } from './pg/repo/forms.ts'
import type { FORM_LIMITS } from './pg/repo/forms.ts'
import { createProposals } from './pg/repo/proposals.ts'
import { createStore } from './pg/repo/store.ts'
import { createTokens } from './pg/repo/tokens.ts'
import type { OrgTx, Tenant } from './pg/tenant.ts'
import { Snapshot, SnapshotCache } from './snapshot.ts'

/** 저장 계층의 함수 가운데 names 만, 부를 때마다 트랜잭션 하나에서 돌게 한다. */
function perCall<T, K extends keyof T & string>(tenant: Tenant, make: (tx: OrgTx) => T, names: readonly K[]): Pick<T, K> {
  const call = (name: K) => (...args: unknown[]) => tenant.run((tx) => (make(tx)[name] as (...a: unknown[]) => Promise<unknown>)(...args))
  return Object.fromEntries(names.map((name) => [name, call(name)])) as Pick<T, K>
}

const STORE = ['commit', 'revision', 'revisions', 'changes', 'fileHistory', 'contentsByHash', 'lastRevisionWithHash', 'revertFile', 'revertPlan', 'revertRevision'] as const
const TOKENS = ['issue', 'list', 'revoke', 'remove', 'verify'] as const
const PROPOSALS = ['create', 'submit', 'get', 'list', 'pendingCount', 'plan', 'accept', 'reject', 'setChange', 'dropChange'] as const
const FORMS = ['create', 'load', 'checkLink', 'open', 'ping', 'finish', 'sweep'] as const

type Forms = ReturnType<typeof createForms>
type Calls<T, K extends readonly (keyof T)[]> = Pick<T, K[number]>

/** 조직 하나의 데이터에 닿는 유일한 길. 요청의 처리기는 `ctx.org` 로만 받는다. */
export type Org = {
  readonly orgId: string
  readonly slug: string
  /** 로그인 없이 읽을 수 있는가. 누구에게 허락하는지의 문제이고, 어느 조직의 데이터인지와는 상관없다. */
  publicRead(): Promise<boolean>
  /** 최신 리비전. 비었으면 리비전 0. */
  head(): Promise<Snapshot>
  /** 요청이 시작할 때 보는 둘. 한 번에 읽는다. */
  opening(): Promise<{ head: Snapshot; publicRead: boolean }>
  /** 있는 리비전 하나. 0 은 빈 원본이다. */
  snapshot(rev: number): Promise<Snapshot>
  readonly store: Calls<ReturnType<typeof createStore>, typeof STORE>
  readonly tokens: Calls<ReturnType<typeof createTokens>, typeof TOKENS>
  readonly proposals: Calls<ReturnType<typeof createProposals>, typeof PROPOSALS>
  readonly forms: Calls<Forms, typeof FORMS> & {
    readonly timers: typeof FORM_TIMERS
    /** 이 프로세스에서 폼이 끝나거나 ms 가 지날 때까지 기다린다. DB 연결을 쥐지 않는다. */
    settled(id: string, ms: number): Promise<void>
  }
}

export type OrgOptions = {
  tenant: Tenant
  cache: SnapshotCache
  now?: () => Date
  formTimers?: typeof FORM_TIMERS
  formLimits?: typeof FORM_LIMITS
  slug?: string
}

/** 조직이 하나인 동안 slug 는 기본 조직의 것이다. 시험만 다른 값을 준다. */
export function openOrg({ tenant, cache, now, formTimers = FORM_TIMERS, formLimits, slug = DEFAULT_ORG_SLUG }: OrgOptions): Org {
  const { orgId } = tenant
  const snapshot = async (rev: number): Promise<Snapshot> => {
    const hit = cache.get(orgId, rev)
    if (hit) return hit
    const made = new Snapshot(rev, rev === 0 ? [] : await tenant.run((tx) => createStore(tx).filesAt(rev)))
    cache.set(orgId, made)
    return made
  }
  const publicRead = async (tx: OrgTx): Promise<boolean> => (await savedPublicRead(tx)) === true
  const forms = perCall<Forms, (typeof FORMS)[number]>(tenant, (tx) => createForms(tx, { now, timers: formTimers, limits: formLimits }), FORMS)
  const done = new EventEmitter().setMaxListeners(0)
  return {
    orgId,
    slug,
    publicRead: () => tenant.run(publicRead),
    snapshot,
    head: async () => snapshot(await tenant.run((tx) => createStore(tx).headRevision())),
    async opening() {
      const { rev, open } = await tenant.run(async (tx) => ({ rev: await createStore(tx).headRevision(), open: await publicRead(tx) }))
      return { head: await snapshot(rev), publicRead: open }
    },
    store: perCall(tenant, (tx) => createStore(tx, { now }), STORE),
    tokens: perCall(tenant, (tx) => createTokens(tx, { now }), TOKENS),
    proposals: perCall(tenant, (tx) => createProposals(tx, { now }), PROPOSALS),
    forms: {
      ...forms,
      timers: formTimers,
      async finish(id, status, selection) {
        const finished = await forms.finish(id, status, selection)
        if (finished) done.emit(id)
        return finished
      },
      async settled(id, ms) {
        await once(done, id, { signal: AbortSignal.timeout(ms) }).catch((e: Error) => {
          if (e.name !== 'AbortError') throw e
        })
      },
    },
  }
}
