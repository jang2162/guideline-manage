import { HttpError } from './http.js'
import type { Org } from './org.ts'
import { ORG_PREFIX } from './shape.ts'
import { requireToken } from './api.js'
import { t } from '../../cli/src/i18n.js'

type Handler = (ctx: any) => unknown
type Router = { add(method: string, pattern: string, handler: Handler): void }

/** 옛 주소를 쓰지 말라고 정한 때(0.34.0). RFC 9745 의 모양이다. 언제 없앨지(Sunset)는 정해지면 더한다. */
const DEPRECATED = `@${Date.UTC(2026, 11, 25) / 1000}`

/**
 * 처리기에 조직을 정해 준다. 여기를 거치지 않고 등록한 처리기에는 `ctx.org` 가 없어, 빠뜨리면 열리지 않고 500 이 된다.
 */
export function createOrgRoutes(router: Router, org: Org) {
  /** 요청이 시작할 때의 원본 하나로 답하게 한다. */
  const within = (handler: Handler): Handler => async (ctx) => {
    ctx.org = org
    Object.assign(ctx, await org.opening())
    ctx.pendingProposals = !ctx.isApi && ctx.auth?.kind === 'admin' ? await org.proposals.pendingCount() : 0
    await handler(ctx)
  }

  return {
    /** 화면과 서버의 주소. 언제나 기본 조직이다. */
    home: { add: (method: string, pattern: string, handler: Handler) => router.add(method, pattern, within(handler)) },

    /** 조직의 데이터. 같은 처리기를 조직 주소와 옛 주소(기본 조직)에 등록한다. */
    orgRoute(method: string, rest: string, handler: Handler): void {
      const run = within(handler)
      router.add(method, `${ORG_PREFIX}:orgSlug/${rest}`, async (ctx) => {
        // 로그인을 먼저 본다. 로그인하지 않은 쪽에는 비공개 조직과 없는 조직의 답이 같다.
        if (ctx.badToken) requireToken(ctx)
        if (ctx.params.orgSlug !== org.slug) {
          requireToken(ctx)
          throw new HttpError(404, t('web.notFound'))
        }
        await run(ctx)
      })
      router.add(method, `/api/v1/${rest}`, async (ctx) => {
        ctx.res.setHeader('Deprecation', DEPRECATED)
        ctx.res.setHeader('Link', `<${ORG_PREFIX}${org.slug}${ctx.url.pathname.slice('/api/v1'.length)}>; rel="successor-version"`)
        await run(ctx)
      })
    },
  }
}
