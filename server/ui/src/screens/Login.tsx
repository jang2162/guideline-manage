import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Alert, Button, Field, Link, TextInput } from '@develma/ui';
import { useSignIn, type AuthClient, type AuthError, type AuthPageConfig } from '@sillplate/auth/react';
import { AccountPage } from '../account/AccountPage.tsx';
import { EnrollPage } from '../account/Enrollment.tsx';
import { OrDivider, SecretField } from '../account/fields.tsx';
import { RecoveryCodes } from '../account/RecoveryCodes.tsx';
import { SecondStep } from '../account/SecondStep.tsx';
import { Bare } from '../Bare.tsx';
import { useT } from '../i18n.tsx';

/** 복구를 마치고 왔으면 누구의 비밀번호를 바꿨는지. 주소에 실으면 로그와 기록에 남는다. */
export const RECOVERED = 'guideline.recovered';

type Props = { next: string; hostHint: string | null; /** 로그인 없이 볼 수 있는 서버인가. 아니면 목록은 다시 이 화면으로 온다 */ home: boolean };

/** 계정으로 로그인한다. 아직 계정이 없는 서버면 서버가 `/setup` 으로 보낸다. */
export function Login(props: Props) {
  const t = useT();
  const links = <div className="chips">{props.home && <Link size="sm" href="/">{t('web.backHome')}</Link>}<Link size="sm" href="/usage">{t('web.firstTime.link')}</Link></div>;
  return <AccountPage title={t('web.login')} hostHint={props.hostHint} links={links}>{(config, client) => <LoginSteps {...props} links={links} config={config} client={client} />}</AccountPage>;
}

function LoginSteps({ next, hostHint, links, config, client }: Props & { links: ReactNode; config: AuthPageConfig; client: AuthClient }) {
  const t = useT();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [recovered, setRecovered] = useState(false);
  useEffect(() => {
    const username = sessionStorage.getItem(RECOVERED);
    if (username === null) return;
    sessionStorage.removeItem(RECOVERED);
    setLogin(username);
    setRecovered(true);
  }, []);
  const enter = () => window.location.assign(next);
  const signIn = useSignIn({ client, onDone: enter });
  const { step, error } = signIn;
  const startOver = (reason?: AuthError) => {
    setPassword('');
    signIn.startOver(reason);
  };

  if (step === 'enroll') return <EnrollPage client={client} methods={signIn.enrollable} onDone={enter} onExpired={startOver} onLeave={() => startOver()} />;
  // 마지막 복구 코드를 썼거나, 패스키만 등록한 뒤에 서버가 2단계 인증을 필수로 바꿨다.
  if (step === 'recovery_codes') return <Bare title={t('web.auth.codes.title')}><RecoveryCodes codes={signIn.recoveryCodes} /><Button onClick={signIn.finish}>{t('web.auth.done')}</Button></Bare>;
  if (step === 'second_factor' || step === 'recovery_code') return <Bare title={t('web.auth.second.title')}><SecondStep signIn={{ ...signIn, startOver }} /></Bare>;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void signIn.submitPassword({ login, password });
  };
  return (
    <Bare title={t('web.login')}>
      {hostHint && <Alert color="warn">{hostHint}</Alert>}
      <form noValidate className="stack" onSubmit={submit}>
        {recovered && !error && <Alert color="success" live="polite">{t('web.auth.login.recovered')}</Alert>}
        <Field label={t('web.auth.login.name')}>
          <TextInput name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} value={login} onChange={e => setLogin(e.target.value)} />
        </Field>
        <SecretField label={t('web.auth.password')} description={t('web.auth.login.forgot')} autoComplete="current-password" value={password} onChange={setPassword} />
        {/* 사용자 이름이 틀렸는지 비밀번호가 틀렸는지 서버가 알려 주지 않으므로 한 칸의 오류로 붙이지 않는다. */}
        {error && <Alert color="danger" live="assertive">{error.message}</Alert>}
        <Button type="submit" loading={signIn.busy}>{t('web.login')}</Button>
        {/* 이 서버에 패스키를 등록한 사람이 있을 때만 온다. */}
        {config.methods.includes('passkey') && client.supportsPasskeys() && (
          <><OrDivider /><Button color="neutral" loading={signIn.busy} onClick={() => void signIn.signInWithPasskey()}>{t('web.auth.login.passkey')}</Button></>
        )}
      </form>
      {links}
    </Bare>
  );
}
