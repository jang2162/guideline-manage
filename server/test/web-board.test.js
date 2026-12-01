import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANES, moveTargets, canMove, matches, laneCards, laneCount, contentSummary, summaryText, cardHtml, boardHtml } from '../static/board.js';

// 폼의 칸 보드(server/static/board.js). DOM 없이 HTML 문자열로 칸 배치·이동 버튼·거르기 범위를 본다.

const here = path.dirname(fileURLToPath(import.meta.url));
const KO = JSON.parse(fs.readFileSync(path.resolve(here, '../../locales/ko/messages.json'), 'utf8'));
const t = (key, params = {}) => (KO[key] ?? key).replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const card = (unit, tier, extra = {}) => ({ unit, tier, label: unit.split('/').pop(), nameHtml: esc(unit.split('/').pop()), cats: [], text: unit, ...extra });

/** 칸(data-lane) 하나의 HTML 조각: 그 칸의 <section> 이 닫힐 때까지(칸 안에 section 은 없다). */
function laneHtml(html, lane) {
  const start = html.indexOf(`data-lane="${lane}"`);
  assert.ok(start >= 0, lane);
  return html.slice(start, html.indexOf('</section>', start));
}
const unitsIn = (html, lane) => [...laneHtml(html, lane).matchAll(/data-card="([^"]+)"/g)].map(m => m[1]);
const board = (cards, opts = {}) => boardHtml({ step: 'rules', cards, fixedKnown: true, t, esc, ...opts });

test('칸은 off(왼쪽) · fixed(오른쪽 위) · default(오른쪽 아래) 순서이고, 카드는 제 칸에만 놓인다', () => {
  assert.deepEqual(LANES, ['off', 'fixed', 'default']);
  const html = board([card('rules/a', 'off'), card('rules/b', 'fixed'), card('rules/c', 'default'), card('rules/d', 'off')]);
  assert.deepEqual(unitsIn(html, 'off'), ['rules/a', 'rules/d']);
  assert.deepEqual(unitsIn(html, 'fixed'), ['rules/b']);
  assert.deepEqual(unitsIn(html, 'default'), ['rules/c']);
  // 오른쪽 열 안에서 고정이 기본보다 위
  assert.ok(html.indexOf('data-lane="off"') < html.indexOf('data-lane="fixed"'));
  assert.ok(html.indexOf('data-lane="fixed"') < html.indexOf('data-lane="default"'));
  assert.match(html, /선택하지 않은 지침/);
});

test('이동 버튼: 왼쪽은 기본 →·고정 →, 고정 칸은 ← 빼기·기본으로 ↓, 기본 칸은 ← 빼기·고정으로 ↑', () => {
  assert.deepEqual(moveTargets('off'), ['default', 'fixed']);
  assert.deepEqual(moveTargets('fixed'), ['off', 'default']);
  assert.deepEqual(moveTargets('default'), ['off', 'fixed']);
  const ctx = { t, esc, fixedKnown: true };
  const buttons = c => [...cardHtml(c, ctx).matchAll(/data-to="(\w+)"[^>]*>([^<]+)<\/button>/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(buttons(card('rules/a', 'off')), [['default', '기본 →'], ['fixed', '고정 →']]);
  assert.deepEqual(buttons(card('rules/a', 'fixed')), [['off', '← 빼기'], ['default', '기본으로 ↓']]);
  assert.deepEqual(buttons(card('rules/a', 'default')), [['off', '← 빼기'], ['fixed', '고정으로 ↑']]);
  // 버튼마다 옮길 블록을 싣는다(키보드·터치 사용자가 끌지 않고 같은 일을 한다)
  assert.match(cardHtml(card('rules/a', 'off'), ctx), /data-move="rules\/a" data-to="default"/);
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

test('반영할 수 없는 카드는 끌 수 없고 버튼이 꺼진다. 고정을 못 다루면 고정 버튼만 꺼지고 고정 칸에 안내가 뜬다', () => {
  const ctx = { t, esc, fixedKnown: true };
  const blocked = cardHtml(card('rules/a', 'off', { blocked: true }), ctx);
  assert.doesNotMatch(blocked, /draggable/);
  assert.equal([...blocked.matchAll(/<button[^>]* disabled>/g)].length, 2);
  assert.match(cardHtml(card('rules/a', 'off'), ctx), /draggable="true"/);
  const old = cardHtml(card('rules/a', 'off'), { ...ctx, fixedKnown: false });
  assert.match(old, /data-to="default"[^>]*title="[^"]*"[^>]*>/);
  assert.doesNotMatch(old, /data-to="default"[^>]* disabled>/);
  assert.match(old, /data-to="fixed"[^>]* disabled>/);
  const html = board([card('rules/a', 'off')], { fixedKnown: false });
  assert.ok(laneHtml(html, 'fixed').includes(KO['web.client.tierFixedUnavailable']));
  assert.ok(!laneHtml(board([card('rules/a', 'off')]), 'fixed').includes(KO['web.client.tierFixedUnavailable']));
});

test('분류·검색은 왼쪽 칸에만 걸리고, 거르면 왼쪽 제목 옆 개수가 보임/전체다', () => {
  const cards = [
    card('rules/a', 'off', { cats: ['web'], text: 'alpha web stack' }),
    card('rules/b', 'off', { cats: ['db'], text: 'beta' }),
    card('rules/c', 'fixed', { cats: ['db'], text: 'gamma' }),
    card('rules/d', 'default', { cats: ['db'], text: 'delta' }),
  ];
  const byCat = board(cards, { cat: 'web', cats: ['db', 'web'] });
  assert.deepEqual(unitsIn(byCat, 'off'), ['rules/a']);
  assert.deepEqual(unitsIn(byCat, 'fixed'), ['rules/c']);
  assert.deepEqual(unitsIn(byCat, 'default'), ['rules/d']);
  assert.match(laneHtml(byCat, 'off'), /data-count="off">1\/2</);
  assert.match(laneHtml(byCat, 'fixed'), /data-count="fixed">1</);
  const byQuery = board(cards, { query: 'GAMMA' });
  assert.deepEqual(unitsIn(byQuery, 'off'), []);
  assert.deepEqual(unitsIn(byQuery, 'fixed'), ['rules/c']);
  assert.match(laneHtml(byQuery, 'off'), /data-count="off">0\/2</);
  assert.ok(laneHtml(byQuery, 'off').includes(KO['web.client.board.emptyOff']));
  assert.match(laneHtml(board(cards, { query: 'alp' }), 'off'), /data-count="off">1\/2</);
  // 칩과 찾기 칸은 왼쪽 칸 안에만 있다
  assert.match(laneHtml(byCat, 'off'), /data-cat="web"/);
  assert.match(laneHtml(byCat, 'off'), /data-search/);
  for (const lane of ['fixed', 'default']) assert.doesNotMatch(laneHtml(byCat, lane), /data-cat=|data-search/);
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
  const html = cardHtml(card('rules/base', 'default', { summary }), { t, esc, fixedKnown: true });
  assert.match(html, /지침 3개 · 세팅 문서/);
  for (const name of ['00-agent.md', '01-ref.md', 'SETUP.md', '.md']) assert.ok(!html.includes(name), name);
  assert.doesNotMatch(html, /항상|필요할 때/);
});

test('하위 스택 표시·배지·줄은 카드에 남고, 같은 칸에 조상이 있으면 들여 쓴다', () => {
  const ctx = { t, esc, fixedKnown: true };
  const html = cardHtml(card('rules/base/orca', 'default', {
    depth: 1, badges: [`<span class="badge sub">${esc(t('web.client.board.under', { parent: 'base' }))}</span>`, '<span class="badge rec">추천</span>'],
    lines: ['<div class="bcard-line">이유: 워크트리</div>'],
  }), ctx);
  assert.match(html, /class="bcard child"/);
  assert.match(html, /base 하위/);
  assert.match(html, /badge rec/);
  assert.match(html, /이유: 워크트리/);
  assert.doesNotMatch(cardHtml(card('rules/base/orca', 'off'), ctx), /bcard child/);
});

test('MCP·서브에이전트·스킬 단계도 같은 보드를 쓴다', () => {
  for (const step of ['mcp', 'agents', 'skills']) {
    const html = boardHtml({ step, cards: [card(`${step}/x`, 'off'), card(`${step}/y`, 'default')], fixedKnown: true, t, esc });
    assert.match(html, new RegExp(`data-board="${step}"`));
    assert.deepEqual(unitsIn(html, 'off'), [`${step}/x`]);
    assert.deepEqual(unitsIn(html, 'default'), [`${step}/y`]);
    assert.ok(html.includes(t('web.client.board.off', { what: KO[`web.client.step.${step}`] })), step);
  }
});

test('forms.js: 확인 단계가 아니면 어느 단계든 보드로 그리고, 지침 파일 행(파일 이름)은 그리지 않는다', () => {
  const src = fs.readFileSync(path.resolve(here, '../static/forms.js'), 'utf8');
  // 단계 조건 없이 확인 단계만 빼고 boardHtml 을 부른다
  assert.match(src, /if \(step === 'confirm'\) \{\s*body = confirmHtml\(\);\s*\} else \{[\s\S]*?boardHtml\(\{ step,/);
  // 옛 파일 행: 스택 이름을 떼어 낸 파일 경로, SETUP.md 이름, 파일 행 클래스
  assert.doesNotMatch(src, /'SETUP\.md'|slice\(`\$\{unit\}\/`\.length\)|main file/);
  // 보드 밖 영역: 원본에서 사라진 것은 보드 아래 따로(체크를 풀면 지움)
  assert.match(src, /const offBoard = i => i\.kind === 'orphan' \|\| i\.state === 'orphan' \|\| isRemoved\(i\);/);
  assert.match(src, /gone-group/);
  // 끌어 놓기·버튼의 동작은 web-forms-board.test.js 가 forms.js 를 돌려서 본다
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
  assert.match(cardHtml({ ...card('rules/a/b/c', 'off'), depth: 2 }, { t, esc, fixedKnown: true }), /class="bcard child" data-card="rules\/a\/b\/c" data-depth="2"/);
});
