import { errorLine } from './error-line.ts';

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
      log(`form cleanup failed: ${errorLine(e)}`);
    }
  };
  await run();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
