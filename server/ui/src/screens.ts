import type { ComponentType } from 'react';
import { BlockList } from './screens/BlockList.tsx';
import { Usage } from './screens/Usage.tsx';

/** 서버가 이름으로 부르는 화면들(server/src/web/ui.js 의 sendUi). */
export const SCREENS: Record<string, ComponentType<any>> = { blockList: BlockList, usage: Usage };
