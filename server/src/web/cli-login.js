import crypto from 'node:crypto';
import { HttpError, readForm, readJson, redirect, sendJson } from '../http.js';
import { deviceName } from '../cli-login.ts';
import { checkOrigin, isAdmin, requireAdminWeb } from './auth.js';
import { sendUi } from './ui.js';
import { t } from '../../../cli/src/i18n.js';

const B64URL = /^[A-Za-z0-9_-]{16,128}$/;

/** 발급 토큰 이름. 토큰 이름 규칙(영문·숫자·._-, 64자)에 맞춘다. */
export function tokenName(host) {
  const base = String(host ?? '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 40) || 'host';
  return `cli-${base}-${crypto.randomBytes(3).toString('hex')}`;
}

/** 요청한 쪽이 보낸 값. 콜백은 이 기기(127.0.0.1·localhost)의 http 만 받는다. */
function cliRequest(get) {
  let callback;
  try {
    callback = new URL(get('callback') ?? '');
  } catch {
    throw new HttpError(400, t('web.cli.badCallback'));
  }
  if (callback.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(callback.hostname)) {
    throw new HttpError(400, t('web.cli.callbackLocal'));
  }
  const state = get('state') ?? '';
  const challenge = get('challenge') ?? '';
  if (!B64URL.test(state) || !B64URL.test(challenge)) throw new HttpError(400, t('web.cli.badState'));
  return { callback: callback.href, state, challenge, name: deviceName(get('name')) };
}

/**
 * CLI 로그인의 승인. 로그인한 계정만 한다.
 *
 * 0.36 부터의 CLI 는 먼저 `/api/v1/cli/logins` 로 요청을 만들고, 받은 확인 코드를 터미널에 낸다. 승인 화면은 같은 코드를 서버의 기억에서 꺼내 보인다.
 * 그 전의 CLI 는 요청을 만들지 않고 값을 모두 주소에 싣는다. 견줄 코드가 없어, 직접 실행했는지 확인하라고 알린다.
 */
export function registerCliLogin(router, { cliLogins, loginRequests }) {
  const gone = () => new HttpError(404, t('web.cli.gone'));

  router.add('POST', '/api/v1/cli/logins', async ctx => {
    const wait = loginRequests.blockedFor(ctx.ip);
    if (wait > 0) throw new HttpError(429, t('common.tooManyTries', { minutes: Math.ceil(wait / 60000) }), { 'Retry-After': String(Math.ceil(wait / 1000)) });
    loginRequests.add(ctx.ip, 0);
    const body = await readJson(ctx.req);
    const text = k => (typeof body?.[k] === 'string' ? body[k] : null);
    const { id, code, expiresAt } = cliLogins.open(cliRequest(text));
    sendJson(ctx.res, 201, { id, code, url: new URL(`/cli/login?request=${id}`, ctx.config.publicUrl).href, expiresAt }, { 'Cache-Control': 'no-store' });
  });

  router.add('GET', '/cli/login', ctx => {
    if (!requireAdminWeb(ctx)) return;
    // 0.35 까지의 관리자 토큰으로는 승인하지 못한다. 누가 승인했는지가 없다.
    if (!ctx.auth.user) throw new HttpError(403, t('web.cli.needAdmin'));
    const query = ctx.url.searchParams;
    const id = query.get('request');
    const asked = id === null ? cliRequest(k => query.get(k)) : cliLogins.find(id);
    if (!asked) throw gone();
    const { callback, state, challenge, name } = asked;
    sendUi(ctx, 200, {
      screen: 'cliLogin', title: t('web.cli.title'),
      props: { name, code: asked.code ?? null, account: ctx.auth.user.username, hidden: id === null ? { callback, state, challenge, name } : { request: id } },
    });
  });

  router.add('POST', '/cli/login', async ctx => {
    checkOrigin(ctx);
    if (!isAdmin(ctx) || !ctx.auth.user) throw new HttpError(403, t('web.cli.needAdmin'));
    const form = await readForm(ctx.req);
    const id = form.get('request');
    const asked = id === null ? cliRequest(k => form.get(k)) : cliLogins.close(id);
    if (!asked) throw gone();
    const back = new URL(asked.callback);
    if (form.get('decision') === 'deny') back.searchParams.set('error', 'denied');
    else back.searchParams.set('code', cliLogins.issue({ challenge: asked.challenge, name: tokenName(asked.name) }));
    back.searchParams.set('state', asked.state);
    redirect(ctx.res, back.href);
  });
}
