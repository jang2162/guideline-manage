import { Alert, Button, Link, List, ListItem, Text } from '@develma/ui';
import { Bare } from '../Bare.tsx';
import { useT } from '../i18n.tsx';
import { PostForm, type Hidden } from '../parts.tsx';

/**
 * CLI 에 토큰을 내줄지 묻는다. 남이 시작한 로그인을 모르고 승인하지 않게, 터미널과 견줄 코드와 무엇을 누구로 승인하는지를 보인다.
 * 기기 이름은 요청한 쪽이 적은 글이다. 방향이 다른 글자가 있어도 옆의 글이 뒤집히지 않게 떼어 놓는다.
 */
export function CliLogin({ name, code, account, hidden }: { name: string; /** 서버가 만든 확인 코드. 0.35 까지의 CLI 면 null */ code: string | null; account: string; hidden: Hidden }) {
  const t = useT();
  const facts = [[t('web.cli.device'), <bdi key="name">{name || t('web.cli.noName')}</bdi>], [t('web.cli.scope'), t('web.cli.scopeRead')], [t('web.cli.account'), account]] as const;
  return (
    <Bare title={t('web.cli.title')}>
      {code
        ? <><Text as="p">{t('web.cli.compare')}</Text><p className="login-code mono" aria-label={t('web.cli.code')}>{code}</p></>
        : <Alert color="warn" title={t('web.cli.noCodeTitle')}>{t('web.cli.noCode')}</Alert>}
      <div className="box"><List divider wrap aria-label={t('web.cli.request')}>{facts.map(([label, value]) => <ListItem key={label} title={<span className="fact"><span>{label}</span><span>{value}</span></span>} />)}</List></div>
      <PostForm action="/cli/login" hidden={hidden} className="halves">
        <Button type="submit" name="decision" value="deny" color="neutral">{t('web.cli.deny')}</Button>
        <Button type="submit" name="decision" value="approve">{t('web.cli.approve')}</Button>
      </PostForm>
      <Text as="p" size="sm" color="muted">{t('web.cli.revokeHint')}</Text>
    </Bare>
  );
}

export function ErrorScreen({ status, message }: { status: number; message: string }) {
  const t = useT();
  return (
    <Bare title={t(status === 404 ? 'web.error.notFound' : 'web.error.title')}>
      <Text as="p" className="note">{message}</Text>
      <Text as="p" size="sm" color="muted">{t('web.error.code', { status })}</Text>
      <p><Link href="/">{t('web.backHome')}</Link></p>
    </Bare>
  );
}
