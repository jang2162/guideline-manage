import type { ReactNode } from 'react';
import { Alert, Button, Text } from '@develma/ui';
import { useAuthConfig, type AuthClient, type AuthPageConfig } from '@sillplate/auth/react';
import { Bare } from '../Bare.tsx';
import { useT } from '../i18n.tsx';
import { useAuthClient } from './client.tsx';

/**
 * 로그인하기 전의 화면. 서버의 설정을 받은 뒤에 칸을 그린다.
 * http 로 열렸는데 공개 주소가 https 면 그 전에 옮긴다. 비밀번호나 키를 칠 칸을 먼저 보이지 않는다.
 */
export function AccountPage({ title, hostHint, links, children }: { title: string; hostHint: string | null; /** 칸을 그리기 전에도 둘 링크. 스크립트가 꺼진 브라우저에서도 돌아갈 수 있다 */ links?: ReactNode; children: (config: AuthPageConfig, client: AuthClient) => ReactNode }) {
  const t = useT();
  const client = useAuthClient();
  const page = useAuthConfig({ client });
  if (page.status === 'ready') return children(page.config, client);
  return (
    <Bare title={title}>
      {hostHint && <Alert color="warn">{hostHint}</Alert>}
      <noscript><p className="note">{t('web.auth.noScript')}</p></noscript>
      {page.status === 'loading' && <Text as="p" color="muted" className="needs-script">{t('web.auth.loading')}</Text>}
      {page.status === 'failed' && <><Alert color="danger" live="assertive">{page.error.message}</Alert><Button color="neutral" onClick={page.retry}>{t('web.auth.retry')}</Button></>}
      {links}
    </Bare>
  );
}
