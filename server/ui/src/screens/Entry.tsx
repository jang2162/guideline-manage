import { Alert, Button, Field, Link, PasswordInput, Text } from '@develma/ui';
import { Bare } from '../Bare.tsx';
import { useT } from '../i18n.tsx';
import { ErrorAlert, PostForm, type Hidden } from '../parts.tsx';

/** 관리자 로그인. hostHint 는 PUBLIC_URL 과 다른 주소로 들어왔을 때의 안내다. */
export function Login({ next, error, hostHint, home }: { next: string; error: string | null; hostHint: string | null; /** 로그인 없이 볼 수 있는 서버인가. 아니면 목록은 다시 이 화면으로 온다 */ home: boolean }) {
  const t = useT();
  return (
    <Bare title={t('web.login')}>
      {hostHint && <Alert color="warn">{hostHint}</Alert>}
      {error && <ErrorAlert>{error}</ErrorAlert>}
      <PostForm action="/login" hidden={{ next }} className="form">
        <Field label={t('web.adminToken')} isRequired>
          <PasswordInput name="token" autoComplete="current-password" required autoFocus showLabel={t('web.password.show')} hideLabel={t('web.password.hide')} />
        </Field>
        <Button type="submit">{t('web.login')}</Button>
      </PostForm>
      <div className="chips">{home && <Link size="sm" href="/">{t('web.backHome')}</Link>}<Link size="sm" href="/usage">{t('web.firstTime.link')}</Link></div>
    </Bare>
  );
}

/** CLI 에 토큰을 내줄지 묻는다. */
export function CliLogin({ name, hidden }: { name: string; hidden: Hidden }) {
  const t = useT();
  return (
    <Bare title={t('web.cli.title')}>
      <Text as="p">{t('web.cli.ask', { name: name || t('web.cli.noName') })}</Text>
      <PostForm action="/cli/login" hidden={hidden} className="form"><Button type="submit">{t('web.issue')}</Button></PostForm>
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
