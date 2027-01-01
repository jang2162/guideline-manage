import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { createAdaptorServer } from '@hono/node-server'
import type { HttpBindings } from '@hono/node-server'
import type { Auth, AuthRequest } from '@sillplate/auth'
import { mountAuth, toAuthRequest } from '@sillplate/auth/hono'
import { databaseFailure } from '@sillplate/db'
import { assertNoReservedConflict, HttpProblem } from '@sillplate/http'
import type { ReadinessCheck } from '@sillplate/http'
import { checkRoutes, mountCore } from '@sillplate/http/hono'
import { Hono } from 'hono'
import { dropRest, SECURITY_HEADERS } from './http.js'

type Env = { Bindings: HttpBindings; Variables: { requestId: string } }

/** 이 서버의 라우터(http.js)와 처리기. node:http 의 모양 그대로다. */
export type Inner = {
  handler(req: IncomingMessage, res: Collected, requestId: string, request: AuthRequest): Promise<void>
  /** 라우트까지 가지 못한 요청의 오류를 그 주소에 맞는 모양(화면, JSON)으로 답한다. */
  failed(req: IncomingMessage, res: Collected, requestId: string, error: unknown): void
  /** 등록한 경로의 패턴. */
  paths: string[]
}

export type ShellOptions = {
  inner: Inner
  auth: Auth
  /** `/api/config` 로 내는 값. 로그인 화면이 쓰는 것은 여기서 더한다. */
  publicValues(): Promise<Record<string, unknown>>
  readiness: ReadinessCheck[]
  onError(err: unknown): void
}

/** 처리기가 쓰는 ServerResponse 의 일부. 답을 모아 두었다가 Response 하나로 만든다. */
class Collected {
  statusCode = 200
  headersSent = false
  readonly #headers = new Headers()
  readonly #outgoing: ServerResponse
  readonly #done: (res: Response) => void
  readonly response: Promise<Response>

  constructor(outgoing: ServerResponse) {
    this.#outgoing = outgoing
    const { promise, resolve } = Promise.withResolvers<Response>()
    this.response = promise
    this.#done = resolve
  }

  on(event: string, listener: () => void): this {
    this.#outgoing.on(event, listener)
    return this
  }

  setHeader(name: string, value: string): void {
    this.#headers.set(name, value)
  }

  /** 쿠키는 여럿일 수 있어 덮지 않고 더한다. */
  addCookie(value: string): void {
    this.#headers.append('Set-Cookie', value)
  }

  writeHead(status: number, headers: Record<string, string | number | string[]> = {}): void {
    this.statusCode = status
    this.headersSent = true
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === 'set-cookie') for (const cookie of [v].flat()) this.addCookie(String(cookie))
      else this.#headers.set(k, String(v))
    }
  }

  end(body: string | Buffer | null = null): void {
    this.#done(new Response(body as BodyInit | null, { status: this.statusCode, headers: this.#headers }))
  }

  /** 답을 적기 시작한 뒤에 난 오류. 반쪽 답을 보내지 않고 연결을 끊는다. */
  destroy(): void {
    this.#outgoing.destroy()
    this.#done(new Response(null, { status: 500 }))
  }
}

/** 첫 설정을 마치기 전의 새 서버에서도 여는 화면. 지침이 보이는 곳은 하나도 없다. */
const OPEN_BEFORE_SETUP = (path: string): boolean => path === '/setup' || path.startsWith('/static/')

/** 첫 설정을 마치지 않은 새 서버인가. 한 번 마치면 다시 열리지 않으므로 그때부터는 묻지 않는다. */
function freshServer(auth: Auth): () => Promise<boolean> {
  let settled = false
  return async () => {
    if (settled) return false
    const { setup } = (await auth.publicConfig()).auth
    const fresh = setup?.required === true && !setup.previousToken
    settled = !fresh
    return fresh
  }
}

/**
 * 바깥 껍데기. sillplate 가 주는 경로(`/health`, `/ready`, `/api/config`, `/api/auth/*`)와 요청 ID 를 맡고, 나머지는 안쪽 라우터에 넘긴다.
 * 안쪽의 라우트는 Hono 로 하나씩 옮길 수 있다.
 */
export function createShell({ inner, auth, publicValues, readiness, onError }: ShellOptions): Server {
  const app = new Hono<Env>()
  app.use('*', async (c, next) => {
    await next()
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!c.res.headers.has(k)) c.res.headers.set(k, v)
  })
  mountCore(app, {
    publicConfig: async () => ({ ...(await publicValues()), ...(await auth.publicConfig()) }),
    readiness,
    mapError: (e) => (databaseFailure(e) ? new HttpProblem({ status: 503, code: 'unavailable', title: 'Service unavailable', headers: { 'Retry-After': '5' } }) : undefined),
    logger: { error: (detail) => onError((detail as { err?: unknown }).err ?? detail) },
  })
  const isFresh = freshServer(auth)
  app.use('*', async (c, next) => {
    const { pathname } = new URL(c.req.url)
    // 계정의 주소는 core 가 답한다.
    if (pathname.startsWith('/api/auth/') || OPEN_BEFORE_SETUP(pathname)) return next()
    let fresh: boolean
    try {
      fresh = await isFresh()
    } catch (e) {
      const res = new Collected(c.env.outgoing)
      inner.failed(c.env.incoming, res, c.get('requestId'), e)
      return res.response
    }
    if (fresh && ['GET', 'HEAD'].includes(c.req.method) && !pathname.startsWith('/api/')) return c.redirect('/setup', 303)
    return next()
  })
  mountAuth(app, auth, { pages: OPEN_BEFORE_SETUP })
  app.all('*', async (c) => {
    const { incoming, outgoing } = c.env
    // 본문을 다 읽지 않고 답했으면 남은 것을 조금만 받고 끊는다.
    outgoing.on('finish', () => dropRest(incoming))
    const res = new Collected(outgoing)
    await inner.handler(incoming, res, c.get('requestId'), toAuthRequest(c))
    return res.response
  })
  checkRoutes(app)
  // Hono 에는 `*` 하나로 보이므로 안쪽 라우트가 core 의 경로를 차지하는지는 따로 본다.
  assertNoReservedConflict(inner.paths, [])
  // 남은 본문은 위의 dropRest 가 정리한다. 전역 Request 와 Response 는 바꾸지 않는다.
  return createAdaptorServer({ fetch: app.fetch, autoCleanupIncoming: false, overrideGlobalObjects: false }) as Server
}
