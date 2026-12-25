/** 한 번에 기억하는 열쇠(IP, 토큰)의 수. 넘으면 지난 창부터, 그래도 넘으면 오래된 것부터 잊는다. */
const MAX_KEYS = 10_000;

/** 열쇠마다 창(windowMs) 하나의 값을 둔다. 창이 끝나면 없는 것이 된다. */
function createWindows({ windowMs, now, maxKeys = MAX_KEYS }) {
  const all = new Map();
  const get = key => {
    const w = all.get(key);
    if (w && now() - w.start >= windowMs) {
      all.delete(key);
      return null;
    }
    return w ?? null;
  };
  return {
    get,
    /** 창이 끝날 때까지 남은 ms. */
    left: w => windowMs - (now() - w.start),
    open(key, value) {
      if (all.size >= maxKeys) for (const k of [...all.keys()]) get(k);
      if (all.size >= maxKeys) all.delete(all.keys().next().value);
      all.set(key, { ...value, start: now() });
    },
    delete: key => all.delete(key),
    size: () => all.size,
  };
}

/**
 * IP 별 로그인 실패 횟수. 첫 실패부터 windowMs 안에 max 번 틀리면 그 창이 끝날 때까지 막는다.
 * @param {{ max?: number, windowMs?: number, now?: () => number, maxKeys?: number }} [opts]
 */
export function createLoginLimiter({ max = 5, windowMs = 10 * 60 * 1000, now = Date.now, maxKeys } = {}) {
  const fails = createWindows({ windowMs, now, maxKeys });
  return {
    /** 막혀 있으면 남은 ms, 아니면 0. */
    blockedFor(ip) {
      const f = fails.get(ip);
      return f && f.count >= max ? fails.left(f) : 0;
    },
    fail(ip) {
      const f = fails.get(ip);
      if (f) f.count++;
      else fails.open(ip, { count: 1 });
    },
    reset(ip) {
      fails.delete(ip);
    },
    size: fails.size,
  };
}

/**
 * 만든 쪽(IP 나 토큰)마다 windowMs 안에 만드는 폼의 수와 크기.
 * GUIDELINE_TRUST_PROXY 를 끈 채 프록시 뒤에 두면 모두가 IP 하나로 보인다. 폼 하나는 보통 100KB 가 안 되고 한 사람이 한 번에 한두 개를 만드므로,
 * 수십 명이 그 IP 를 나눠 써도 닿지 않게 넉넉히 잡는다. 저장 공간은 forms.js 의 FORM_LIMITS 가 지킨다.
 * @param {{ max?: number, maxBytes?: number, windowMs?: number, now?: () => number, maxKeys?: number }} [opts]
 */
export function createFormLimiter({ max = 60, maxBytes = 16 * 1024 * 1024, windowMs = 10 * 60 * 1000, now = Date.now, maxKeys } = {}) {
  const made = createWindows({ windowMs, now, maxKeys });
  return {
    /** 크기가 bytes 인 폼을 더 만들 수 없으면 남은 ms, 아니면 0. */
    blockedFor(key, bytes = 0) {
      const m = made.get(key);
      return m && (m.count >= max || m.bytes + bytes > maxBytes) ? made.left(m) : 0;
    },
    add(key, bytes) {
      const m = made.get(key);
      if (m) {
        m.count++;
        m.bytes += bytes;
      } else made.open(key, { count: 1, bytes });
    },
  };
}
