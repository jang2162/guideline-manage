import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANES, moveTargets, canMove, matches, laneCards, laneCount, contentSummary, summaryText } from '../static/board.js';

// 폼의 칸 보드(server/static/board.js). 칸 나누기와 거르기 범위를 본다. 그린 보드는 server/ui/test/board.test.js 가 본다.

const here = path.dirname(fileURLToPath(import.meta.url));
const KO = JSON.parse(fs.readFileSync(path.resolve(here, '../../locales/ko/messages.json'), 'utf8'));
const t = (key, params = {}) => (KO[key] ?? key).replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));

const card = (unit, tier, extra = {}) => ({ unit, tier, cats: [], text: unit, ...extra });

test('카드에서 갈 수 있는 칸', () => {
  assert.deepEqual(LANES, ['off', 'fixed', 'default']);
  assert.deepEqual(moveTargets('off'), ['default', 'fixed']);
  assert.deepEqual(moveTargets('fixed'), ['off', 'default']);
  assert.deepEqual(moveTargets('default'), ['off', 'fixed']);
});

test('끌어 놓기와 버튼이 쓰는 canMove: 같은 칸·반영 불가·고정 못 다루는 CLI 는 거절', () => {
  const k = { fixedKnown: true };
  assert.equal(canMove(card('u', 'off'), 'default', k), true);
  assert.equal(canMove(card('u', 'off'), 'fixed', k), true);
  assert.equal(canMove(card('u', 'default'), 'off', k), true);
  assert.equal(canMove(card('u', 'off'), 'off', k), false);
  assert.equal(canMove(card('u', 'off'), 'nowhere', k), false);
  assert.equal(canMove(card('u', 'off', { blocked: true }), 'default', k), false);
  assert.equal(canMove(card('u', 'off'), 'fixed', { fixedKnown: false }), false);
  assert.equal(canMove(card('u', 'fixed'), 'default', { fixedKnown: false }), true);
});

test('분류·검색은 왼쪽 칸에만 걸리고, 거르면 왼쪽 제목 옆 개수가 보임/전체다', () => {
  const cards = [
    card('rules/a', 'off', { cats: ['web'], text: 'alpha web stack' }),
    card('rules/b', 'off', { cats: ['db'], text: 'beta' }),
    card('rules/c', 'fixed', { cats: ['db'], text: 'gamma' }),
    card('rules/d', 'default', { cats: ['db'], text: 'delta' }),
  ];
  const shown = filter => Object.fromEntries(Object.entries(laneCards(cards, filter)).map(([k, l]) => [k, [l.cards.map(c => c.unit), laneCount(l)]]));
  assert.deepEqual(shown({ cat: 'web' }), { off: [['rules/a'], '1/2'], fixed: [['rules/c'], '1'], default: [['rules/d'], '1'] });
  assert.deepEqual(shown({ query: 'GAMMA' }), { off: [[], '0/2'], fixed: [['rules/c'], '1'], default: [['rules/d'], '1'] });
  assert.equal(shown({ query: 'alp' }).off[1], '1/2');
  assert.equal(matches({ cats: ['x'], text: 'Foo' }, { cat: 'x', query: ' foo ' }), true);
  assert.equal(laneCount({ cards: [1], total: 1 }), '1');
  const lanes = laneCards(cards, { cat: 'none' });
  assert.deepEqual([lanes.off.cards.length, lanes.off.total, lanes.fixed.cards.length, lanes.default.cards.length], [0, 2, 1, 1]);
});

test('카드 요약은 지침 개수와 세팅 문서뿐이고 파일 이름은 그리지 않는다', () => {
  const items = [
    { kind: 'rule', id: 'rules/base/00-agent.md' }, { kind: 'rule', id: 'rules/base/01-ref.md' }, { kind: 'rule', id: 'rules/base/02-x.md' },
    { kind: 'setup', id: 'rules/base/SETUP.md' },
  ];
  const summary = contentSummary(items);
  assert.deepEqual(summary, { rules: 3, setup: true });
  assert.equal(summaryText(summary, t), '지침 3개 · 세팅 문서');
  assert.equal(summaryText({ rules: 2, setup: false }, t), '지침 2개');
  assert.equal(summaryText({ rules: 0, setup: true }, t), '세팅 문서');
  assert.equal(summaryText({ rules: 0, setup: false }, t), '');
});

test('laneCards: 들여쓰기 깊이는 그 칸에 그려지는 조상 수다(거르기로 숨은 조상은 세지 않는다)', () => {
  const cards = [
    card('rules/a', 'off', { cats: ['x'], ancestors: [] }),
    card('rules/a/b', 'off', { cats: ['x', 'y'], ancestors: ['rules/a'] }),
    card('rules/a/b/c', 'off', { cats: ['y'], ancestors: ['rules/a/b', 'rules/a'] }),
    card('rules/a/d', 'default', { ancestors: ['rules/a'] }),
  ];
  const depths = lanes => Object.fromEntries(Object.values(lanes).flatMap(l => l.cards.map(c => [c.unit, c.depth])));
  assert.deepEqual(depths(laneCards(cards)), { 'rules/a': 0, 'rules/a/b': 1, 'rules/a/b/c': 2, 'rules/a/d': 0 });
  assert.deepEqual(depths(laneCards(cards, { cat: 'y' })), { 'rules/a/b': 0, 'rules/a/b/c': 1, 'rules/a/d': 0 });
});
