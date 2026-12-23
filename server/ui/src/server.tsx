import { renderToString } from 'react-dom/server';
import { App } from './App.tsx';
import type { T } from './i18n.tsx';

/** 화면을 HTML 로 그린다. t 는 서버의 문구 함수, slots 는 서버가 만든 HTML 이다. */
export function render(screen: string, props: object, t: T, slots: Record<string, string>): string {
  return dropStyles(renderToString(<App screen={screen} props={props} t={t} slots={slots} />));
}

/**
 * 부품이 넣는 style 속성을 지운다. CSP 가 막아 어차피 듣지 않고, 남기면 막힐 때마다 콘솔에 오류가 쌓인다.
 * 값에 든 ` style=` 을 속성으로 잘못 보지 않게 속성을 하나씩 읽는다. 값과 글의 따옴표와 꺾쇠는 React 가 이스케이프한다.
 */
export const dropStyles = (html: string) => html.replace(/<[a-z][^\s<>]*(?: [^\s=<>"]+(?:="[^"]*")?)+/g, tag => tag.replace(/ ([^\s="]+)(?:="[^"]*")?/g, (attr, name) => (name === 'style' ? '' : attr)));
