import { useState, type FormEvent } from 'react';
import { Alert, Button, List, ListItem, SystemIcon, Text } from '@develma/ui';
import { useEnrollment, type AuthClient, type AuthError, type EnrollmentState, type FactorMethod, type SessionUser } from '@sillplate/auth/react';
import { Bare } from '../Bare.tsx';
import { useT } from '../i18n.tsx';
import { CodeField, CopyLine } from './fields.tsx';
import { QrCode } from './QrCode.tsx';
import { RecoveryCodes } from './RecoveryCodes.tsx';

/** 2단계 인증이 필수인 서버에서, 등록해야 로그인되는 사람의 화면. 복구 코드를 보일 때까지 이 화면에 있다. */
export function EnrollPage({ client, methods, onDone, onExpired, onLeave }: {
  client: AuthClient; methods: readonly FactorMethod[]; onDone: (user: SessionUser) => void; onExpired: (error: AuthError) => void;
  /** 비밀번호부터 다시. 첫 설정에서는 다른 계정이 없어 주지 않는다. */
  onLeave?: () => void;
}) {
  const t = useT();
  const enrollment = useEnrollment({ methods, client, onDone, onExpired });
  if (enrollment.step === 'recovery_codes') {
    return <Bare title={t('web.auth.codes.title')}><RecoveryCodes codes={enrollment.recoveryCodes} /><Button onClick={enrollment.finish}>{t('web.auth.done')}</Button></Bare>;
  }
  if (enrollment.step === 'totp') return <Bare title={t('web.auth.totp.title')}><TotpForm enrollment={enrollment} /></Bare>;
  const way = (name: 'passkey' | 'totp', start: () => unknown) => enrollment.methods.includes(name) && (
    <ListItem title={t(`web.auth.${name}.name`)} action={<SystemIcon name="chevronRight" />} onClick={() => void start()}>{t(`web.auth.${name}.hint`)}</ListItem>
  );
  return (
    <Bare title={t('web.auth.enroll.title')}>
      <Text as="p" color="muted">{t('web.auth.enroll.required')}</Text>
      <div className="box"><List divider aria-label={t('web.auth.enroll.title')}>{way('passkey', enrollment.addPasskey)}{way('totp', enrollment.startTotp)}</List></div>
      {enrollment.error && <Alert color="danger" live="assertive">{enrollment.error.message}</Alert>}
      {onLeave && <Button color="neutral" buttonStyle="plain" onClick={onLeave}>{t('web.auth.login.other')}</Button>}
    </Bare>
  );
}

/** 네 글자씩 띄운다. 앱에 손으로 옮겨 적기 쉽고, 앱은 띄어쓰기를 무시한다. */
const grouped = (secret: string) => secret.replace(/(.{4})(?=.)/g, '$1 ');

/** 인증 앱에 넣고, 앱에 나온 코드로 확인한다. */
export function TotpForm({ enrollment }: { enrollment: EnrollmentState }) {
  const t = useT();
  const { totp, busy, error } = enrollment;
  const [code, setCode] = useState('');
  const [missing, setMissing] = useState(false);
  const wrong = error?.kind === 'second_factor_invalid' ? error.message : undefined;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const short = code.replace(/\s/g, '').length < 6;
    setMissing(short);
    if (!short) void enrollment.submitCode(code);
  };
  return (
    <form noValidate className="stack" onSubmit={submit}>
      <Text as="p" color="muted">{t('web.auth.totp.scan')}</Text>
      <QrCode text={totp?.uri ?? ''} label={t('web.auth.totp.qr')} />
      <CopyLine showLabel label={t('web.auth.totp.secret')} value={grouped(totp?.secret ?? '')} />
      <CodeField label={t('web.auth.totp.code')} value={code} onChange={setCode} error={missing ? t('web.auth.second.codeMissing') : wrong} />
      {error && wrong === undefined && <Alert color="danger" live="assertive">{error.message}</Alert>}
      <Button type="submit" loading={busy}>{t('web.auth.register')}</Button>
      <Button color="neutral" buttonStyle="plain" onClick={enrollment.back}>{t('web.auth.back')}</Button>
    </form>
  );
}
