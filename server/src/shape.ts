import { HttpProblem, toProblemBody } from '@sillplate/http'
import { HttpError, sendJson } from './http.js'
import { t } from '../../cli/src/i18n.js'

// 조직 주소(/api/v1/orgs/…)와 옛 주소(/api/v1/…)는 처리기가 같고 답의 모양만 다르다. 다른 것은 모두 여기 있다.

type Ctx = { res: { writeHead(status: number, headers?: Record<string, string | number>): void; end(body?: string): void }; url: URL; requestId: string }

export const ORG_PREFIX = '/api/v1/orgs/'
export const isOrgPath = (url: URL): boolean => url.pathname.startsWith(ORG_PREFIX)

const CODES: Record<number, [code: string, title: string]> = {
  400: ['validation_failed', 'Validation failed'],
  401: ['unauthenticated', 'Authentication required'],
  403: ['permission_denied', 'Permission denied'],
  404: ['not_found', 'Not found'],
  409: ['conflict', 'Conflict'],
  429: ['rate_limited', 'Too many requests'],
  500: ['internal_error', 'Internal server error'],
  503: ['unavailable', 'Service unavailable'],
}

export type Failure = {
  status: number
  /** 사람에게 보일, 서버의 언어로 쓴 문장. */
  message: string
  headers?: Record<string, string>
  /** 부르는 쪽이 갈라져야 하는 오류에만 있다. 한번 정하면 바꾸지 않는다. */
  reason?: string
  /** 함께 낼 것(problems, conflicts, paths). */
  extra?: Record<string, unknown>
}

/** API 의 오류. 조직 주소면 problem+json, 옛 주소면 `{ error }`. */
export function sendFailure(ctx: Ctx, { status, message, headers = {}, reason, extra = {} }: Failure): void {
  if (!isOrgPath(ctx.url)) {
    sendJson(ctx.res, status, { error: message, ...extra }, headers)
    return
  }
  const [code, title] = CODES[status] ?? ['bad_request', 'Bad request']
  const { body } = toProblemBody(new HttpProblem({ status, code, title, reason, userMessage: message, extensions: extra }), { requestId: ctx.requestId })
  sendJson(ctx.res, status, body, { ...headers, 'Content-Type': 'application/problem+json; charset=utf-8' })
}

type Row = { id: number }
export type Page = { limit: number; before?: number }

/** 조직 주소의 목록에서 달라고 한 쪽. 커서는 앞 쪽의 마지막 번호이고, 밖에는 뜻을 알리지 않는다. */
export function pageOf(url: URL): Page {
  const limit = url.searchParams.get('limit') ?? '50'
  if (!/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 200) throw new HttpError(400, t('api.badInt', { name: 'limit', min: 1, max: 200 }))
  const cursor = url.searchParams.get('cursor')
  if (cursor === null) return { limit: Number(limit) }
  const id = Buffer.from(cursor, 'base64url').toString('utf8')
  if (!/^[1-9]\d{0,14}$/.test(id)) throw new HttpError(400, t('api.badCursor'))
  return { limit: Number(limit), before: Number(id) }
}

/** 조직 주소의 목록 한 쪽. fetch 는 번호가 before 보다 작은 것을 최신부터 준다. 하나를 더 받아 다음 쪽이 있는지 본다. */
export async function sendPage<T extends Row>(ctx: Ctx, fetch: (page: Page) => Promise<T[]>): Promise<void> {
  const { limit, before } = pageOf(ctx.url)
  const rows = await fetch({ limit: limit + 1, before })
  const data = rows.slice(0, limit)
  const last = data.at(-1)
  sendJson(ctx.res, 200, { data, nextCursor: rows.length > limit && last ? Buffer.from(String(last.id)).toString('base64url') : null })
}
