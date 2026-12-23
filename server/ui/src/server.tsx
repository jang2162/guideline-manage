import { renderToString } from 'react-dom/server';
import { App } from './App.tsx';
import type { T } from './i18n.tsx';

/** 화면을 HTML 로 그린다. t 는 서버의 문구 함수, slots 는 서버가 만든 HTML 이다. */
export function render(screen: string, props: object, t: T, slots: Record<string, string>): string {
  // 부품이 넣는 style 속성은 CSP 가 막아 어차피 듣지 않고, 남기면 막힐 때마다 콘솔에 오류가 쌓인다. 속성 값의 < 와 > 는 React 가 이스케이프한다.
  return renderToString(<App screen={screen} props={props} t={t} slots={slots} />).replace(/(<[a-z][^<>]*?) style="[^"]*"/g, '$1');
}
