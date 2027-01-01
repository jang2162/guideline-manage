import type { ComponentType } from 'react';
import { Add } from './screens/Add.tsx';
import { Block } from './screens/Block.tsx';
import { BlockList } from './screens/BlockList.tsx';
import { Docs } from './screens/Docs.tsx';
import { Edit } from './screens/Edit.tsx';
import { CliLogin, ErrorScreen } from './screens/Entry.tsx';
import { History, Revert, Revision } from './screens/History.tsx';
import { Login } from './screens/Login.tsx';
import { Pick } from './screens/Pick.tsx';
import { Proposal, ProposalEdit, Proposals } from './screens/Proposals.tsx';
import { Recover } from './screens/Recover.tsx';
import { Security } from './screens/Security.tsx';
import { Settings } from './screens/Settings.tsx';
import { Setup } from './screens/Setup.tsx';
import { TokenIssued, Tokens } from './screens/Tokens.tsx';
import { Usage } from './screens/Usage.tsx';

/** 서버가 이름으로 부르는 화면들(server/src/web/ui.js 의 sendUi). */
export const SCREENS: Record<string, ComponentType<any>> = {
  add: Add, block: Block, blockList: BlockList, cliLogin: CliLogin, docs: Docs, edit: Edit, error: ErrorScreen, history: History, login: Login,
  pick: Pick, proposal: Proposal, proposalEdit: ProposalEdit, proposals: Proposals, recover: Recover, revert: Revert, revision: Revision, security: Security, settings: Settings, setup: Setup, tokenIssued: TokenIssued, tokens: Tokens, usage: Usage,
};
