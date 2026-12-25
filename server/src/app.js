import { createRouter, HttpError, sendJson, SECURITY_HEADERS, parseCookies } from './http.js';
import { ConflictError, WriteError } from './store.js';
import { openOrg } from './org.ts';
import { SnapshotCache } from './snapshot.ts';
import { sessionKey, checkSession, createEndedSessions, safeEqual, SESSION_COOKIE } from './session.js';
import { createLoginLimiter, createFormLimiter } from './rate-limit.js';
import { registerApi } from './api.js';
import { SelectionTooLargeError, FORM_LIMITS } from './forms.js';
import { createCliLogins } from './cli-login.js';
import { registerSyncApi } from './sync-api.js';
import { ProposalError } from './proposals.js';
import { registerProposalsApi } from './proposals-api.js';
import { registerAuth } from './web/auth.js';
import { registerBrowse } from './web/browse.js';
import { registerEdit } from './web/edit.js';
import { registerAdd } from './web/add.js';
import { registerDocs } from './web/docs.js';
import { registerBlockSettings } from './web/block-settings.js';
import { registerHistory } from './web/history.js';
import { registerTokens } from './web/tokens.js';
import { registerCliLogin } from './web/cli-login.js';
import { registerForms } from './web/forms.js';
import { registerProposals } from './web/proposals.js';
import { registerUi, sendUi } from './web/ui.js';
import { errorPage } from './web/layout.js';
import { createShell } from './shell.ts';
import { t } from '../../cli/src/i18n.js';

/** 웹 경로의 오류 응답. 화면을 그리다 난 오류일 수 있어, 그것도 못 그리면 짧은 HTML 로 보낸다. */
function webError(ctx, status, message, headers, onError) {
  try {
    sendUi(ctx, status, { screen: 'error', title: String(status), props: { status, message }, headers });
  } catch (e) {
    onError(e);
    if (ctx.res.headersSent) throw e;
    errorPage(ctx.res, status, message, headers);
  }
}

/**
 * 라우터에 API 와 웹 화면을 등록하고 요청 처리기를 만든다.
 * @param {{ config: import('./config.js').Config, db: import('node:sqlite').DatabaseSync,
 *   now?: () => Date, log?: (line: string) => void, onError?: (e: unknown) => void, ui: Awaited<ReturnType<typeof import('./web/ui.js').loadUi>> }} opts ui 는 빌드한 웹 화면이다
 */
export function createApp({ config, db, now = () => new Date(), log = line => console.log(line), onError = e => console.error(e), formTimers, formLimits, ui }) {
  const org = openOrg({ db, cache: new SnapshotCache(), publicRead: config.publicRead, now, formTimers, formLimits });
  const cliLogins = createCliLogins({ now: () => now().getTime() });
  const limiter = createLoginLimiter({ now: () => now().getTime() });
  const formLimiter = createFormLimiter({ now: () => now().getTime() });
  const key = sessionKey(config.adminToken);
  const endedSessions = createEndedSessions({ now });
  const router = createRouter();
  /** 서버가 멈추는 중인가. 오래 기다리는 요청(폼의 결과)이 이것을 보고 바로 답한다. */
  const stopping = { now: false };
  const deps = { config, stopping, cliLogins, limiter, formLimiter, key, endedSessions, now, ui };
  registerApi(router, deps);
  registerSyncApi(router, deps);
  registerProposalsApi(router, deps);
  registerUi(router, ui);
  registerAuth(router);
  registerBrowse(router);
  registerEdit(router);
  registerAdd(router);
  registerBlockSettings(router);
  registerDocs(router);
  registerHistory(router);
  registerTokens(router);
  registerCliLogin(router);
  registerForms(router);
  registerProposals(router);

  /** Bearer 토큰(관리자 토큰·발급 토큰) 또는 관리자 세션 쿠키. 틀린·폐기한 Bearer 는 badToken. */
  async function authenticate(req) {
    const header = req.headers.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      const token = header.slice('Bearer '.length).trim();
      if (safeEqual(token, config.adminToken)) return { kind: 'admin', via: 'bearer' };
      const t = await org.tokens.verify(token);
      return t ? { kind: 'token', ...t } : { badToken: true };
    }
    const cookie = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (cookie && checkSession(key, cookie, now()) && !endedSessions.has(cookie)) return { kind: 'admin', via: 'session', session: cookie };
    return null;
  }

  function fail(ctx, e) {
    const { res } = ctx;
    if (res.headersSent) {
      res.destroy();
      return;
    }
    let status = 500;
    let message = t('web.serverError');
    let headers = {};
    let extra = {};
    if (e instanceof HttpError) {
      ({ status, message, headers } = e);
    } else if (e instanceof WriteError) {
      status = 400;
      message = e.message;
      extra = { problems: e.problems };
    } else if (e instanceof ConflictError) {
      status = 409;
      message = e.message;
      extra = { paths: e.paths };
    } else if (e instanceof ProposalError) {
      status = e.status;
      message = e.message;
      extra = e.extra;
    } else if (e instanceof SelectionTooLargeError) {
      status = 413;
      message = t('http.tooLarge', { limit: (formLimits ?? FORM_LIMITS).selectionBytes });
    } else {
      onError(e);
    }
    if (ctx.isApi) sendJson(res, status, { error: message, ...extra }, headers);
    else webError(ctx, status, message, headers, onError);
  }

  async function handler(req, res) {
    const started = Date.now();
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      url = new URL('http://localhost/');
    }
    res.on('finish', () => log(`${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`));
    const isApi = url.pathname.startsWith('/api/') || /^\/forms\/[^/]+\/(diff|ping|submit|cancel)$/.test(url.pathname);
    const ctx = { req, res, url, params: {}, auth: null, badToken: false, isApi, ...deps };
    try {
      const m = router.match(req.method, url.pathname);
      if (!m) throw new HttpError(404, t('web.notFound'));
      if (m.allowed) throw new HttpError(405, t('web.methodNotAllowed'), { Allow: m.allowed.join(', ') });
      ctx.params = m.params;
      const auth = await authenticate(req);
      ctx.badToken = auth?.badToken === true;
      ctx.auth = ctx.badToken ? null : auth;
      ctx.org = org;
      // 화면과 읽기 API 는 요청이 시작할 때의 원본 하나로 답한다.
      ctx.head = await org.head();
      ctx.pendingProposals = !isApi && ctx.auth?.kind === 'admin' ? await org.proposals.pendingCount() : 0;
      await m.handler(ctx);
    } catch (e) {
      fail(ctx, e);
    }
  }

  /** 듣기 전의 HTTP 서버. */
  const server = createShell({
    inner: { handler, paths: router.list().map(r => r.slice(r.indexOf(' ') + 1)) },
    publicValues: config.publicValues ?? {}, readiness: [{ name: 'db', check: async () => { db.prepare('SELECT 1').get(); } }], onError,
  });
  return { server, stopping, org, router, deps };
}
