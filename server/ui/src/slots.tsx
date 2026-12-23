import { createContext, useContext } from 'react';

// 서버가 만든 HTML(마크다운 본문, 파일 원문)을 넣는 자리. 큰 글을 HTML 과 화면 데이터에 두 번 싣지 않으려고 페이지에는 한 번만 싣는다.
// 브라우저는 이어받기 전에 그려진 것을 읽어 값으로 쓴다(readSlots). 이어받기가 어긋나 React 가 화면을 새로 그려도 본문이 남는다.
export const Slots = createContext<Record<string, string>>({});

/** 서버가 그린 자리들의 HTML. */
export const readSlots = (root: HTMLElement) => Object.fromEntries([...root.querySelectorAll<HTMLElement>('[data-slot]')].map(e => [e.dataset.slot!, e.innerHTML]));

/** html 은 서버가 이스케이프를 끝낸 것이어야 한다. */
export function Slot({ name, as: Tag = 'div', className }: { name: string; as?: 'div' | 'pre'; className: string }) {
  const html = useContext(Slots)[name] ?? '';
  return <Tag data-slot={name} className={className} dangerouslySetInnerHTML={{ __html: html }} suppressHydrationWarning />;
}
