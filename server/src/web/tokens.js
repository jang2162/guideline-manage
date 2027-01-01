import { HttpError, readForm, redirect } from '../http.js';
import { PREVIOUS_ADMIN_TOKEN_ID } from '../accounts/previous-admin-token.ts';
import { TokenError } from '../pg/repo/tokens.ts';
import { checkOrigin, requireAdminWeb } from './auth.js';
import { frameProps, sendUi } from './ui.js';
import { t } from '../../../cli/src/i18n.js';

async function tokensPage(ctx, { status = 200, error = null } = {}) {
  const [rows, previous] = [await ctx.org.tokens.list(), await ctx.previousToken.get()];
  sendUi(ctx, status, {
    screen: 'tokens', title: t('web.tokens'),
    props: { frame: frameProps(ctx, null, 'tokens'), error, previous: previous && { ...previous, expired: Date.parse(previous.expiresAt) <= ctx.now().getTime() }, rows: rows.map(r => ({ id: r.id, name: r.name, scope: r.scope, created: r.createdAt, lastUsed: r.lastUsedAt ?? null, revoked: r.revokedAt ?? null })) },
  });
}

/** 토큰 목록, 발급, 폐기를 등록한다. */
export function registerTokens(router) {
  router.add('GET', '/tokens', async ctx => {
    if (requireAdminWeb(ctx)) await tokensPage(ctx);
  });
  router.add('POST', '/tokens', async ctx => {
    if (!requireAdminWeb(ctx)) return;
    checkOrigin(ctx);
    const form = await readForm(ctx.req);
    let issued;
    try {
      issued = await ctx.org.tokens.issue({ name: (form.get('name') ?? '').trim(), scope: form.get('scope') ?? '' });
    } catch (e) {
      if (e instanceof TokenError) {
        await tokensPage(ctx, { status: 400, error: e.message });
        return;
      }
      throw e;
    }
    sendUi(ctx, 200, { screen: 'tokenIssued', title: t('web.tokens.issued'), props: { frame: frameProps(ctx, null, 'tokens'), token: issued.token } });
  });
  router.add('POST', '/tokens/:id/revoke', async ctx => {
    if (!requireAdminWeb(ctx)) return;
    checkOrigin(ctx);
    if (ctx.params.id === PREVIOUS_ADMIN_TOKEN_ID) await ctx.previousToken.revoke();
    else if (/^\d+$/.test(ctx.params.id)) await ctx.org.tokens.revoke(Number(ctx.params.id));
    else throw new HttpError(404, t('web.tokens.notFound'));
    redirect(ctx.res, '/tokens');
  });
  // 폐기한 토큰만 목록에서 숨긴다. 쓰는 중인 토큰은 먼저 폐기해야 한다(tokens.remove 가 무시한다).
  router.add('POST', '/tokens/:id/delete', async ctx => {
    if (!requireAdminWeb(ctx)) return;
    checkOrigin(ctx);
    if (!/^\d+$/.test(ctx.params.id)) throw new HttpError(404, t('web.tokens.notFound'));
    await ctx.org.tokens.remove(Number(ctx.params.id));
    redirect(ctx.res, '/tokens');
  });
}
