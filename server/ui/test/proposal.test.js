import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { t } from '../../../cli/src/i18n.js';
import { loadPart, stage } from './part.js';

/** 제안 화면의 폼들: 이름 → { ask, 나가는 폼의 첫 제출 버튼 }. */
async function forms(tt, change = {}) {
  const { render, close } = stage({ useT: () => t });
  tt.after(close);
  const { Proposal } = await loadPart('screens/Proposals.tsx', /^$/);
  const all = render(createElement(Proposal, {
    frame: {}, id: 3, title: 't', crumbs: [], meta: '', at: '', revision: null, summary: '', description: '', rejectedNote: null, outdated: false, pending: true, canAccept: true, groups: [],
    change: { path: 'rules/base/00-a.md', kind: '변경', diff: '', binary: '', revertsTo: null, merged: null, conflict: null, same: false, edit: null, ...change },
  }));
  return Object.fromEntries(all.filter(n => n.type === 'PostForm').map(n => [n.props.action.split('/').at(-1), n]));
}

test('거절: 되돌릴 수 없다고 알리고 한 번 묻는다', async tt => {
  const { reject } = await forms(tt);
  assert.deepEqual(reject.props.ask, { title: '이 제안을 거절할까요?', description: '거절하면 되돌릴 수 없습니다.', confirmLabel: '거절' });
});

test('거절 이유: 글 칸의 Enter 로 나가지 않는다', async tt => {
  // Enter 는 폼의 첫 제출 버튼을 누른다. 그것이 꺼져 있으면 브라우저가 폼을 내지 않는다. Safari 의 두벌식은 조합을 알리지 않아 키로는 가를 수 없다.
  const { reject } = await forms(tt);
  const first = [reject.props.children].flat().find(c => c?.props?.type === 'submit');
  assert.deepEqual([first.type, first.props.disabled, first.props.hidden], ['button', true, true]);
});

test('제안에서 제거: 파일 이름을 보이고 한 번 묻는다', async tt => {
  const { drop } = await forms(tt);
  assert.deepEqual(drop.props.ask, { title: 'rules/base/00-a.md 파일을 제안에서 제거할까요?', description: '이 파일의 제안 내용이 삭제되며 되돌릴 수 없습니다.', confirmLabel: '제안에서 제거' });
});

test('수락: 이력에서 되돌릴 수 있어 묻지 않는다', async tt => {
  const { accept } = await forms(tt);
  assert.equal(accept.props.ask, undefined);
});
