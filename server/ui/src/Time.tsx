import { useLive } from './live.ts';

/** 적힌 시간대로 나눈 시각. 시간대를 주지 않으면 이 기기의 것이다. */
export function timeText(iso: string, { seconds = false, timeZone }: { seconds?: boolean; timeZone?: string } = {}) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'shortOffset',
  });
  const p = Object.fromEntries(format.formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  const minute = `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
  const zone = format.resolvedOptions().timeZone;
  return { text: seconds ? `${minute}:${p.second}` : minute, full: `${minute}:${p.second} ${zone === 'UTC' ? zone : `${p.timeZoneName} (${zone})`}` };
}

/**
 * 시각. 보는 사람의 시간대로 보이고, 초와 시간대는 마우스를 올리거나 낭독기로 안다.
 * 서버는 보는 사람의 시간대를 모른다. 스크립트가 돌기 전과 꺼진 브라우저에서는 UTC 로 보이고 그렇다고 적는다.
 */
export function Time({ at, seconds }: { at: string; seconds?: boolean }) {
  const live = useLive();
  const { text, full } = timeText(at, { seconds, timeZone: live ? undefined : 'UTC' });
  return <time dateTime={at} title={full} aria-label={full}>{live ? text : `${text} UTC`}</time>;
}
