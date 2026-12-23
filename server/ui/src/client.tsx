import { hydrateRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { messagesT } from './i18n.tsx';
import { readSlots } from './slots.tsx';

// 서버가 그린 화면을 이어받는다. 화면 이름, 데이터, 문구는 서버가 페이지의 JSON 블록에 실어 준다.
const { screen, props, messages } = JSON.parse(document.getElementById('ui-data')!.textContent!) as { screen: string; props: object; messages: Record<string, string> };
const root = document.getElementById('app')!;
// 뒤로 가기로 오면 Chromium 은 적던 글을 pageshow 직전에 되살린다. 그 뒤에 이어받아야 아래에서 그 글을 볼 수 있다.
const [nav] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
if (nav && nav.type !== 'navigate' && document.readyState !== 'complete') await new Promise(done => window.addEventListener('pageshow', done, { once: true }));
// 서버가 옮겨 둔 style 을 되살린다(server.tsx 의 parkStyles).
for (const e of root.querySelectorAll<HTMLElement>('[data-style]')) {
  e.style.cssText = e.dataset.style!;
  e.removeAttribute('data-style');
}
// React 는 이어받으면서 textarea 를 처음 글로 되돌린다. 그 전에 적은 글과, 뒤로 가기로 브라우저가 되살린 글을 지킨다.
const typed = [...root.querySelectorAll('textarea')].filter(e => e.value !== e.defaultValue).map(e => [e, e.value] as const);
const keepTyped = () => { for (const [e, value] of typed) if (e.value === e.defaultValue) e.value = value; };
hydrateRoot(root, <App screen={screen} props={props} t={messagesT(messages)} slots={readSlots(root)} onReady={keepTyped} />);
