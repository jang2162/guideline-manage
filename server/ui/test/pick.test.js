// 고르기 폼의 상태 함수(pick-state.ts, pick-local.ts). DOM 없이 돈다. 칸을 나누고 거르는 규칙은 server/test/web-board.test.js 가 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPick, STEPS } from '../src/pick-state.ts';
import { createLocal } from '../src/pick-local.ts';
import { laneCards } from '../../static/board.js';
import { t } from '../../../cli/src/i18n.js';

const STACK = (name, extra = {}) => ({ name, parent: null, label: null, categories: [], files: [], overrides: [], when: null, requires: [], ...extra });
const rule = (stack, file, extra = {}) => ({ kind: 'rule', id: `rules/${stack}/${file}`, stack, load: 'always', state: 'missing', ...extra });
const dataOf = ({ items = [], stacks, skills = [], mcp = [], ...extra }) => ({
  status: 'pending', mode: 'project', project: { path: '/x/p', isNew: false, gitRepo: true, dirty: false }, items, overrides: [], recommend: {}, recommendRemove: {}, required: [], fixedKnown: true,
  personal: null, catalog: { stacks, skills, subagents: [], mcp }, ...extra,
});
const pickOf = opts => createPick(dataOf(opts), t);
const lanes = (pick, s, step = 'rules', filter = { cat: null, query: '' }) => Object.fromEntries(Object.entries(laneCards(pick.boardCards(s, step), filter)).map(([k, v]) => [k, v.cards.map(c => c.unit)]));
const card = (pick, s, unit, step = 'rules') => pick.boardCards(s, step).find(c => c.unit === unit);

const TREE = {
  stacks: [STACK('base'), STACK('base/orca', { parent: 'base' }), STACK('web'), STACK('old')],
  items: [rule('base', '00-a.md', { state: 'same' }), rule('base/orca', '00-o.md'), rule('web', '00-w.md'), rule('old', '00-x.md', { state: 'blocked', reason: 'bad' })],
};

test('하위 스택을 고르면 부모가 따라오고, 부모를 빼면 하위도 빠진다. 앞의 상태는 바뀌지 않는다', () => {
  const pick = pickOf(TREE);
  const first = pick.initial;
  assert.deepEqual(lanes(pick, first), { off: ['rules/base/orca', 'rules/web', 'rules/old'], fixed: [], default: ['rules/base'] });
  const none = pick.move(first, 'rules/base', 'off');
  assert.deepEqual(lanes(pick, none).default, []);
  const both = pick.move(none, 'rules/base/orca', 'fixed');
  assert.deepEqual(lanes(pick, both), { off: ['rules/web', 'rules/old'], fixed: ['rules/base/orca'], default: ['rules/base'] });
  assert.ok(card(pick, both, 'rules/base').badges.some(b => b.text === t('web.client.ancestor')));
  const out = pick.move(both, 'rules/base', 'off');
  assert.deepEqual(lanes(pick, out), { off: ['rules/base', 'rules/base/orca', 'rules/web', 'rules/old'], fixed: [], default: [] });
  assert.deepEqual(out.notes, [t('web.client.childrenReleased', { n: 1 })]);
  assert.deepEqual(pick.requiredNow(out), []);
  assert.deepEqual(lanes(pick, first).default, ['rules/base']);
});

test('반영할 수 없는 블록과, 고정을 못 다루는 폼의 고정 칸으로는 옮길 수 없다', () => {
  const pick = pickOf({ ...TREE, fixedKnown: false });
  const can = (unit, to) => pick.canMove(card(pick, pick.initial, unit), to);
  assert.equal(can('rules/old', 'default'), false);
  assert.equal(can('rules/web', 'fixed'), false);
  assert.equal(can('rules/web', 'off'), false);
  assert.equal(can('rules/web', 'default'), true);
});

test('블록 갱신: 켜면 결과가 바뀌는 파일만 세고, 바닥 요약과 같다', () => {
  const pick = pickOf({
    stacks: [STACK('base')],
    items: [
      rule('base', '00-a.md', { state: 'different', lockState: 'upstream' }), rule('base', '01-b.md', { state: 'different' }), rule('base', '02-c.md', { state: 'same' }),
      // 원본은 바뀌었지만 사본이 원본과 같다: 갱신을 켜도 그대로라 세지 않는다
      rule('base', '03-d.md', { state: 'same', lockState: 'upstream' }),
    ],
  });
  const list = card(pick, pick.initial, 'rules/base').update;
  assert.deepEqual(list.map(i => i.id), ['rules/base/00-a.md', 'rules/base/01-b.md']);
  const count = s => pick.actions(s).update.length;
  assert.equal(count(pick.initial), 1);
  const all = pick.set(pick.initial, list, 'update', true);
  assert.equal(count(all), 2);
  assert.equal(count(pick.set(all, list, 'update', false)), 0);
  assert.equal(count(pick.set(all, [list[0]], 'update', false)), 1);
});

test('부모가 걸러져 숨으면 하위 스택을 들여 쓰지 않는다', () => {
  const pick = pickOf({
    stacks: [STACK('a', { categories: ['x'] }), STACK('a/b', { parent: 'a', categories: ['x', 'y'] }), STACK('a/b/c', { parent: 'a/b', categories: ['x', 'y'] })],
    items: [rule('a', '0.md'), rule('a/b', '0.md'), rule('a/b/c', '0.md')],
  });
  const depths = cat => laneCards(pick.boardCards(pick.initial, 'rules'), { cat, query: '' }).off.cards.map(c => [c.unit, c.depth]);
  assert.deepEqual(depths(null), [['rules/a', 0], ['rules/a/b', 1], ['rules/a/b/c', 2]]);
  assert.deepEqual(depths('y'), [['rules/a/b', 0], ['rules/a/b/c', 1]]);
  assert.deepEqual(pick.categories('rules'), ['x', 'y']);
});

test('스킬을 빼면 그 때문에 켰던 묶음 스택도 함께 풀린다', () => {
  const pick = pickOf({
    stacks: [STACK('bundle'), STACK('bundle/child', { parent: 'bundle' })], items: [rule('bundle/child', '00-a.md'), { kind: 'skill', id: 'skills/s', state: 'missing' }],
    skills: [{ name: 's', label: null, requires: ['rules/bundle'], categories: [] }],
  });
  const on = pick.move(pick.initial, 'skills/s', 'default');
  assert.deepEqual(lanes(pick, on).default, ['rules/bundle']);
  const off = pick.move(on, 'skills/s', 'off');
  assert.deepEqual(lanes(pick, off).default, []);
  assert.deepEqual(off.notes, [t('web.client.autoReleased', { by: 's', needs: 'bundle' })]);
});

test('원본에서 사라진 항목은 보드 밖에 있고, 체크를 풀면 제거된다', () => {
  const pick = pickOf({ stacks: [STACK('base')], items: [rule('base', '00-a.md', { state: 'same' }), rule('gone', '00-x.md', { state: 'same', lockState: 'removed' })] });
  assert.deepEqual(pick.boardCards(pick.initial, 'rules').map(c => c.unit), ['rules/base']);
  const gone = pick.stepItems('rules').filter(i => i.stack === 'gone');
  assert.deepEqual(pick.actions(pick.set(pick.initial, gone, 'checked', false)).remove, gone);
});

test('고를 것이 없는 단계는 건너뛰고 확인은 늘 있다', () => {
  assert.deepEqual(STEPS.filter(pickOf(TREE).hasStep), ['rules', 'confirm']);
});

const LOCAL = {
  stacks: [STACK('base', { label: '기본' }), STACK('base/x', { parent: 'base', categories: ['가'] }), STACK('fix'), STACK('fix/y', { parent: 'fix' }), STACK('tools'), STACK('tools/deep', { parent: 'tools', requires: ['mcp/m'] })],
  mcp: [{ name: 'm', label: null, categories: [], requires: [] }], mode: 'personal',
  personal: { chosen: ['rules/base', 'rules/base/x', 'rules/fix/y'], required: ['rules/fix/y'], add: [], remove: [], preset: 'local', role: null },
};
const rowsOf = (local, s, cat = null) => {
  const { fixed, toggles } = local.rows(s, 'rules', cat);
  return Object.fromEntries([...fixed, ...toggles].map(r => [r.unit.slice(6), r]));
};

test('개인 폼: 고정과 그 조상은 잠기고, 나머지는 켬과 끔이며 프로젝트 것에는 「기본」 이 붙는다', () => {
  const local = createLocal(dataOf(LOCAL), t);
  const r = rowsOf(local, local.initial);
  assert.equal(r['fix/y'].locked, t('web.client.personal.locked'));
  assert.equal(r.fix.locked, t('web.client.personal.lockedAncestor'));
  assert.deepEqual([r.base.on, r.base.basis, r.tools.on, r.tools.basis], [true, t('web.client.personal.defaultTag'), false, null]);
  assert.equal(local.countIn(local.received(local.result(local.initial)), 'rules'), 4);
  assert.deepEqual(local.rows(local.initial, 'rules', '가').toggles.map(x => x.unit), ['rules/base', 'rules/base/x']);
  assert.equal(local.rows(local.initial, 'rules', '가').hidden, 4);
});

test('개인 폼: 끄면 하위 스택도 빠지고, 하위를 켜면 부모가 따라오며, 서버가 받을 선택과 같다', () => {
  const local = createLocal(dataOf(LOCAL), t);
  const off = local.turn(local.initial, 'rules/base', false);
  assert.deepEqual(local.result(off).remove, ['rules/base', 'rules/base/x']);
  assert.deepEqual(off.notes, [t('web.client.personal.childrenRemoved', { n: 1 })]);
  assert.equal(rowsOf(local, off)['base/x'].change, 'remove');
  const deep = local.turn(local.initial, 'rules/tools/deep', true);
  assert.deepEqual(local.result(deep).add, ['rules/tools', 'rules/tools/deep']);
  assert.deepEqual(rowsOf(local, deep)['tools/deep'].warns, [t('web.client.missingRequire', { needs: 'm', by: 'tools/deep' })]);
  assert.deepEqual(local.initial.choices, {});
});

test('개인 폼: 역할 폼은 내 공통 선택이 더한 것을 가르고, 미리 고른 것 중 의미 없는 것은 버린다', () => {
  const personal = { ...LOCAL.personal, chosen: [...LOCAL.personal.chosen, 'rules/tools'], project: LOCAL.personal.chosen, role: 'ui', add: ['rules/base'], remove: ['rules/tools'] };
  const local = createLocal(dataOf({ ...LOCAL, personal }), t);
  assert.deepEqual(local.initial.choices, { 'rules/tools': 'remove' });
  const r = rowsOf(local, local.initial);
  assert.equal(r.tools.basis, t('web.client.personal.commonTag'));
  assert.equal(r.base.basis, t('web.client.personal.defaultTag'));
});
