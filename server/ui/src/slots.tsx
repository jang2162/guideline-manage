import { createContext, useContext } from 'react';

// 서버가 만든 HTML(마크다운 본문, 파일 원문)을 넣는 자리. 큰 글을 HTML 과 화면 데이터에 두 번 싣지 않으려고 서버에서만 값을 준다.
// 브라우저는 서버가 그린 것을 그대로 둔다. 이어받을 때 React 는 dangerouslySetInnerHTML 이 달라도 손대지 않고, 그 뒤로는 값이 바뀌지 않는다.
export const Slots = createContext<Record<string, string>>({});

/** html 은 서버가 이스케이프를 끝낸 것이어야 한다. */
export function Slot({ name, as: Tag = 'div', className }: { name: string; as?: 'div' | 'pre'; className: string }) {
  const html = useContext(Slots)[name] ?? '';
  return <Tag className={className} dangerouslySetInnerHTML={{ __html: html }} suppressHydrationWarning />;
}
