import { renderToString } from 'react-dom/server';
import { App } from './App.tsx';
import type { T } from './i18n.tsx';
import { Slots } from './slots.tsx';

/** 화면을 HTML 로 그린다. t 는 서버의 문구 함수, slots 는 서버가 만든 HTML 이다. */
export function render(screen: string, props: object, t: T, slots: Record<string, string>): string {
  return renderToString(<Slots value={slots}><App screen={screen} props={props} t={t} /></Slots>);
}
