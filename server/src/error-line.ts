import { safeMessage } from '@sillplate/telemetry/error'

/** 사람이 읽는 줄에 싣는 오류의 문구. PostgreSQL 이 행의 값을 문구에 섞는 오류면 종류와 번호만 낸다. */
export function errorLine(e: unknown): string {
  if (!(e instanceof Error)) return `threw a ${typeof e}`
  const { code } = e as { code?: string }
  return safeMessage(e) ?? `${e.name}${code ? ` ${code}` : ''}`
}
