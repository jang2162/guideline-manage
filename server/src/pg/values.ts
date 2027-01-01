import { createHash, timingSafeEqual } from 'node:crypto'

export const sha256 = (buf: Uint8Array): string => createHash('sha256').update(buf).digest('hex')

/** 길이가 달라도 같은 시간에 비교한다(두 값의 해시를 비교). */
export function safeEqual(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => createHash('sha256').update(v).digest()) as [Buffer, Buffer]
  return timingSafeEqual(x, y)
}

const MAX_ID = 0x7fffffff
/** 번호로 쓸 수 있는 수인가. 큰 수를 그대로 물으면 PostgreSQL 이 오류를 내고, 없는 번호가 404 가 아니라 500 이 된다. */
export const isId = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MAX_ID
/** 이 번호보다 작은 것. 큰 수는 끝까지를 뜻한다. */
export const below = (n: number): number => Math.min(n, MAX_ID)

/** PostgreSQL 의 글자에는 NUL 을 담을 수 없다. */
export const hasNul = (s: string): boolean => s.includes('\0')

export const iso = (d: Date): string => d.toISOString()
export const isoOrNull = (d: Date | null): string | null => d?.toISOString() ?? null
