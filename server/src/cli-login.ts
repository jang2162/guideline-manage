import crypto from 'node:crypto'
import { safeEqual } from './pg/values.ts'

export const CODE_TTL_MS = 2 * 60 * 1000
/** CLI 는 3분을 기다린다. 로그인하고 계정을 만드는 사이에 끊기지 않게 조금 더 둔다. */
export const REQUEST_TTL_MS = 5 * 60 * 1000
/** 한 번에 들고 있는 요청과 코드의 수. 로그인하지 않은 쪽도 요청을 만들 수 있어 늘어나는 데 끝이 있어야 한다. */
const MAX_ENTRIES = 1000
/** 헷갈리는 글자(0, 1, I, L, O, U)를 뺐다. 사람이 두 화면을 눈으로 맞춘다. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ'
const MAX_NAME = 40

/** 만료되는 것만 담는 표. 꽉 차면 오래된 것부터 버린다. */
class Expiring<T> {
  readonly #entries = new Map<string, { value: T; expires: number }>()
  readonly #now: () => number
  constructor(now: () => number) {
    this.#now = now
  }

  add(key: string, value: T, ttlMs: number): void {
    for (const [k, v] of this.#entries) if (v.expires <= this.#now() || this.#entries.size >= MAX_ENTRIES) this.#entries.delete(k)
    this.#entries.set(key, { value, expires: this.#now() + ttlMs })
  }

  get(key: unknown): T | null {
    const found = typeof key === 'string' ? this.#entries.get(key) : undefined
    return found && found.expires > this.#now() ? found.value : null
  }

  take(key: unknown): T | null {
    const value = this.get(key)
    this.#entries.delete(key as string)
    return value
  }
}

/**
 * 요청한 쪽이 적은 기기 이름. 믿을 수 없는 글이라 보이지 않는 글자와 글의 방향을 바꾸는 글자를 걷고 자른다.
 * 남겨 두면 「내 노트북」 처럼 보이는 다른 이름을 만들거나 옆의 글을 뒤집을 수 있다.
 */
export function deviceName(raw: unknown): string {
  const visible = String(raw ?? '')
    .normalize('NFC')
    .replace(/[\p{Z}\t\n\r]+/gu, ' ')
    .replace(/[\p{C}\p{Default_Ignorable_Code_Point}\u2800]/gu, '')
  return [...visible.trim()].slice(0, MAX_NAME).join('').trim()
}

/** 승인하면 돌아갈 곳과 PKCE 의 값. */
export type CliRequest = { callback: string; state: string; challenge: string; name: string }
export type PendingRequest = CliRequest & { /** 터미널과 승인 화면에 함께 보이는 값. 서버만 만든다. */ code: string }

/** CLI 로그인. 메모리에만 둔다. 서버가 다시 시작하면 진행 중인 로그인은 사라진다. */
export function createCliLogins({ now = () => Date.now() }: { now?: () => number } = {}) {
  const requests = new Expiring<PendingRequest>(now)
  const codes = new Expiring<{ challenge: string; name: string }>(now)
  const random = () => crypto.randomBytes(24).toString('base64url')
  return {
    /** 승인을 기다리는 요청을 만든다. 승인 화면의 주소에는 id 만 싣는다. 확인 코드를 주소에 실으면 남이 고쳐 보낼 수 있다. */
    open(request: CliRequest): { id: string; code: string; expiresAt: string } {
      const id = random()
      const letters = Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('')
      const code = `${letters.slice(0, 4)}-${letters.slice(4)}`
      requests.add(id, { ...request, code }, REQUEST_TTL_MS)
      return { id, code, expiresAt: new Date(now() + REQUEST_TTL_MS).toISOString() }
    },
    find: (id: unknown) => requests.get(id),
    /** 승인하거나 거부한다. 한 번만 된다. */
    close: (id: unknown) => requests.take(id),
    /** 승인한 뒤 CLI 로 보내는 한 번 쓰는 코드. */
    issue({ challenge, name }: { challenge: string; name: string }): string {
      const code = random()
      codes.add(code, { challenge, name }, CODE_TTL_MS)
      return code
    },
    /** 맞으면 { name }, 아니면 null. 맞든 틀리든 코드는 한 번 쓰면 없어진다. */
    redeem(code: unknown, verifier: unknown): { name: string } | null {
      const found = codes.take(code)
      if (!found || typeof verifier !== 'string') return null
      return safeEqual(crypto.hash('sha256', verifier, 'base64url'), found.challenge) ? { name: found.name } : null
    },
  }
}
