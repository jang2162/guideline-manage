import { redirect } from '../http.js';
import { hostHint, isAdmin, loginHref, safeNext } from './auth.js';
import { frameProps, sendUi } from './ui.js';
import { t } from '../../../cli/src/i18n.js';

/** 눌러야 나오는 문구까지 함께 싣는다. 이 화면들은 단계가 바뀌어도 서버를 거치지 않는다. */
export const ACCOUNT_TEXTS = ['web.auth.', 'web.client.copied', 'web.client.copyFailed', 'web.cancel', 'web.tokens.copy'];

/** 첫 설정, 계정 복구, 계정 보안의 화면. 요청은 화면이 `/api/auth/*` 로 바로 보낸다. */
export function registerAccounts(router) {
  // 키는 주소의 # 뒤에 있어 서버에 오지 않는다.
  router.add('GET', '/setup', async ctx => {
    const { setup } = (await ctx.login.publicConfig()).auth;
    const next = safeNext(ctx.url.searchParams.get('next'), ctx.config.publicUrl);
    if (!setup?.required) {
      redirect(ctx.res, `/login?next=${encodeURIComponent(next)}`);
      return;
    }
    const adopted = setup.previousToken;
    sendUi(ctx, 200, {
      screen: 'setup', title: t(adopted ? 'web.auth.adopt.title' : 'web.auth.setup.title'), prefix: ACCOUNT_TEXTS,
      // 환경 변수로 정한 서버에서는 묻지 않고 알린다. 물어도 답이 듣지 않는다.
      props: { next, adopted, hostHint: hostHint(ctx), publicRead: adopted ? null : ctx.config.publicRead ?? 'ask' },
    });
  });

  router.add('GET', '/recover', ctx => sendUi(ctx, 200, { screen: 'recover', title: t('web.auth.recover.title'), prefix: ACCOUNT_TEXTS, props: { hostHint: hostHint(ctx) } }));

  router.add('GET', '/security', ctx => {
    if (!isAdmin(ctx) || !ctx.auth.user) {
      redirect(ctx.res, loginHref(ctx));
      return;
    }
    sendUi(ctx, 200, { screen: 'security', title: t('web.auth.security.title'), prefix: ACCOUNT_TEXTS, props: { frame: frameProps(ctx, null, 'security') } });
  });
}
