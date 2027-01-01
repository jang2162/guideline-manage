import { useMemo } from 'react';
import { createAuthClient, type AuthClient, type AuthErrorKind } from '@sillplate/auth/react';
import { useT } from '../i18n.tsx';

const ERRORS = [
  'offline', 'setup_key_invalid', 'setup_key_expired', 'previous_token_invalid', 'setup_completed', 'recovery_key_invalid', 'invalid_credentials', 'second_factor_invalid', 'sign_in_expired',
  'passkey_invalid', 'passkey_cancelled', 'passkey_unavailable', 'passkey_taken', 'setup_expired', 'confirmation_required', 'last_second_factor', 'unauthenticated', 'validation_failed',
  'too_many_attempts', 'https_required', 'cross_origin', 'unavailable', 'unexpected',
] as const satisfies AuthErrorKind[];
// 종류가 늘면 여기서 걸린다. 빠뜨리면 영어 서버에 한국어 오류가 보인다.
type Missing = Exclude<AuthErrorKind, (typeof ERRORS)[number]>;
const complete: [Missing] extends [never] ? true : Missing = true;
void complete;

/** 로그인, 첫 설정, 복구, 보안 설정의 요청. 오류는 서버 언어의 글로 온다. */
export function useAuthClient(): AuthClient {
  const t = useT();
  // 문구는 페이지에 실려 와 바뀌지 않는다.
  return useMemo(() => createAuthClient({ messages: Object.fromEntries(ERRORS.map(kind => [kind, t(`web.auth.error.${kind}`)])) }), []);
}

/** 로그인이 끊겼다. 로그인한 뒤 지금 화면으로 돌아온다. */
export function toLogin(): void {
  const { pathname, search } = window.location;
  window.location.assign(`/login?next=${encodeURIComponent(pathname + search)}`);
}
