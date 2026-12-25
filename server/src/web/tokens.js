import { HttpError, readForm, redirect } from '../http.js';
import { TokenError } from '../tokens.js';
import { checkOrigin, requireAdminWeb } from './auth.js';
import { frameProps, sendUi } from './ui.js';
import { t } from '../../../cli/src/i18n.js';

const day = iso => (iso ? iso.replace('T', ' ').slice(0, 16) : '');

function tokensPage(ctx, { status = 200, error = null } = {}) {
  const rows = ctx.tokens.list();
  sendUi(ctx, status, {
    screen: 'tokens', title: t('web.tokens'),
    props: { frame: frameProps(ctx, null, 'tokens'), error, rows: rows.map(r => ({ id: r.id, name: r.name, scope: r.scope, created: day(r.createdAt), lastUsed: day(r.lastUsedAt), revoked: r.revokedAt ? day(r.revokedAt) : null })) },
  });
}

/** 토큰 목록, 발급, 폐기를 등록한다. */
export function registerTokens(router) {
  router.add('GET', '/tokens', ctx => {
    if (requireAdminWeb(ctx)) tokensPage(ctx);
  });
  router.add('POST', '/tokens', async ctx => {
    if (!requireAdminWeb(ctx)) return;
    checkOrigin(ctx);
    const form = await readForm(ctx.req);
    let issued;
    try {
      issued = ctx.tokens.issue({ name: (form.get('name') ?? '').trim(), scope: form.get('scope') ?? '' });
    } catch (e) {
      if (e instanceof TokenError) {
        tokensPage(ctx, { status: 400, error: e.message });
        return;
      }
      throw e;
    }
    sendUi(ctx, 200, { screen: 'tokenIssued', title: t('web.tokens.issued'), props: { frame: frameProps(ctx, null, 'tokens'), token: issued.token } });
  });
  router.add('POST', '/tokens/:id/revoke', async ctx => {
    if (!requireAdminWeb(ctx)) return;
    checkOrigin(ctx);
    if (!/^\d+$/.test(ctx.params.id)) throw new HttpError(404, t('web.tokens.notFound'));
    ctx.tokens.revoke(Number(ctx.params.id));
    redirect(ctx.res, '/tokens');
  });
  // 폐기한 토큰만 목록에서 숨긴다. 쓰는 중인 토큰은 먼저 폐기해야 한다(tokens.remove 가 무시한다).
  router.add('POST', '/tokens/:id/delete', async ctx => {
    if (!requireAdminWeb(ctx)) return;
    checkOrigin(ctx);
    if (!/^\d+$/.test(ctx.params.id)) throw new HttpError(404, t('web.tokens.notFound'));
    ctx.tokens.remove(Number(ctx.params.id));
    redirect(ctx.res, '/tokens');
  });
}
