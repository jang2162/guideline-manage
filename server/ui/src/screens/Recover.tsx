import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Field, Text, TextInput } from '@develma/ui';
import { useRecovery, type AuthClient } from '@sillplate/auth/react';
import { AccountPage } from '../account/AccountPage.tsx';
import { CopyLine, LineField, NewPasswordField } from '../account/fields.tsx';
import { Bare } from '../Bare.tsx';
import { useT } from '../i18n.tsx';
import { RECOVERED } from './Login.tsx';

const NEW_LINK = 'docker compose exec server guideline-server admin reset-link';

/** 복구 링크로 비밀번호를 새로 정한다. 마치면 로그인 화면으로 간다. */
export function Recover({ hostHint }: { hostHint: string | null }) {
  const t = useT();
  return (
    <AccountPage title={t('web.auth.recover.title')} hostHint={hostHint}>
      {(_, client) => <Bare title={t('web.auth.recover.title')}>{hostHint && <Alert color="warn">{hostHint}</Alert>}<RecoverSteps client={client} /></Bare>}
    </AccountPage>
  );
}

function RecoverSteps({ client }: { client: AuthClient }) {
  const t = useT();
  const recovery = useRecovery({
    client,
    onDone: username => {
      sessionStorage.setItem(RECOVERED, username);
      window.location.replace('/login');
    },
  });
  const [key, setKey] = useState('');
  const [password, setPassword] = useState('');
  useEffect(() => { if (recovery.rejectedKey) setKey(recovery.rejectedKey); }, [recovery.rejectedKey]);
  const { step, username, error, busy } = recovery;
  if (step === 'checking') return <Text as="p" color="muted">{t('web.auth.loading')}</Text>;

  if (step === 'key') {
    const spent = error?.kind === 'recovery_key_invalid';
    const submitKey = (e: FormEvent) => {
      e.preventDefault();
      void recovery.submitKey(key);
    };
    return (
      <form noValidate className="stack" onSubmit={submitKey}>
        {error && <Alert color={spent ? 'warn' : 'danger'} live="assertive">{error.message}</Alert>}
        <LineField label={t('web.auth.recover.key')} description={t('web.auth.recover.keyHint')} placeholder="XXXXX-XXXXX-XXXXX-XXXXX" upper value={key} onChange={setKey} />
        {spent && <CopyLine showLabel label={t('web.auth.recover.command')} value={NEW_LINK} />}
        <Button type="submit" loading={busy}>{t('web.auth.setup.next')}</Button>
      </form>
    );
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void recovery.submit(password);
  };
  return (
    <form noValidate className="stack" onSubmit={submit}>
      {/* 비밀번호 관리자가 어느 계정의 것인지 알게 한다. */}
      <Field label={t('web.auth.username')}><TextInput name="username" autoComplete="username" readOnly value={username} /></Field>
      {recovery.resetsSecondFactor && <Alert color="warn" live="polite">{t('web.auth.recover.resets')}</Alert>}
      <NewPasswordField label={t('web.auth.newPassword')} value={password} onChange={setPassword} error={error?.fields.password} />
      {error && error.fields.password === undefined && <Alert color="danger" live="assertive">{error.message}</Alert>}
      <Button type="submit" loading={busy}>{t('web.auth.changePassword')}</Button>
    </form>
  );
}
