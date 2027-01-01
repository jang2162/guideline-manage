import { useEffect, useId, useState, type ReactNode } from 'react';
import { Alert, Button, Dialog, Text } from '@develma/ui';
import { useAuthRequest, type AuthClient, type ConfirmationState, type SecurityOverview } from '@sillplate/auth/react';
import { useT } from '../i18n.tsx';
import { toLogin } from './client.tsx';
import { CodeField, NewPasswordField, RecoveryCodeField, SecretField } from './fields.tsx';

/** 칸을 채워 보내는 창. 보내는 동안에는 닫히지 않는다. */
function FormDialog({ title, submitLabel, busy, error, onClose, onSubmit, children }: { title: string; submitLabel: string; busy: boolean; error?: string; onClose: () => void; onSubmit: () => void; children: ReactNode }) {
  const t = useT();
  const id = useId();
  return (
    <Dialog
      isOpen isDismissable={!busy} title={title} onOpenChange={open => { if (!open) onClose(); }}
      footer={<><Button color="neutral" disabled={busy} onClick={onClose}>{t('web.cancel')}</Button><Button type="submit" form={id} loading={busy}>{submitLabel}</Button></>}
    >
      <form id={id} noValidate className="stack" onSubmit={e => { e.preventDefault(); onSubmit(); }}>
        {children}
        {error && <Alert color="danger" live="assertive">{error}</Alert>}
      </form>
    </Dialog>
  );
}

/** 로그인한 사람의 비밀번호를 바꾼다. 다른 브라우저의 로그인은 모두 끊긴다. */
export function ChangePassword({ client, username, onClose }: { client: AuthClient; username: string; onClose: () => void }) {
  const t = useT();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [done, setDone] = useState(false);
  const { error, busy, submit } = useAuthRequest(client.changePassword, () => setDone(true));
  // 그사이 로그인이 끊겼으면 여기서 할 수 있는 일이 없다.
  useEffect(() => { if (error?.kind === 'unauthenticated') toLogin(); }, [error]);
  if (done) {
    return (
      <Dialog isOpen isDismissable title={t('web.auth.changePassword')} onOpenChange={onClose} footer={<Button color="neutral" onClick={onClose}>{t('web.auth.ok')}</Button>}>
        <Alert color="success" live="polite">{t('web.auth.passwordChanged')}</Alert>
      </Dialog>
    );
  }
  const wrong = error?.kind === 'invalid_credentials';
  const ofNew = error?.fields.newPassword;
  return (
    <FormDialog title={t('web.auth.changePassword')} submitLabel={t('web.auth.change')} busy={busy} error={error && !wrong && ofNew === undefined ? error.message : undefined} onClose={onClose} onSubmit={() => void submit({ currentPassword, newPassword })}>
      <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
      <SecretField label={t('web.auth.currentPassword')} autoComplete="current-password" autoFocus value={currentPassword} onChange={setCurrentPassword} error={wrong ? t('web.auth.currentPasswordWrong') : undefined} />
      <NewPasswordField label={t('web.auth.newPassword')} value={newPassword} onChange={setNewPassword} error={ofNew} />
    </FormDialog>
  );
}

/** 비밀번호만(2단계 인증을 켜지 않은 계정), 비밀번호와 코드, 비밀번호와 복구 코드, 패스키. */
type Way = 'password' | 'totp' | 'recovery' | 'passkey';
const SWITCH: Record<Way, string> = { password: 'web.auth.confirm.usePassword', totp: 'web.auth.confirm.useCode', recovery: 'web.auth.confirm.useRecovery', passkey: 'web.auth.confirm.usePasskey' };

/** 이 사람이 지금 쓸 수 있는 방법. 앞의 것을 먼저 보인다. */
function waysOf(client: AuthClient, overview: SecurityOverview): Way[] {
  const passkey: Way[] = overview.passkeys.length > 0 && client.supportsPasskeys() ? ['passkey'] : [];
  if (!overview.enabled) return ['password', ...passkey];
  return [...(overview.totp ? (['totp'] as const) : []), ...passkey, ...(overview.recoveryCodesLeft > 0 ? (['recovery'] as const) : [])];
}

/** 보안 설정을 바꾸기 전의 본인 확인. 로그인한 지 10분이 지났을 때만 나온다. */
export function ConfirmIdentity({ client, confirmation, overview }: { client: AuthClient; confirmation: ConfirmationState; overview: SecurityOverview }) {
  const t = useT();
  const ways = waysOf(client, overview);
  const [way, setWay] = useState<Way>(ways[0] ?? 'password');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  // 비밀번호부터 채운다. 창이 열린 채로 방법만 바꿨으면 누른 단추가 사라지므로 새로 나온 칸으로 간다.
  const [switched, setSwitched] = useState(false);
  const { busy, error, cancel } = confirmation;
  const others = ways.filter(w => w !== way);
  const switches = others.length > 0 && (
    <div className="chips">
      {others.map(other => <Button key={other} size="sm" color="neutral" buttonStyle="plain" onClick={() => { setSwitched(way !== 'passkey'); setWay(other); }}>{t(SWITCH[other])}</Button>)}
    </div>
  );
  if (way === 'passkey') {
    return (
      <Dialog
        isOpen isDismissable title={t('web.auth.confirm.title')} onOpenChange={open => { if (!open) cancel(); }}
        footer={<><Button color="neutral" onClick={cancel}>{t('web.cancel')}</Button><Button loading={busy} onClick={() => void confirmation.submitPasskey()}>{t('web.auth.confirm.passkey')}</Button></>}
      >
        <div className="stack">
          <Text as="p">{t('web.auth.passkey.confirmHint')}</Text>
          {error && <Alert color="danger" live="assertive">{error.message}</Alert>}
          {switches}
        </div>
      </Dialog>
    );
  }
  const wrongPassword = error?.kind === 'invalid_credentials' ? t('web.auth.currentPasswordWrong') : undefined;
  const wrongCode = error?.kind === 'second_factor_invalid' ? error.message : undefined;
  const submit = () => void confirmation.submit({ password, ...(way === 'totp' ? { code } : way === 'recovery' ? { recoveryCode } : {}) });
  return (
    <FormDialog title={t('web.auth.confirm.title')} submitLabel={t('web.auth.ok')} busy={busy} error={error && !wrongPassword && !wrongCode ? error.message : undefined} onClose={cancel} onSubmit={submit}>
      <SecretField label={t('web.auth.password')} autoComplete="current-password" autoFocus value={password} onChange={setPassword} error={wrongPassword} />
      {way === 'totp' && <CodeField label={t('web.auth.second.code')} value={code} onChange={setCode} error={wrongCode} autoFocus={switched} />}
      {way === 'recovery' && <RecoveryCodeField value={recoveryCode} onChange={setRecoveryCode} error={wrongCode} autoFocus={switched} />}
      {switches}
    </FormDialog>
  );
}
