import { useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';
import { Checkbox, Switch } from '@develma/ui';

const never = () => () => {};
/** 브라우저가 화면을 이어받았는가. 서버가 그린 HTML 과 이어받는 첫 그림에서는 거짓이다. */
export const useLive = () => useSyncExternalStore(never, () => true, () => false);

// 체크와 스위치는 이어받은 뒤에 그린다. 숨긴 네이티브 입력의 style 속성을 CSP 가 막아, 서버가 그리면 칸이 둘로 보인다.
// 이것들이 있는 화면은 어차피 스크립트가 있어야 한다.
// TODO: @develma/ui 0.9.0 은 클래스로 숨긴다. 올리면 이 둘을 지우고 Checkbox 와 Switch 를 바로 쓴다.
export function Check(props: ComponentProps<typeof Checkbox>) {
  return useLive() ? <Checkbox {...props} /> : <span className="check-wait">{props.children as ReactNode}</span>;
}
export function Toggle(props: ComponentProps<typeof Switch>) {
  return useLive() ? <Switch {...props} /> : <span className="check-wait">{props.children}</span>;
}
