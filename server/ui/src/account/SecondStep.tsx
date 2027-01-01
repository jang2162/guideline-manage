import { useState, type FormEvent } from 'react';
import { Alert, Button } from '@develma/ui';
import type { SignInState } from '@sillplate/auth/react';
import { useT } from '../i18n.tsx';
import { CodeField, OrDivider, RecoveryCodeField } from './fields.tsx';

/** 비밀번호를 맞힌 뒤의 둘째 단계. 켜 둔 수단만 보인다. */
export function SecondStep({ signIn }: { signIn: SignInState }) {
  const t = useT();
  const { step, methods, busy, error } = signIn;
  const [code, setCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [missing, setMissing] = useState(false);
  const has = (method: (typeof methods)[number]) => methods.includes(method);

  const show = (next: 'second_factor' | 'recovery_code') => {
    setMissing(false);
    signIn.show(next);
  };
  // 코드 칸에 붙일 오류와 그 밖의 오류(연결, 시도 횟수, 패스키)를 나눈다.
  const wrong = error?.kind === 'second_factor_invalid' ? error.message : undefined;
  const other = error && wrong === undefined && <Alert color="danger" live="assertive">{error.message}</Alert>;
  const passkey = (primary: boolean) => <Button color={primary ? 'primary' : 'neutral'} loading={busy} onClick={() => void signIn.signInWithPasskey()}>{t('web.auth.login.passkey')}</Button>;
  const plain = (label: string, onClick: () => void) => <Button color="neutral" buttonStyle="plain" onClick={onClick}>{label}</Button>;
  const leave = plain(t('web.auth.login.other'), () => signIn.startOver());

  // 기기를 쓸 수 없고 복구 코드도 다 썼다. 서버의 주소를 바꾸면 이렇게 된다.
  if (methods.length === 0) return <><Alert color="warn" live="polite">{t('web.auth.second.none')}</Alert>{leave}</>;

  if (step === 'recovery_code' || (!has('totp') && !has('passkey'))) {
    const submit = (e: FormEvent) => {
      e.preventDefault();
      setMissing(recoveryCode.trim() === '');
      if (recoveryCode.trim() !== '') void signIn.submitRecoveryCode(recoveryCode);
    };
    return (
      <form noValidate className="stack" onSubmit={submit}>
        <RecoveryCodeField value={recoveryCode} onChange={setRecoveryCode} error={missing ? t('web.auth.second.recoveryMissing') : wrong} />
        {other}
        <Button type="submit" loading={busy}>{t('web.login')}</Button>
        {has('totp') ? plain(t('web.auth.second.useCode'), () => show('second_factor')) : has('passkey') ? plain(t('web.auth.login.passkey'), () => show('second_factor')) : leave}
      </form>
    );
  }

  const recovery = has('recovery_code') && plain(t('web.auth.second.useRecovery'), () => show('recovery_code'));
  if (!has('totp')) return <>{other}{passkey(true)}{recovery}</>;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const short = code.replace(/\s/g, '').length < 6;
    setMissing(short);
    if (!short) void signIn.submitCode(code);
  };
  return (
    <form noValidate className="stack" onSubmit={submit}>
      <CodeField label={t('web.auth.second.code')} value={code} onChange={setCode} error={missing ? t('web.auth.second.codeMissing') : wrong} />
      {other}
      <Button type="submit" loading={busy}>{t('web.login')}</Button>
      {has('passkey') && <><OrDivider />{passkey(false)}</>}
      {recovery}
    </form>
  );
}
