import crypto from 'node:crypto';
import { sha256 } from './store.js';
import { safeEqual } from './session.js';

/** 폼 수명. 열지 않으면 10분, 연 뒤 ping 이 90초 없으면 만료. 하루 지난 폼은 지운다. */
export const FORM_TIMERS = { notOpenedMs: 10 * 60 * 1000, gapMs: 90 * 1000, keepMs: 24 * 60 * 60 * 1000 };

/**
 * 저장해 두는 폼의 상한. 토큰 없이 만든 폼이 한 몫을 함께 쓰고, 토큰은 저마다, 환경 변수의 관리자 토큰도 따로 한 몫을 갖는다.
 * 그래서 한쪽이 차도 다른 쪽의 새 폼을 막지 않는다. 이미 만든 폼은 어느 때도 막지 않는다.
 */
export const FORM_LIMITS = {
  shared: { pending: 120, bytes: 48 * 1024 * 1024 },
  owned: { pending: 60, bytes: 32 * 1024 * 1024 },
  /** 폼 하나의 결과. */
  selectionBytes: 512 * 1024,
  /** 자리가 모자라면 끝난 지 이만큼 지난 결과부터 지운다. 기다리는 CLI 는 30초 안에 결과를 받아 간다. */
  graceMs: 10 * 60 * 1000,
};

/** 환경 변수의 관리자 토큰으로 만든 폼의 token_id. 발급 토큰의 번호는 1부터다. */
export const ADMIN_OWNER = 0;

/** 자리가 없어 폼을 만들지 못했다. */
export class FormsFullError extends Error {}
/** 폼의 결과가 상한보다 크다. */
export class SelectionTooLargeError extends Error {}

/** 끝난 폼에 남기는 재료: 닫힌 화면의 제목과 부제에 쓰는 것만. */
function closedPayload(payload) {
  const text = v => (typeof v === 'string' ? v.slice(0, 1000) : undefined);
  const p = payload.project ?? {};
  return JSON.stringify({
    mode: text(payload.mode), ...(payload.personal ? { personal: { role: text(payload.personal.role) } } : {}),
    project: { name: text(p.name), path: text(p.path), isNew: p.isNew === true, nested: p.nested === true }, items: [], overrides: [],
  });
}
// 0.33.0 까지는 끝난 폼도 재료를 다 갖고 있었다. 그런 행은 읽지 않고 이것으로 바꾼다.
const EMPTY_PAYLOAD = JSON.stringify({ project: { path: '' }, items: [], overrides: [] });
const CLOSED_MAX = 8 * 1024;

/**
 * 내보내기 폼. 링크 토큰은 해시만 저장한다. 만료는 읽을 때와 sweep 이 기록한다. 끝나면 재료(payload)를 비우고 상태와 결과만 하루 남긴다.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ now?: () => Date, timers?: typeof FORM_TIMERS, limits?: typeof FORM_LIMITS }} [opts]
 */
export function createForms(db, { now = () => new Date(), timers = FORM_TIMERS, limits = FORM_LIMITS } = {}) {
  const q = {
    insert: db.prepare("INSERT INTO forms (id, link_hash, token_id, revision, payload, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)"),
    get: db.prepare('SELECT * FROM forms WHERE id = ?'),
    open: db.prepare("UPDATE forms SET opened_at = COALESCE(opened_at, ?), ping_at = ? WHERE id = ? AND status = 'pending'"),
    ping: db.prepare("UPDATE forms SET ping_at = ? WHERE id = ? AND status = 'pending'"),
    finish: db.prepare("UPDATE forms SET status = ?, selection = ?, payload = ?, finished_at = ? WHERE id = ? AND status = 'pending'"),
    purge: db.prepare('DELETE FROM forms WHERE created_at < ?'),
    pending: db.prepare("SELECT id, status, created_at, opened_at, ping_at FROM forms WHERE status = 'pending'"),
    slim: db.prepare("UPDATE forms SET payload = ? WHERE status <> 'pending' AND octet_length(payload) > ?"),
    usage: db.prepare(`SELECT COUNT(*) FILTER (WHERE status = 'pending') AS pending,
      COALESCE(SUM(octet_length(payload) + COALESCE(octet_length(selection), 0)), 0) AS bytes FROM forms WHERE token_id IS ?`),
    dropFinished: db.prepare("DELETE FROM forms WHERE token_id IS ? AND status <> 'pending' AND finished_at < ?"),
  };
  const iso = () => now().toISOString();
  const hashOf = link => sha256(Buffer.from(String(link), 'utf8'));

  function expired(row) {
    if (row.status !== 'pending') return false;
    const t = now().getTime();
    if (!row.opened_at) return t - Date.parse(row.created_at) >= timers.notOpenedMs;
    return t - Date.parse(row.ping_at ?? row.opened_at) >= timers.gapMs;
  }

  /** 끝난 것으로 적고 재료를 비운다. @returns {boolean} 이번에 끝냈으면 true */
  function close(id, status, selection) {
    const row = q.get.get(id);
    if (row?.status !== 'pending') return false;
    return q.finish.run(status, selection, closedPayload(JSON.parse(row.payload)), iso(), id).changes > 0;
  }

  /** @returns {object | null} */
  function load(id) {
    let row = q.get.get(id);
    if (!row) return null;
    if (expired(row)) {
      close(id, 'expired', null);
      row = q.get.get(id);
    }
    return {
      id: row.id,
      linkHash: row.link_hash,
      tokenId: row.token_id,
      revision: row.revision,
      payload: JSON.parse(row.payload),
      status: row.status,
      selection: row.selection ? JSON.parse(row.selection) : null,
      createdAt: row.created_at,
      openedAt: row.opened_at,
    };
  }

  const ago = ms => new Date(now().getTime() - ms).toISOString();

  /** 하루 지난 폼을 지우고, 만료된 폼을 닫고, 끝난 폼에 남은 재료를 비운다. */
  function sweep() {
    q.purge.run(ago(timers.keepMs));
    for (const row of q.pending.all()) if (expired(row)) close(row.id, 'expired', null);
    q.slim.run(EMPTY_PAYLOAD, CLOSED_MAX);
  }

  /** 그 몫에 크기가 bytes 인 폼이 들어갈 자리가 있는가. 모자라면 끝난 폼부터 지워 본다. */
  function hasRoom(tokenId, bytes) {
    const max = tokenId === null ? limits.shared : limits.owned;
    if (q.usage.get(tokenId).pending >= max.pending) return false;
    if (q.usage.get(tokenId).bytes + bytes <= max.bytes) return true;
    q.dropFinished.run(tokenId, ago(limits.graceMs));
    return q.usage.get(tokenId).bytes + bytes <= max.bytes;
  }

  return {
    timers,
    /** 자리가 없으면 FormsFullError. */
    create({ tokenId, revision, payload }) {
      sweep();
      const text = JSON.stringify(payload);
      if (!hasRoom(tokenId ?? null, Buffer.byteLength(text))) throw new FormsFullError();
      const id = crypto.randomBytes(9).toString('base64url');
      const link = crypto.randomBytes(24).toString('base64url');
      const createdAt = iso();
      q.insert.run(id, hashOf(link), tokenId ?? null, revision, text, createdAt);
      return { id, link, createdAt };
    },
    load,
    checkLink(id, link) {
      const f = load(id);
      return f && typeof link === 'string' && safeEqual(hashOf(link), f.linkHash) ? f : null;
    },
    open(id) {
      const t = iso();
      q.open.run(t, t, id);
    },
    ping(id) {
      q.ping.run(iso(), id);
    },
    /** 결과가 너무 크면 SelectionTooLargeError. @returns {boolean} 이번에 끝냈으면 true */
    finish(id, status, selection = null) {
      const text = selection === null ? null : JSON.stringify(selection);
      if (text !== null && Buffer.byteLength(text) > limits.selectionBytes) throw new SelectionTooLargeError();
      return close(id, status, text);
    },
    sweep,
  };
}

/**
 * 지금 한 번, 그 뒤 intervalMs 마다 폼을 치운다. 새 폼이 없어도 끝난 폼의 재료가 남지 않게 한다. 실패는 로그만 남긴다.
 * @param {{ sweep: () => Promise<void> }} forms
 * @param {{ intervalMs?: number, log?: (m: string) => void }} [opts]
 * @returns {Promise<() => void>} 멈추는 함수. 첫 치우기가 끝난 뒤에 돌아온다
 */
export async function scheduleSweep(forms, { intervalMs = 60 * 1000, log = console.error } = {}) {
  const run = async () => {
    try {
      await forms.sweep();
    } catch (e) {
      log(`form cleanup failed: ${e.message}`);
    }
  };
  await run();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
