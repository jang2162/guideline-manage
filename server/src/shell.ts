import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { createAdaptorServer } from '@hono/node-server'
import type { HttpBindings } from '@hono/node-server'
import { assertNoReservedConflict } from '@sillplate/http'
import type { ReadinessCheck } from '@sillplate/http'
import { checkRoutes, mountCore } from '@sillplate/http/hono'
import { Hono } from 'hono'
import { dropRest, SECURITY_HEADERS } from './http.js'

type Env = { Bindings: HttpBindings; Variables: { requestId: string } }

/** 이 서버의 라우터(http.js)와 처리기. node:http 의 모양 그대로다. */
export type Inner = {
  handler(req: IncomingMessage, res: Collected, requestId: string): Promise<void>
  /** 등록한 경로의 패턴. */
  paths: string[]
}

export type ShellOptions = {
  inner: Inner
  /** `/api/config` 로 내는 값. */
  publicValues: Record<string, unknown>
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

  writeHead(status: number, headers: Record<string, string | number> = {}): void {
    this.statusCode = status
    this.headersSent = true
    for (const [k, v] of Object.entries(headers)) this.#headers.set(k, String(v))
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

/**
 * 바깥 껍데기. sillplate 가 주는 경로(`/health`, `/ready`, `/api/config`)와 요청 ID 를 맡고, 나머지는 안쪽 라우터에 넘긴다.
 * core 의 인증과 조직이 나오면 여기에 붙인다. 안쪽의 라우트는 Hono 로 하나씩 옮길 수 있다.
 */
export function createShell({ inner, publicValues, readiness, onError }: ShellOptions): Server {
  const app = new Hono<Env>()
  app.use('*', async (c, next) => {
    await next()
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!c.res.headers.has(k)) c.res.headers.set(k, v)
  })
  mountCore(app, {
    publicConfig: () => publicValues,
    readiness,
    logger: { error: (detail) => onError((detail as { err?: unknown }).err ?? detail) },
  })
  app.all('*', async (c) => {
    const { incoming, outgoing } = c.env
    // 본문을 다 읽지 않고 답했으면 남은 것을 조금만 받고 끊는다.
    outgoing.on('finish', () => dropRest(incoming))
    const res = new Collected(outgoing)
    await inner.handler(incoming, res, c.get('requestId'))
    return res.response
  })
  checkRoutes(app)
  // Hono 에는 `*` 하나로 보이므로 안쪽 라우트가 core 의 경로를 차지하는지는 따로 본다.
  assertNoReservedConflict(inner.paths, [])
  // 남은 본문은 위의 dropRest 가 정리한다. 전역 Request 와 Response 는 바꾸지 않는다.
  return createAdaptorServer({ fetch: app.fetch, autoCleanupIncoming: false, overrideGlobalObjects: false }) as Server
}
