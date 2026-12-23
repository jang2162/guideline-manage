import { useSyncExternalStore } from 'react';

const never = () => () => {};
/** 브라우저가 화면을 이어받았는가. 서버가 그린 HTML 과 이어받는 첫 그림에서는 거짓이다. */
export const useLive = () => useSyncExternalStore(never, () => true, () => false);
