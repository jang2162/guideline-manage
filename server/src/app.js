import { createRouter, HttpError, SECURITY_HEADERS } from './http.js';
import { DEFAULT_ORG_ID } from '@sillplate/config';
import { databaseFailure } from '@sillplate/db';
import { clientAddress, HttpProblem } from '@sillplate/http';
import { safeError } from '@sillplate/telemetry/error';
import { ConflictError, WriteError } from './pg/repo/store.ts';
import { openOrg } from './org.ts';
import { createOrgRoutes } from './org-route.ts';
import { sendFailure } from './shape.ts';
import { SnapshotCache } from './snapshot.ts';
import * as previousAdminToken from './accounts/previous-admin-token.ts';
import { createLoginLimiter, createFormLimiter } from './rate-limit.js';
import { registerApi } from './api.js';
import { SelectionTooLargeError, FORM_LIMITS } from './pg/repo/forms.ts';
import { createCliLogins } from './cli-login.ts';
import { registerSyncApi } from './sync-api.js';
import { ProposalError } from './pg/repo/proposals.ts';
import { registerProposalsApi } from './proposals-api.js';
import { registerAuth } from './web/auth.js';
import { registerAccounts } from './web/accounts.js';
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
 * @param {{ config: import('./config.js').Config, database: import('./pg/database.ts').Database, auth: import('@sillplate/auth').Auth,
 *   now?: () => Date, log?: (line: string) => void, onError?: (e: unknown) => void, ui: Awaited<ReturnType<typeof import('./web/ui.js').loadUi>> }} opts ui 는 빌드한 웹 화면이다
 */
export function createApp({ config, database, auth, now = () => new Date(), log = line => console.log(line), onError = e => console.error(safeError(e)), formTimers, formLimits, ui }) {
  const org = openOrg({ tenant: database.tenant(DEFAULT_ORG_ID), cache: new SnapshotCache(), now, formTimers, formLimits });
  const cliLogins = createCliLogins({ now: () => now().getTime() });
  const limiter = createLoginLimiter({ now: () => now().getTime() });
  const formLimiter = createFormLimiter({ now: () => now().getTime() });
  /** 로그인하지 않은 쪽이 만드는 CLI 로그인 요청. 한 사람이 10분에 서른 번 로그인할 일은 없다. */
  const loginRequests = createFormLimiter({ max: 30, now: () => now().getTime() });
  const ipOf = clientAddress(config.auth.TRUST_PROXY);
  const router = createRouter();
  /** 서버가 멈추는 중인가. 오래 기다리는 요청(폼의 결과)이 이것을 보고 바로 답한다. */
  const stopping = { now: false };
  const { db } = database.pg;
  /** 0.35 까지의 관리자 토큰. 토큰 화면이 보이고 폐기한다. */
  const previousToken = { get: () => previousAdminToken.get(db), revoke: () => previousAdminToken.revoke(db) };
  const deps = { config, login: auth, stopping, cliLogins, limiter, formLimiter, previousToken, now, ui };
  const routes = createOrgRoutes(router, org);
  registerApi(routes, deps);
  registerSyncApi(routes, deps);
  registerProposalsApi(routes, deps);
  registerUi(routes.home, ui);
  registerAuth(routes.home);
  registerAccounts(routes.home);
  registerBrowse(routes.home);
  registerEdit(routes.home);
  registerAdd(routes.home);
  registerBlockSettings(routes.home);
  registerDocs(routes.home);
  registerHistory(routes.home);
  registerTokens(routes.home);
  registerCliLogin(routes.home, { cliLogins, loginRequests });
  registerForms(routes.home);
  registerProposals(routes.home);

  /**
   * 누가 보냈는가. `Authorization` 이 있으면 토큰으로만 정한다. 세션의 값을 Bearer 로 보내도 통하지 않는다. 틀린·폐기한 토큰은 badToken.
   * 웹의 계정(관리자)과 0.35 까지의 관리자 토큰은 모든 일을 하고, 발급한 토큰은 범위만큼 한다.
   * @param {import('@sillplate/auth').AuthRequest} request
   */
  async function authenticate(request, res) {
    const header = request.headers.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      const token = header.slice('Bearer '.length).trim();
      const issued = await org.tokens.verify(token);
      if (issued) return { kind: 'token', ...issued };
      const verdict = await previousAdminToken.verify(db, token, { use: true });
      if (verdict === 'ok') return { kind: 'admin', via: 'previous', user: null };
      return { badToken: true, expired: verdict === 'expired' };
    }
    const { value: session, cookies } = await auth.authenticate(request);
    for (const cookie of cookies) res.addCookie(cookie);
    if (!session) return null;
    const { user } = session;
    // 관리자가 아닌 계정은 읽기만 한다. 지금은 그런 계정을 만드는 화면이 없다. 0 이하의 번호인 토큰은 없다.
    return user.role === 'admin' ? { kind: 'admin', via: 'session', user } : { kind: 'token', id: -1, name: user.username, scope: 'read', user };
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
    let reason;
    if (e instanceof HttpError) {
      ({ status, message, headers, reason } = e);
    } else if (e instanceof HttpProblem) {
      // 다른 화면에서 온 요청이다(auth.authenticate). 나머지는 바깥 껍데기가 답한다.
      ({ status } = e);
      message = status === 403 ? t('web.badOrigin', { origin: config.publicUrl.origin }) : t('api.tokenNeeded');
    } else if (e instanceof WriteError) {
      status = 400;
      message = e.message;
      extra = { problems: e.problems };
    } else if (e instanceof ConflictError) {
      status = 409;
      message = e.message;
      extra = { paths: e.paths };
      reason = 'source_conflict';
    } else if (e instanceof ProposalError) {
      ({ status, message, extra, reason } = e);
    } else if (e instanceof SelectionTooLargeError) {
      status = 413;
      message = t('http.tooLarge', { limit: (formLimits ?? FORM_LIMITS).selectionBytes });
    } else {
      onError(e);
      if (databaseFailure(e)) {
        status = 503;
        message = t('web.unavailable');
        headers = { 'Retry-After': '5' };
      }
    }
    if (ctx.isApi) sendFailure(ctx, { status, message, headers, reason, extra });
    else webError(ctx, status, message, headers, onError);
  }

  /** 요청 하나의 문맥. 답의 머리말과 접속 기록도 여기서 건다. */
  function open(req, res, requestId) {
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
    return { req, res, url, params: {}, auth: null, badToken: false, isApi, requestId, ...deps };
  }

  async function handler(req, res, requestId, request) {
    const ctx = Object.assign(open(req, res, requestId), { request, ip: ipOf(request) ?? '' });
    const { url } = ctx;
    try {
      const m = router.match(req.method, url.pathname);
      if (!m) throw new HttpError(404, t('web.notFound'));
      if (m.allowed) throw new HttpError(405, t('web.methodNotAllowed'), { Allow: m.allowed.join(', ') });
      ctx.params = m.params;
      const who = await authenticate(request, res);
      ctx.badToken = who?.badToken === true;
      ctx.expiredToken = who?.expired === true;
      ctx.auth = ctx.badToken ? null : who;
      await m.handler(ctx);
    } catch (e) {
      fail(ctx, e);
    }
  }

  /** 듣기 전의 HTTP 서버. */
  const server = createShell({
    inner: { handler, failed: (req, res, requestId, e) => fail(open(req, res, requestId), e), paths: router.list().map(r => r.slice(r.indexOf(' ') + 1)) },
    auth, publicValues: async () => ({ ...config.publicValues, publicRead: await org.publicRead() }), onError,
    readiness: database.readiness,
  });
  return { server, stopping, org, router, deps };
}
