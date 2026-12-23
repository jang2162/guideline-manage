import { useEffect } from 'react';
import { UIProvider } from '@develma/ui';
import { I18n, type T } from './i18n.tsx';
import { SCREENS } from './screens.ts';
import { Slots } from './slots.tsx';

/** 서버와 브라우저가 똑같이 그리는 뿌리. 다르면 React 가 이어받지 못하고 화면을 새로 그린다. */
export function App({ screen, props, t, slots = {}, onReady }: { screen: string; props: object; t: T; slots?: Record<string, string>; /** 브라우저가 이어받은 직후 한 번 */ onReady?: () => void }) {
  useEffect(() => onReady?.(), []);
  const Screen = SCREENS[screen];
  // 토스트를 쓰지 않는다. 자리의 이름(한국어)이 영어 서버에 새지 않게 끈다.
  return <UIProvider toastRegion={false}><Slots value={slots}><I18n value={t}><Screen {...props} /></I18n></Slots></UIProvider>;
}
