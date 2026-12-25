import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupChanges, diffCounts, changeGroups } from '../src/web/change-tree.js';
import { memoryTree } from '../../cli/src/tree.js';

const summary = { stacks: [{ name: 'base' }], skills: ['s'], subagents: ['w'], mcp: [], labels: { 'rules/base': '기본 규칙' } };

test('groupChanges 는 종류 → 블록 → 파일로 묶고, 문서와 블록 밖 경로는 문서 묶음에 둔다', () => {
  const groups = groupChanges(['rules/base/README.md', 'skills/s/SKILL.md', 'docs/x.md', 'rules/base/00-a.md', 'agents/w.md', 'rules/gone/00-a.md', 'agents/README.md'], summary);
  assert.deepEqual(groups.map(g => g.kind), ['stack', 'skill', 'agent', 'docs']);
  const stack = groups[0];
  assert.deepEqual(stack.blocks.map(b => [b.name, b.label]), [['base', '기본 규칙'], ['gone', null]]);
  assert.deepEqual(stack.blocks[0].files.map(f => f.rel), ['00-a.md', 'README.md']);
  assert.deepEqual(groups[2].blocks[0].files.map(f => f.path), ['agents/w.md']);
  assert.deepEqual(groups[3].blocks[0].files.map(f => f.path), ['docs/x.md', 'agents/README.md']);
  assert.equal(groups[3].blocks[0].name, null);
});

test('diffCounts 는 머리 줄을 빼고 추가한·뺀 줄을 센다', () => {
  assert.deepEqual(diffCounts('--- a\n+++ b\n@@ -1,2 +1,2 @@\n a\n-b\n+c\n+d\n'), { add: 2, del: 1 });
  assert.deepEqual(diffCounts(''), { add: 0, del: 0 });
});

test('changeGroups 는 고른 파일, 주소, 줄 수, 충돌을 싣는다', () => {
  const groups = groupChanges(['rules/base/00-a.md', 'docs/x.md'], summary);
  const out = changeGroups(groups, 'docs/x.md', p => `/r/2?file=${encodeURIComponent(p)}`, new Map([['docs/x.md', { add: 3, del: 1 }]]), new Set(['rules/base/00-a.md']));
  assert.deepEqual(out.map(g => [g.kind, g.blocks[0].label]), [['스택', '기본 규칙'], ['문서', null]]);
  assert.deepEqual(out[0].blocks[0].files, [{ path: 'rules/base/00-a.md', rel: '00-a.md', href: '/r/2?file=rules%2Fbase%2F00-a.md', current: false, add: 0, del: 0, conflict: true }]);
  assert.deepEqual(out[1].blocks[0].files, [{ path: 'docs/x.md', rel: 'docs/x.md', href: '/r/2?file=docs%2Fx.md', current: true, add: 3, del: 1, conflict: false }]);
});

test('groupChanges 는 하위 스택 파일을 그 하위 스택 묶음에 두고, 부모 바로 뒤에 놓는다', () => {
  const tree = { stacks: [{ name: 'base' }, { name: 'base/neo' }, { name: 'base-x' }], skills: [], subagents: [], mcp: [], labels: {} };
  const before = memoryTree({ 'rules/gone/kid/00-k.md': 'k\n' });
  const groups = groupChanges(['rules/base-x/00-a.md', 'rules/base/neo/00-x.md', 'rules/base/00-a.md', 'rules/base/assets/a.png', 'rules/gone/kid/00-k.md'], tree, [before]);
  const stack = groups[0];
  assert.deepEqual(stack.blocks.map(b => b.name), ['base', 'base/neo', 'base-x', 'gone/kid']);
  assert.deepEqual(stack.blocks[0].files.map(f => f.rel), ['00-a.md', 'assets/a.png']);
  assert.deepEqual(stack.blocks[1].files.map(f => f.rel), ['00-x.md']);
  assert.deepEqual(stack.blocks[3].files.map(f => f.rel), ['00-k.md']);
});

test('groupChanges 는 head 에 없는 스택(지운 것·제안이 더하는 것)을 넘겨받은 트리의 스택으로 묶는다', () => {
  const head = { stacks: [{ name: 'base' }], skills: [], subagents: [], mcp: [], labels: {} };
  const paths = ['rules/new/00-a.md', 'rules/new/assets/x.png', 'rules/base/newkid/00-x.md', 'rules/base/00-a.md'];
  const after = memoryTree({ 'rules/base/00-a.md': 'a\n', 'rules/base/newkid/00-x.md': 'x\n', 'rules/new/00-a.md': 'a\n', 'rules/new/assets/x.png': 'p' });
  const stack = groupChanges(paths, head, [after])[0];
  assert.deepEqual(stack.blocks.map(b => [b.name, b.files.map(f => f.rel)]), [
    ['base', ['00-a.md']],
    ['base/newkid', ['00-x.md']],
    ['new', ['00-a.md', 'assets/x.png']],
  ]);
  // 트리를 안 넘기면 카탈로그에 없는 스택은 rules/ 바로 아래 폴더로 묶는다(옛 동작).
  assert.deepEqual(groupChanges(['rules/new/assets/x.png'], head)[0].blocks.map(b => [b.name, b.files.map(f => f.rel)]), [['new', ['assets/x.png']]]);
});
