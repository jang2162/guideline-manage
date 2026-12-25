// 고르기 폼의 보드와 껍데기를 만지는 동작(Board.tsx, PickShell.tsx). 상태의 판정은 pick.test.js 가 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { createPick } from '../src/pick-state.ts';
import { t } from '../../../cli/src/i18n.js';
import { loadPart, stage } from './part.js';

const STACK = (name, extra = {}) => ({ name, parent: null, label: null, categories: [], files: [], overrides: [], when: null, requires: [], ...extra });
const rule = (stack, file, extra = {}) => ({ kind: 'rule', id: `rules/${stack}/${file}`, stack, load: 'always', state: 'missing', ...extra });
const TREE = {
  stacks: [STACK('base'), STACK('base/orca', { parent: 'base' }), STACK('web'), STACK('old')],
  items: [rule('base', '00-a.md', { state: 'same' }), rule('base/orca', '00-o.md'), rule('web', '00-w.md'), rule('old', '00-x.md', { state: 'blocked', reason: 'bad' })],
};

/** 보드를 그리고 만진다. 옮기면 상태를 바꾸고 다시 그린다. */
async function openBoard(tt, { stacks, items, fixedKnown = true }) {
  const { render, close } = stage();
  tt.after(close);
  const { Board } = await loadPart('screens/Board.tsx', /static\/board\.js$|pick-state\.ts$/);
  const pick = createPick({
    status: 'pending', mode: 'project', project: { path: '/x/p', gitRepo: true }, items, overrides: [], recommend: {}, recommendRemove: {}, required: [], fixedKnown,
    catalog: { stacks, skills: [], subagents: [], mcp: [] },
  }, t);
  const b = { state: pick.initial, moves: [], open: new Set() };
  const draw = () => render(createElement(Board, {
    step: 'rules', cat: null, setCat() {}, state: b.state, pick, act: fn => { b.state = fn(b.state); }, fixedKnown, open: b.open, onOpen() {}, onDiff() {},
    onMove: (unit, to) => { b.moves.push([unit, to]); b.state = pick.move(b.state, unit, to); },
  }));
  const cardsIn = lane => {
    const all = draw();
    const ids = [];
    let now = null;
    for (const n of all) {
      if (n.props['data-lane']) now = n.props['data-lane'];
      if (n.props.className === 'slot' && now === lane) ids.push(n.props.id.slice('card-'.length));
    }
    return ids;
  };
  const lane = name => draw().find(n => n.props['data-lane'] === name).props;
  const slot = unit => draw().find(n => n.props.id === `card-${unit}`).props;
  return { b, draw, cardsIn, lane, slot };
}
const dragEvent = () => {
  const e = { dataTransfer: { setData() {} }, prevented: false, preventDefault() { e.prevented = true; } };
  return e;
};

test('끌어 놓기: 갈 수 있는 칸에서만 놓기를 받고, 놓으면 버튼과 같이 옮긴다', async tt => {
  const f = await openBoard(tt, TREE);
  assert.deepEqual([f.cardsIn('off'), f.cardsIn('fixed'), f.cardsIn('default')], [['rules/base/orca', 'rules/web', 'rules/old'], [], ['rules/base']]);
  f.slot('rules/web').onDragStart(dragEvent());
  const [same, other] = [dragEvent(), dragEvent()];
  f.lane('off').onDragOver(same);
  f.lane('default').onDragOver(other);
  assert.deepEqual([same.prevented, other.prevented], [false, true]);
  assert.equal(f.lane('default')['data-over'], true);
  f.lane('default').onDrop(dragEvent());
  assert.deepEqual(f.b.moves, [['rules/web', 'default']]);
  assert.deepEqual(f.cardsIn('default'), ['rules/base', 'rules/web']);
  assert.equal(f.lane('default')['data-over'], undefined);
});

test('반영할 수 없는 블록은 끌 수 없고 버튼이 꺼진다. 고정을 못 다루는 폼은 고정 칸으로 옮길 수 없고 이유를 보인다', async tt => {
  const f = await openBoard(tt, { ...TREE, fixedKnown: false });
  assert.deepEqual([f.slot('rules/old').draggable, f.slot('rules/web').draggable], [false, true]);
  const button = (unit, to) => f.draw().find(n => n.type === 'Button' && n.props['aria-label'] === `web.client.board.moveLabel ${unit} web.client.tier.${to}`).props;
  assert.deepEqual([button('old', 'default').disabled, button('old', 'fixed').disabled, button('web', 'default').disabled, button('web', 'fixed').disabled], [true, true, false, true]);
  assert.equal(button('web', 'fixed').title, 'web.client.tierFixedUnavailable');
  f.slot('rules/web').onDragStart(dragEvent());
  const over = dragEvent();
  f.lane('fixed').onDragOver(over);
  f.lane('fixed').onDrop(dragEvent());
  assert.equal(over.prevented, false);
  assert.deepEqual(f.b.moves, []);
  const texts = f.draw().map(n => n.text);
  assert.ok(texts.includes('web.client.tierFixedUnavailable'));
  assert.equal(f.draw().filter(n => n.props.className === 'lane-empty').length, 0, '놓을 수 없는 칸에는 빈 칸 안내가 없다');
});

test('갱신 체크: 파일마다 갈리면 일부와 켠 수/전체로 보이고, 켜면 모두 풀면 모두 바뀐다', async tt => {
  const f = await openBoard(tt, { stacks: [STACK('base')], items: [rule('base', '00-a.md', { state: 'different', lockState: 'upstream' }), rule('base', '01-b.md', { state: 'different' }), rule('base', '02-c.md', { state: 'same' })] });
  f.b.open.add('rules/base');
  const boxes = () => f.draw().filter(n => n.type === 'Checkbox').map(n => [n.props.isSelected, n.props.isIndeterminate, n.text]);
  const press = (i, on) => f.draw().filter(n => n.type === 'Checkbox')[i].props.onChange(on);
  assert.deepEqual(boxes(), [[false, true, 'web.client.update 1/2'], [true, false, 'web.client.update'], [false, false, 'web.client.update']]);
  press(0, true);
  assert.deepEqual(boxes().map(b => b.slice(0, 2)), [[true, false], [true, false], [true, false]]);
  press(0, false);
  assert.deepEqual(boxes().map(b => b.slice(0, 2)), [[false, false], [false, false], [false, false]]);
  press(2, true);
  assert.deepEqual(boxes()[0], [false, true, 'web.client.update 1/2']);
  assert.deepEqual(f.draw().filter(n => n.type === 'Code').map(n => n.text), ['00-a.md', '01-b.md'], '변경된 파일만 이름이 보인다');
});

test('찾기 칸: 한글 조합 중에는 거르지 않고 조합이 끝나면 거른다', async tt => {
  const f = await openBoard(tt, TREE);
  const input = () => f.draw().find(n => n.type === 'SearchInput').props;
  const type = (value, isComposing) => input().onChange({ target: { value }, nativeEvent: { isComposing } });
  for (const v of ['ㅇ', '오', '올']) type(v, true);
  assert.equal(input().value, '올');
  assert.equal(f.cardsIn('off').length, 3);
  type('orca', true);
  input().onCompositionEnd({ currentTarget: { value: 'orca' } });
  assert.deepEqual(f.cardsIn('off'), ['rules/base/orca']);
  type('web', false);
  assert.deepEqual(f.cardsIn('off'), ['rules/web']);
  assert.deepEqual(f.cardsIn('default'), ['rules/base'], '고른 것은 늘 보인다');
  input().onClear();
  assert.equal(f.cardsIn('off').length, 3);
});

test('마지막 「다음」 을 두 번 눌러도 같은 자리에 나타난 제출은 눌리지 않는다', async tt => {
  let now = 10_000;
  tt.mock.method(Date, 'now', () => now);
  const calls = [];
  tt.mock.method(globalThis, 'fetch', async url => { calls.push(String(url).split('/').at(-1)); return { ok: true, json: async () => ({}) }; });
  globalThis.window = { scrollTo() {} };
  const { render, close } = stage({ useLive: () => true });
  tt.after(() => { close(); delete globalThis.window; });
  const { PickShell } = await loadPart('screens/PickShell.tsx', /pick-state\.ts$/);
  const done = [];
  const draw = () => render(createElement(PickShell, {
    page: { id: 'f1', title: 't', subtitle: 's' }, onReset() {}, onDone: m => done.push(m), hasStep: s => s === 'skills' || s === 'confirm', describe: () => undefined, notes: [], summary: '',
    submit: { label: '제출', body: () => ({}) }, children: () => null,
  }));
  const press = (text, detail) => draw().find(n => n.type === 'Button' && n.text === text).props.onClick({ detail });
  press('web.form.next', 1);
  press('제출', 2); // 두 번 누르기의 둘째
  now += 200;
  press('제출', 1); // 두 번 두드려도 detail 이 1 인 터치 브라우저
  assert.deepEqual(calls, []);
  now += 1000;
  press('제출', 1);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([calls, done], [['submit'], ['web.client.submitted']]);
});
