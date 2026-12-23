import type { ComponentType } from 'react';
import { Add } from './screens/Add.tsx';
import { Block } from './screens/Block.tsx';
import { BlockList } from './screens/BlockList.tsx';
import { Docs } from './screens/Docs.tsx';
import { Edit } from './screens/Edit.tsx';
import { CliLogin, ErrorScreen, Login } from './screens/Entry.tsx';
import { History, Revert, Revision } from './screens/History.tsx';
import { Pick } from './screens/Pick.tsx';
import { Proposal, ProposalEdit, Proposals } from './screens/Proposals.tsx';
import { Settings } from './screens/Settings.tsx';
import { TokenIssued, Tokens } from './screens/Tokens.tsx';
import { Usage } from './screens/Usage.tsx';

/** 서버가 이름으로 부르는 화면들(server/src/web/ui.js 의 sendUi). */
export const SCREENS: Record<string, ComponentType<any>> = {
  add: Add, block: Block, blockList: BlockList, cliLogin: CliLogin, docs: Docs, edit: Edit, error: ErrorScreen, history: History, login: Login,
  pick: Pick, proposal: Proposal, proposalEdit: ProposalEdit, proposals: Proposals, revert: Revert, revision: Revision, settings: Settings, tokenIssued: TokenIssued, tokens: Tokens, usage: Usage,
};
