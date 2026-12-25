import type { DatabaseSync } from 'node:sqlite'
import { DEFAULT_ORG_ID, DEFAULT_ORG_SLUG } from '@sillplate/config'
import { createForms } from './forms.js'
import type { FORM_LIMITS, FORM_TIMERS } from './forms.js'
import { createProposals } from './proposals.js'
import { Snapshot, SnapshotCache } from './snapshot.ts'
import { createStore } from './store.js'
import { createTokens } from './tokens.js'

type Later<T> = { [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => Promise<Awaited<R>> : T[K] }

/**
 * 함수를 모두 Promise 를 돌려주는 것으로 바꾼다. 안쪽은 아직 동기(node:sqlite)라 함수 하나가 도는 동안 다른 요청이 끼지 않는다.
 * 부르는 쪽은 저장소가 비동기인 것으로만 안다.
 */
function later<T extends object>(target: T): Later<T> {
  return Object.fromEntries(
    Object.entries(target).map(([k, v]) => [k, typeof v === 'function' ? async (...args: unknown[]) => v(...args) : v]),
  ) as Later<T>
}

type StoreCalls = Pick<
  ReturnType<typeof createStore>,
  'commit' | 'revision' | 'revisions' | 'changes' | 'fileHistory' | 'contentsByHash' | 'lastRevisionWithHash' | 'revertFile' | 'revertPlan' | 'revertRevision'
>

/** 조직 하나의 데이터에 닿는 유일한 길. 요청의 처리기는 `ctx.org` 로만 받는다. */
export type Org = {
  readonly orgId: string
  readonly slug: string
  /** 로그인 없이 읽을 수 있는가. 누구에게 허락하는지의 문제이고, 어느 조직의 데이터인지와는 상관없다. */
  readonly publicRead: boolean
  /** 최신 리비전. 비었으면 리비전 0. */
  head(): Promise<Snapshot>
  /** 있는 리비전 하나. 0 은 빈 원본이다. */
  snapshot(rev: number): Promise<Snapshot>
  readonly store: Later<StoreCalls>
  readonly tokens: Later<ReturnType<typeof createTokens>>
  readonly proposals: Later<ReturnType<typeof createProposals>>
  readonly forms: Later<Omit<ReturnType<typeof createForms>, 'timers'>> & { readonly timers: typeof FORM_TIMERS }
}

export type OrgOptions = {
  db: DatabaseSync
  cache: SnapshotCache
  publicRead: boolean
  now?: () => Date
  formTimers?: typeof FORM_TIMERS
  formLimits?: typeof FORM_LIMITS
  orgId?: string
  slug?: string
}

/** 조직이 하나인 동안 orgId 와 slug 는 기본 조직의 것이다. 시험만 다른 값을 준다. */
export function openOrg({ db, cache, publicRead, now, formTimers, formLimits, orgId = DEFAULT_ORG_ID, slug = DEFAULT_ORG_SLUG }: OrgOptions): Org {
  const store = createStore(db, { now })
  const { commit, revision, revisions, changes, fileHistory, contentsByHash, lastRevisionWithHash, revertFile, revertPlan, revertRevision } = store
  const snapshot = async (rev: number): Promise<Snapshot> => {
    const hit = cache.get(orgId, rev)
    if (hit) return hit
    const made = new Snapshot(rev, store.filesAt(rev))
    cache.set(orgId, made)
    return made
  }
  return {
    orgId,
    slug,
    publicRead,
    snapshot,
    head: async () => snapshot(store.headRevision()),
    store: later({ commit, revision, revisions, changes, fileHistory, contentsByHash, lastRevisionWithHash, revertFile, revertPlan, revertRevision }),
    tokens: later(createTokens(db, { now })),
    proposals: later(createProposals(db, store, { now })),
    forms: later(createForms(db, { now, timers: formTimers, limits: formLimits })) as Org['forms'],
  }
}
