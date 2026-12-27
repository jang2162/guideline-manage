import fs from 'node:fs';
import path from 'node:path';
import { errorLine } from './error-line.ts';

const AUTO = /^guideline-\d{8}-\d{6}\.db$/;
const PART = /^guideline-.*\.db\.part$/;

/** UTC 기준 YYYYMMDD-HHmmss. */
export function stamp(date) {
  const iso = date.toISOString();
  return `${iso.slice(0, 10).replaceAll('-', '')}-${iso.slice(11, 19).replaceAll(':', '')}`;
}

/**
 * 자동 백업 하나를 만든다. 같은 이름(같은 초)이 이미 있으면 그대로 둔다.
 * @param {(file: string) => Promise<unknown>} write 데이터를 파일로 낸다. 반쪽 파일을 남기지 않는다
 * @returns {Promise<string>} 백업 파일 경로
 */
export async function backupNow(write, dir, now = new Date()) {
  fs.mkdirSync(dir, { recursive: true });
  // 백업하다 꺼진 서버가 남긴 것.
  for (const n of fs.readdirSync(dir)) if (PART.test(n)) fs.rmSync(path.join(dir, n));
  const file = path.join(dir, `guideline-${stamp(now)}.db`);
  if (!fs.existsSync(file)) await write(file);
  return file;
}

/**
 * 자동 백업이 keep 개를 넘으면 오래된 것부터 지운다. 옮기기 전과 복원 전의 백업은 이름이 달라 건드리지 않는다.
 * @returns {string[]} 지운 파일 이름
 */
export function pruneBackups(dir, keep) {
  const names = fs.readdirSync(dir).filter(n => AUTO.test(n)).sort();
  const removed = names.slice(0, Math.max(0, names.length - keep));
  for (const n of removed) fs.rmSync(path.join(dir, n));
  return removed;
}

/**
 * 지금 한 번, 그 뒤 intervalMs 마다 백업하고 오래된 것을 지운다. 실패는 로그만 남기고 서버는 계속 돈다.
 * @param {(file: string) => Promise<unknown>} write
 * @param {{ intervalMs?: number, now?: () => Date, log?: (m: string) => void }} [opts]
 * @returns {Promise<() => Promise<void>>} 멈추는 함수. 도는 백업이 끝나기를 기다린다. 첫 백업이 끝난 뒤에 돌아온다
 */
export async function scheduleBackups(write, dir, keep, { intervalMs = 24 * 60 * 60 * 1000, now = () => new Date(), log = console.error } = {}) {
  const once = async () => {
    try {
      await backupNow(write, dir, now());
      pruneBackups(dir, keep);
    } catch (e) {
      log(`backup failed: ${errorLine(e)}`);
    }
  };
  let running = once();
  await running;
  const timer = setInterval(() => { running = running.then(once); }, intervalMs);
  timer.unref();
  return async () => {
    clearInterval(timer);
    await running;
  };
}
