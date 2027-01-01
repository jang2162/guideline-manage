import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Alert, Button, Field, Heading, Radio, RadioGroup, Text } from '@develma/ui';
import { useEnrollment, useSetup, type AuthClient, type AuthPageConfig, type SignInPolicy } from '@sillplate/auth/react';
import { AccountPage } from '../account/AccountPage.tsx';
import { EnrollPage } from '../account/Enrollment.tsx';
import { CopyLine, LineField, NewPasswordField, SecretField, UsernameField } from '../account/fields.tsx';
import { Bare } from '../Bare.tsx';
import { useT } from '../i18n.tsx';

const NEW_KEY = 'docker compose exec server guideline-server setup key';
const SHOW_LOG = 'docker compose logs server';

type Props = {
  next: string; hostHint: string | null;
  /** 0.35 까지 쓰던 서버다. 계정만 만든다. */
  adopted: boolean;
  /** 로그인하지 않은 방문자에게 무엇을 할지. 서버의 환경 변수로 정했으면 그 값이고, 묻지 않는다. 쓰던 서버면 null */
  publicRead: 'ask' | boolean | null;
};

/** 로그의 링크로 여는 첫 설정. 쓰던 서버에서는 「로그인 계정 만들기」다. */
export function Setup(props: Props) {
  const t = useT();
  return <AccountPage title={t(props.adopted ? 'web.auth.adopt.title' : 'web.auth.setup.title')} hostHint={props.hostHint}>{(config, client) => <SetupSteps {...props} config={config} client={client} />}</AccountPage>;
}

const Problem = ({ children }: { children: string }) => <Alert color="danger" live="assertive">{children}</Alert>;
/** 고르는 것과 그 설명. */
const Choice = ({ label, hint }: { label: string; hint: string }) => <span className="choice">{label}<Text size="sm" color="muted">{hint}</Text></span>;

function SetupSteps({ next, hostHint, adopted, publicRead, config, client }: Props & { config: AuthPageConfig; client: AuthClient }) {
  const t = useT();
  const enter = () => window.location.assign(next);
  const toLogin = () => window.location.replace(`/login?next=${encodeURIComponent(next)}`);
  // 비밀번호만 쓰기로 했으면 한 번 권한다. 이미 로그인됐으므로 건너뛰어도 된다.
  const offersPasskey = config.secondFactors.includes('passkey') && client.supportsPasskeys();
  const [offered, setOffered] = useState(false);
  const setup = useSetup({ config, client, onDone: () => (offersPasskey ? setOffered(true) : enter()), onAlreadyDone: toLogin });
  const policies = config.setup?.required ? config.setup.signInPolicies : [];

  // 단계가 바뀌어도 입력한 것이 남게 여기에 둔다.
  const [key, setKey] = useState('');
  const [proof, setProof] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [visitors, setVisitors] = useState<'closed' | 'open'>('closed');
  const [signInPolicy, setSignInPolicy] = useState<SignInPolicy>(policies[0] ?? 'password');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [missing, setMissing] = useState(false);
  // 링크로 왔다가 확인하지 못한 키를 다시 입력하지 않게 한다.
  useEffect(() => { if (setup.rejectedKey) setKey(setup.rejectedKey); }, [setup.rejectedKey]);
  const { step, asksProof, error, busy } = setup;

  if (offered) return <PasskeyOffer client={client} onDone={enter} />;
  if (step === 'enroll') return <EnrollPage client={client} methods={setup.methods} onDone={enter} onExpired={toLogin} />;
  const title = t(adopted ? 'web.auth.adopt.title' : 'web.auth.setup.title');
  const page = (children: ReactNode) => <Bare title={title}>{hostHint && <Alert color="warn">{hostHint}</Alert>}{children}</Bare>;

  if (step === 'checking') return page(<Text as="p" color="muted">{t('web.auth.loading')}</Text>);
  if (step === 'expired') {
    return page(
      <>
        <Alert color="warn" live="polite" title={t('web.auth.setup.expired')}>{t('web.auth.setup.expiredBody')}</Alert>
        <CopyLine label={t('web.auth.setup.newKeyCommand')} value={NEW_KEY} />
      </>,
    );
  }
  if (step === 'key') {
    const wrong = missing ? t('web.auth.setup.keyMissing') : error?.kind === 'setup_key_invalid' ? error.message : undefined;
    const submitKey = (e: FormEvent) => {
      e.preventDefault();
      setMissing(key.trim() === '');
      if (key.trim() !== '') void setup.submitKey(key);
    };
    return page(
      <form noValidate className="stack" onSubmit={submitKey}>
        <LineField label={t('web.auth.setup.key')} description={t('web.auth.setup.keyHint')} placeholder="XXXXX-XXXXX-XXXXX-XXXXX" upper value={key} onChange={setKey} error={wrong} />
        <CopyLine label={t('web.auth.setup.logCommand')} value={SHOW_LOG} />
        {error && wrong === undefined && <Problem>{error.message}</Problem>}
        <Button type="submit" loading={busy}>{t('web.auth.setup.next')}</Button>
      </form>,
    );
  }

  const ofProof = error !== null && ['setup_key_invalid', 'setup_key_expired', 'previous_token_invalid'].includes(error.kind);
  const fields = error?.fields ?? {};
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const noProof = asksProof && proof.trim() === '';
    setMissing(noProof);
    if (!noProof) void setup.submit({ proof, organizationName, signInPolicy, username, password, options: publicRead === 'ask' ? { publicRead: visitors === 'open' } : {} });
  };
  return page(
    <>
      {adopted && <Text as="p" color="muted">{t('web.auth.adopt.intro')}</Text>}
      <form noValidate className="stack" onSubmit={submit}>
        {asksProof && <SecretField label={t('web.auth.adopt.proof')} description={t('web.auth.adopt.proofHint')} value={proof} onChange={setProof} error={missing ? t('web.auth.adopt.proofMissing') : ofProof ? error.message : undefined} />}
        <LineField label={t('web.auth.setup.organization')} autoComplete="organization" value={organizationName} onChange={setOrganizationName} error={fields.organizationName} />
        {publicRead === 'ask' && (
          <Field label={t('web.auth.setup.visitors')}>
            <RadioGroup value={visitors} onChange={value => setVisitors(value as 'closed' | 'open')}>
              <Radio value="closed"><Choice label={t('web.auth.setup.closed')} hint={t('web.auth.setup.closedHint')} /></Radio>
              <Radio value="open"><Choice label={t('web.auth.setup.open')} hint={t('web.auth.setup.openHint')} /></Radio>
            </RadioGroup>
          </Field>
        )}
        {typeof publicRead === 'boolean' && (
          <div className="choice"><Text weight="semibold" size="sm">{t('web.auth.setup.visitors')}</Text><Text as="p">{t(publicRead ? 'web.auth.setup.fixedOpen' : 'web.auth.setup.fixedClosed')}</Text></div>
        )}
        {/* 고를 것이 하나면 묻지 않는다. */}
        {policies.length > 1 && (
          <Field label={t('web.auth.setup.policy')}>
            <RadioGroup value={signInPolicy} onChange={value => setSignInPolicy(value as SignInPolicy)}>
              {policies.map(policy => (
                <Radio key={policy} value={policy}>
                  {policy === 'password' ? t('web.auth.setup.policyPassword') : <Choice label={t('web.auth.setup.policySecond')} hint={t('web.auth.setup.policySecondHint')} />}
                </Radio>
              ))}
            </RadioGroup>
          </Field>
        )}
        <Heading level={2} size="title">{t(adopted ? 'web.auth.adopt.account' : 'web.auth.setup.admin')}</Heading>
        <UsernameField value={username} onChange={setUsername} error={fields.username} />
        <NewPasswordField label={t('web.auth.password')} value={password} onChange={setPassword} error={fields.password} />
        {/* 칸에 붙인 오류는 되풀이하지 않는다. */}
        {error && !ofProof && Object.keys(fields).length === 0 && <Problem>{error.message}</Problem>}
        <Button type="submit" loading={busy}>{t(adopted ? 'web.auth.adopt.submit' : 'web.auth.setup.submit')}</Button>
      </form>
    </>,
  );
}

/** 첫 설정 바로 뒤. 비밀번호로도 계속 로그인할 수 있다. */
function PasskeyOffer({ client, onDone }: { client: AuthClient; onDone: () => void }) {
  const t = useT();
  const enrollment = useEnrollment({ methods: ['passkey'], client, onDone, onExpired: onDone });
  return (
    <Bare title={t('web.auth.passkey.offerTitle')}>
      <Text as="p" color="muted">{t('web.auth.passkey.offer')}</Text>
      {enrollment.error && <Problem>{enrollment.error.message}</Problem>}
      <Button loading={enrollment.busy} onClick={() => void enrollment.addPasskey()}>{t('web.auth.passkey.offerTitle')}</Button>
      <Button color="neutral" buttonStyle="plain" onClick={onDone}>{t('web.auth.later')}</Button>
    </Bare>
  );
}
