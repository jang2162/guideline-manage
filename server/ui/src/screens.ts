import type { ComponentType } from 'react';
import { Block } from './screens/Block.tsx';
import { BlockList } from './screens/BlockList.tsx';
import { Docs } from './screens/Docs.tsx';
import { History, Revert, Revision } from './screens/History.tsx';
import { Usage } from './screens/Usage.tsx';

/** 서버가 이름으로 부르는 화면들(server/src/web/ui.js 의 sendUi). */
export const SCREENS: Record<string, ComponentType<any>> = { block: Block, blockList: BlockList, docs: Docs, history: History, revert: Revert, revision: Revision, usage: Usage };
