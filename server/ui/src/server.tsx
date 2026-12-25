import { renderToString } from 'react-dom/server';
import { App } from './App.tsx';
export { timeText } from './Time.tsx';
import type { T } from './i18n.tsx';

/** 화면을 HTML 로 그린다. t 는 서버의 문구 함수, slots 는 서버가 만든 HTML 이다. */
export function render(screen: string, props: object, t: T, slots: Record<string, string>): string {
  return parkStyles(renderToString(<App screen={screen} props={props} t={t} slots={slots} />));
}

/**
 * 부품이 넣는 style 속성을 data-style 로 옮긴다. CSP 는 HTML 의 style 속성을 막고 막힐 때마다 콘솔에 오류를 남긴다.
 * 브라우저가 이어받기 직전에 되살린다(client.tsx). 스크립트로 넣는 것은 막히지 않는다.
 * 값에 든 ` style=` 을 속성으로 잘못 보지 않게 속성을 하나씩 읽는다. 값과 글의 따옴표와 꺾쇠는 React 가 이스케이프한다.
 */
export const parkStyles = (html: string) => html.replace(/<[a-z][^\s<>]*(?: [^\s=<>"]+(?:="[^"]*")?)+/g, tag => tag.replace(/ ([^\s="]+)(?:="[^"]*")?/g, (attr, name) => (name === 'style' ? ` data-${attr.slice(1)}` : attr)));
