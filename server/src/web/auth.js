import { HttpError, redirect, sameOrigin } from '../http.js';
import { ACCOUNT_TEXTS } from './accounts.js';
import { sendUi } from './ui.js';
import { t } from '../../../cli/src/i18n.js';

/** 상태를 바꾸는 웹 요청은 PUBLIC_URL 과 같은 출처에서 와야 한다. */
export function checkOrigin(ctx) {
  if (!sameOrigin(ctx.req, ctx.config.publicUrl)) {
    throw new HttpError(403, t('web.badOrigin', { origin: ctx.config.publicUrl.origin }));
  }
}

/** 로그인한 관리자(또는 0.35 까지의 관리자 토큰)인가. 바꾸기는 관리자만 한다. */
export const isAdmin = ctx => ctx.auth?.kind === 'admin';

/** 이 화면으로 돌아오는 로그인 주소. */
export const loginHref = ctx => `/login?next=${encodeURIComponent(ctx.url.pathname + ctx.url.search)}`;

/** 지침 보기 화면. 공개한 서버면 누구나, 아니면 관리자 세션이 없을 때 로그인으로 보내고 false. */
export function requireReadWeb(ctx) {
  return ctx.publicRead || requireAdminWeb(ctx);
}

/** 관리자 세션이 없으면 로그인으로 보내고 false. */
export function requireAdminWeb(ctx) {
  if (isAdmin(ctx)) return true;
  redirect(ctx.res, loginHref(ctx));
  return false;
}

const MAX_NEXT = 2000;

/**
 * 로그인한 뒤 갈 곳. 브라우저처럼 URL 로 해석해 이 서버(PUBLIC_URL)의 주소일 때만 받고, 해석한 경로, 쿼리, 해시로 다시 만든다.
 * 받은 글자는 그대로 쓰지 않는다. 다른 주소이거나 읽을 수 없거나 너무 길면 홈.
 * @param {unknown} next
 * @param {URL} publicUrl
 */
export function safeNext(next, publicUrl) {
  if (typeof next !== 'string' || next.length > MAX_NEXT) return '/';
  const parse = v => (URL.canParse(v, publicUrl.origin) ? new URL(v, publicUrl.origin) : null);
  const url = parse(next);
  if (url?.origin !== publicUrl.origin) return '/';
  const to = url.pathname + url.search + url.hash;
  // 정리한 경로가 // 로 시작하면 다른 서버의 주소로 읽힌다. 만든 값도 해석해, 이 서버의 같은 곳일 때만 쓴다.
  const again = parse(to);
  return to.length <= MAX_NEXT && again?.origin === publicUrl.origin && again.pathname === url.pathname ? to : '/';
}

/** PUBLIC_URL 과 다른 주소로 들어왔을 때의 안내. 거기서는 로그인할 수 없다. */
export function hostHint(ctx) {
  const host = ctx.req.headers.host ?? '';
  const expected = ctx.config.publicUrl;
  return host && host !== expected.host ? t('web.hostMismatch', { host, expected: expected.origin }) : null;
}

/** /login, /logout 을 등록한다. 로그인 요청은 화면이 `/api/auth/*` 로 바로 보낸다. */
export function registerAuth(router) {
  router.add('GET', '/login', async ctx => {
    const next = safeNext(ctx.url.searchParams.get('next'), ctx.config.publicUrl);
    if (isAdmin(ctx)) {
      redirect(ctx.res, next);
      return;
    }
    // 쓰던 서버에 계정이 아직 없으면 먼저 만든다.
    if ((await ctx.login.publicConfig()).auth.setup?.required) {
      redirect(ctx.res, `/setup?next=${encodeURIComponent(next)}`);
      return;
    }
    sendUi(ctx, 200, { screen: 'login', title: t('web.login'), prefix: ACCOUNT_TEXTS, props: { next, hostHint: hostHint(ctx), home: ctx.publicRead } });
  });

  // 머리글의 단추는 스크립트가 없어도 듣는 폼이다.
  router.add('POST', '/logout', async ctx => {
    checkOrigin(ctx);
    const { cookies } = await ctx.login.routes.find(r => r.path === '/api/auth/sign-out').handle(ctx.request);
    redirect(ctx.res, '/', { 'Set-Cookie': cookies });
  });
}
