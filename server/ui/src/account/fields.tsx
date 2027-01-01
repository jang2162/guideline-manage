import { CopyField, Divider, Field, PasswordInput, PinInput, TextInput } from '@develma/ui';
import { useT } from '../i18n.tsx';

type Props = { value: string; onChange: (value: string) => void; error?: string };
const invalid = (error: string | undefined) => ({ isInvalid: error !== undefined, errorMessage: error && <span role="alert">{error}</span> });

export function UsernameField({ value, onChange, error }: Props) {
  const t = useT();
  return (
    <Field label={t('web.auth.username')} description={t('web.auth.usernameHint')} {...invalid(error)}>
      <TextInput name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} value={value} onChange={e => onChange(e.target.value)} />
    </Field>
  );
}

/** 글 한 줄을 받는 칸: 조직 이름, 키, 복구 코드. */
export function LineField({ label, description, placeholder, upper, autoFocus, autoComplete = 'off', value, onChange, error }: Props & { label: string; description?: string; placeholder?: string; /** 대문자로 치게 돕는다 */ upper?: boolean; autoFocus?: boolean; autoComplete?: string }) {
  return (
    <Field label={label} description={description} {...invalid(error)}>
      <TextInput autoComplete={autoComplete} autoCapitalize={upper ? 'characters' : undefined} autoFocus={autoFocus} spellCheck={upper ? false : undefined} placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)} />
    </Field>
  );
}

/** 새로 정하는 비밀번호. */
export function NewPasswordField({ label, value, onChange, error }: Props & { label: string }) {
  const t = useT();
  return (
    <Field label={label} description={t('web.auth.passwordHint')} {...invalid(error)}>
      <PasswordInput name="new-password" autoComplete="new-password" value={value} onChange={e => onChange(e.target.value)} showLabel={t('web.auth.showSecret')} hideLabel={t('web.auth.hideSecret')} />
    </Field>
  );
}

/** 지금의 비밀번호, 옛 관리자 토큰처럼 이미 있는 비밀값. */
export function SecretField({ label, description, autoComplete = 'off', autoFocus, value, onChange, error }: Props & { label: string; description?: string; autoComplete?: string; autoFocus?: boolean }) {
  const t = useT();
  return (
    <Field label={label} description={description} {...invalid(error)}>
      <PasswordInput autoComplete={autoComplete} autoFocus={autoFocus} value={value} onChange={e => onChange(e.target.value)} showLabel={t('web.auth.showSecret')} hideLabel={t('web.auth.hideSecret')} />
    </Field>
  );
}

/** 인증 앱의 6자리 코드. */
export function CodeField({ label, value, onChange, error, autoFocus = true }: Props & { label: string; autoFocus?: boolean }) {
  const t = useT();
  return (
    <Field label={label} {...invalid(error)}>
      <PinInput length={6} value={value} onChange={onChange} autoFocus={autoFocus} cellLabel={i => t('web.auth.digit', { n: i + 1 })} />
    </Field>
  );
}

export function RecoveryCodeField({ autoFocus = true, ...props }: Props & { autoFocus?: boolean }) {
  const t = useT();
  return <LineField {...props} label={t('web.auth.second.recovery')} description={t('web.auth.second.recoveryHint')} placeholder="XXXXX-XXXXX-XXXXX" upper autoFocus={autoFocus} />;
}

/** 복사할 수 있는 값. label 을 보이지 않아도 낭독기는 읽는다. */
export function CopyLine({ label, value, showLabel = false }: { label: string; value: string; showLabel?: boolean }) {
  const t = useT();
  const field = <CopyField aria-label={showLabel ? undefined : label} value={value} className="mono" copyLabel={t('web.tokens.copy')} copiedLabel={t('web.client.copied')} failedLabel={t('web.client.copyFailed')} />;
  return showLabel ? <Field label={label}>{field}</Field> : field;
}

/** 「또는」 을 가운데 둔 선. 위아래가 같은 일을 하는 다른 방법이다. */
export function OrDivider() {
  const t = useT();
  return <div className="or"><Divider />{t('web.auth.or')}<Divider /></div>;
}
