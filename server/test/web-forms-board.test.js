import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// 폼 화면 스크립트(server/static/forms.js)를 작은 가짜 DOM 위에서 그대로 돌려 칸 보드의 동작을 본다.
// DOM 라이브러리를 들이지 않는다: forms.js 가 쓰는 만큼만 흉내 내고, 그린 결과는 #list 의 HTML 문자열로 읽는다.
// 이벤트는 forms.js 가 보는 속성(dataset·closest·isComposing 등)만 가진 객체로 보낸다.

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const KO = JSON.parse(fs.readFileSync(path.join(repo, 'locales/ko/messages.json'), 'utf8'));
let dir;
let n = 0;

// 브라우저에서는 /static/ 아래 한 자리에 있는 파일들을 한 폴더에 모아 불러온다(selection.js·blocks.js 는 cli/src 에서 낸다).
before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forms-board-'));
  for (const [from, to] of [['server/static/forms.js', 'forms.js'], ['server/static/board.js', 'board.js'], ['cli/src/selection.js', 'selection.js'], ['cli/src/blocks.js', 'blocks.js']]) {
    fs.copyFileSync(path.join(repo, from), path.join(dir, to));
  }
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

class El {
  constructor(id = '') {
    this.id = id;
    this.dataset = {};
    this.hidden = false;
    this.textContent = '';
    this.listeners = {};
    this.classes = new Set();
    this.classList = { add: (...c) => c.forEach(x => this.classes.add(x)), remove: (...c) => c.forEach(x => this.classes.delete(x)), toggle: (c, on) => (on ? this.classes.add(c) : this.classes.delete(c)) };
  }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  setAttribute() {}
  focus() { this.focused = true; }
  showModal() {}
  closest() { return new El(); }
  querySelector() { return new El(); }
  querySelectorAll() { return []; }
}

/** #list: innerHTML 을 문자열로 두고, forms.js 가 다시 찾는 요소(찾기 칸·일부 체크·카드)만 만들어 준다. */
class ListEl extends El {
  constructor() {
    super('list');
    this.renders = 0;
    this.html = '';
    this.search = null;
    this.mixed = [];
  }
  set innerHTML(html) {
    this.renders++;
    this.html = html;
    const m = html.match(/data-search="([^"]*)" value="([^"]*)"/);
    this.search = null;
    if (m) {
      const el = new El();
      el.dataset.search = m[1];
      el.value = m[2];
      el.replaceWith = other => { this.search = other; };
      el.setSelectionRange = (a, b) => { el.range = [a, b]; };
      this.search = el;
    }
    this.mixed = [...html.matchAll(/data-mixed/g)].map(() => new El());
  }
  get innerHTML() { return this.html; }
  querySelector(sel) {
    if (sel === '[data-search]') return this.search;
    // 체크 입력: 다시 그린 HTML 에 있으면 새 요소를 내준다(포커스를 받는지 본다)
    const input = sel.match(/^input\[(data-[\w-]+)="(.+)"\]$/);
    if (input) {
      if (!this.html.includes(`${input[1]}="${input[2]}"`)) return null;
      const el = Object.assign(new El(), { selector: sel });
      el.focus = () => { this.focused = sel; };
      return el;
    }
    const card = sel.match(/^\[data-card="(.+)"\]$/);
    if (card) return this.html.includes(`data-card="${card[1]}"`) ? Object.assign(new El(), { card: card[1] }) : null;
    return null;
  }
  querySelectorAll(sel) { return sel === '[data-mixed]' ? this.mixed : []; }
}

const STACK = (name, extra = {}) => ({ name, parent: null, label: null, categories: [], files: [], overrides: [], when: null, requires: [], ...extra });

/** 가짜 DOM 위에서 forms.js 를 새로 불러와 폼 하나를 연다. */
async function openForm({ items, stacks, fixedKnown = true, required = [], mcp = [], skills = [] }) {
  const ids = new Map();
  const get = id => {
    if (!ids.has(id)) ids.set(id, id === 'list' ? new ListEl() : new El(id));
    return ids.get(id);
  };
  const app = get('form-app');
  app.dataset = { id: 'f1', status: 'pending' };
  const steps = ['rules', 'mcp', 'agents', 'skills', 'confirm'].map(s => Object.assign(new El(), { dataset: { step: s } }));
  globalThis.document = {
    querySelector: sel => (sel.startsWith('#') ? get(sel.slice(1)) : new El()),
    querySelectorAll: sel => (sel === '[data-step]' ? steps : []),
    getElementById: id => (id === 'i18n' ? { textContent: JSON.stringify(KO) } : get(id)),
  };
  globalThis.window = { scrollTo() {} };
  globalThis.CSS = { escape: s => s };
  globalThis.setInterval = () => 0;
  const data = {
    mode: 'project', project: { name: 'p', path: '/x/p', isNew: false, gitRepo: true, dirty: false }, items, overrides: [],
    catalog: { stacks, skills, subagents: [], mcp }, recommend: {}, recommendRemove: {}, required, fixedKnown, personal: null,
  };
  globalThis.fetch = async url => ({ ok: true, status: 200, json: async () => (String(url).endsWith('/data') ? structuredClone(data) : {}) });
  await import(`${pathToFileURL(path.join(dir, 'forms.js')).href}?n=${++n}`);
  const list = get('list');
  const fire = (type, e) => { for (const fn of list.listeners[type] ?? []) fn({ preventDefault() { this.defaultPrevented = true; }, ...e }); };
  return { list, get, fire, steps };
}

/** 칸(data-lane) 하나의 카드 키. */
const lane = (html, name) => {
  const start = html.indexOf(`data-lane="${name}"`);
  return [...html.slice(start, html.indexOf('</section>', start)).matchAll(/data-card="([^"]+)"/g)].map(m => m[1]);
};
const lanes = list => Object.fromEntries(['off', 'fixed', 'default'].map(l => [l, lane(list.html, l)]));
const at = closestMap => ({ closest: sel => closestMap[sel] ?? null });
const button = (unit, to) => at({ '[data-move]': { dataset: { move: unit, to } } });
const rule = (stack, file, extra = {}) => ({ kind: 'rule', id: `rules/${stack}/${file}`, stack, load: 'always', state: 'missing', ...extra });

const TREE = {
  stacks: [STACK('base'), STACK('base/orca', { parent: 'base' }), STACK('web'), STACK('old')],
  items: [rule('base', '00-a.md', { state: 'same' }), rule('base/orca', '00-o.md'), rule('web', '00-w.md'), rule('old', '00-x.md', { state: 'blocked', reason: 'bad' })],
};

test('버튼으로 옮기면 칸을 고른 것과 같다: 하위 스택을 고르면 부모가 따라오고, 부모를 빼면 하위도 빠진다', async () => {
  const f = await openForm(TREE);
  assert.deepEqual(lanes(f.list), { off: ['rules/base/orca', 'rules/web', 'rules/old'], fixed: [], default: ['rules/base'] });
  f.fire('click', { target: button('rules/base', 'off') });
  assert.deepEqual(lanes(f.list).default, []);
  f.fire('click', { target: button('rules/base/orca', 'fixed') });
  assert.deepEqual(lanes(f.list), { off: ['rules/web', 'rules/old'], fixed: ['rules/base/orca'], default: ['rules/base'] });
  // 부모는 하위 스택 때문에 받는 조상으로 표시된다
  assert.match(f.list.html, /data-card="rules\/base"[\s\S]*?<span class="badge dep">조상<\/span>/);
  f.fire('click', { target: button('rules/base', 'off') });
  assert.deepEqual(lanes(f.list), { off: ['rules/base', 'rules/base/orca', 'rules/web', 'rules/old'], fixed: [], default: [] });
  assert.ok(f.list.html.includes(KO['web.client.childrenReleased'].replace('{n}', '1')));
});

test('끌어 놓기: 놓을 수 있는 칸에서만 dragover 를 막고, drop 하면 버튼과 같이 옮긴다', async () => {
  const f = await openForm(TREE);
  const card = { dataset: { card: 'rules/web' }, classList: new El().classList };
  const dt = { setData() {} };
  f.fire('dragstart', { target: at({ '[data-card]': card }), dataTransfer: dt });
  const laneEl = name => ({ dataset: { lane: name }, classList: new El().classList, contains: () => true });
  const over = {};
  f.fire('dragover', { target: at({ '[data-lane]': laneEl('off') }), dataTransfer: dt, preventDefault() { over.same = true; } });
  f.fire('dragover', { target: at({ '[data-lane]': laneEl('default') }), dataTransfer: dt, preventDefault() { over.other = true; } });
  assert.deepEqual(over, { other: true });
  f.fire('drop', { target: at({ '[data-lane]': laneEl('default') }), dataTransfer: dt });
  assert.deepEqual(lanes(f.list).default, ['rules/base', 'rules/web']);
});

test('반영할 수 없는 블록과, 고정을 못 다루는 폼의 고정 칸으로는 버튼으로도 끌어서도 옮기지 않는다', async () => {
  const f = await openForm({ ...TREE, fixedKnown: false });
  const before = f.list.renders;
  f.fire('click', { target: button('rules/old', 'default') });
  f.fire('click', { target: button('rules/web', 'fixed') });
  assert.equal(f.list.renders, before);
  assert.deepEqual(lanes(f.list), { off: ['rules/base/orca', 'rules/web', 'rules/old'], fixed: [], default: ['rules/base'] });
  const dt = { setData() {} };
  f.fire('dragstart', { target: at({ '[data-card]': { dataset: { card: 'rules/web' }, classList: new El().classList } }), dataTransfer: dt });
  let allowed = false;
  f.fire('dragover', { target: at({ '[data-lane]': { dataset: { lane: 'fixed' }, classList: new El().classList } }), dataTransfer: dt, preventDefault() { allowed = true; } });
  f.fire('drop', { target: at({ '[data-lane]': { dataset: { lane: 'fixed' }, classList: new El().classList } }), dataTransfer: dt });
  assert.equal(allowed, false);
  assert.deepEqual(lanes(f.list).fixed, []);
  // 고정 칸에는 고정 불가 안내만 있고 「끌어 놓으라」 는 빈 칸 문구는 없다
  const fixed = f.list.html.slice(f.list.html.indexOf('data-lane="fixed"'), f.list.html.indexOf('data-lane="default"'));
  assert.ok(fixed.includes(KO['web.client.tierFixedUnavailable']));
  assert.ok(!fixed.includes(KO['web.client.board.emptyChosen']));
});

const MIXED = {
  stacks: [STACK('base')],
  items: [
    rule('base', '00-a.md', { state: 'different', lockState: 'upstream' }), // 갱신이 켜진 채 시작
    rule('base', '01-b.md', { state: 'different' }), // 갱신이 꺼진 채 시작
    rule('base', '02-c.md', { state: 'same' }),
    // 원본은 바뀌었지만 사본이 원본과 같다: 갱신을 켜도 결과가 그대로라 세지 않는다(바닥 요약과 같게)
    rule('base', '03-d.md', { state: 'same', lockState: 'upstream' }),
  ],
};
const updateBox = html => html.match(/<input type="checkbox" data-update-unit="rules\/base"[^>]*>[^<]*<span class="upd-n">([^<]*)<\/span>/);
const fileBox = (html, file) => html.match(new RegExp(`<input type="checkbox" data-update="rule:rules/base/${file.replace('.', '\\.')}"([^>]*)>`))?.[1] ?? null;

test('블록 갱신 체크: 파일마다 갈리면 일부(indeterminate)와 켠 수/전체, 체크하면 전부·풀면 전부, 파일별 체크와 바닥 요약이 같은 상태다', async () => {
  const f = await openForm(MIXED);
  const summary = () => f.get('summary').textContent;
  let box = updateBox(f.list.html);
  assert.ok(box, 'block box');
  assert.doesNotMatch(box[0], / checked/);
  assert.match(box[0], /data-mixed/);
  assert.equal(box[1], '1/2');
  assert.equal(f.list.mixed.length, 1);
  assert.equal(f.list.mixed[0].indeterminate, true);
  assert.match(summary(), /갱신 1/);
  // 파일별로 고르기: 바뀐 파일만 이름과 함께, 블록 체크와 같은 상태
  assert.match(f.list.html, /<details class="file-picker"/);
  assert.match(f.list.html, /<code>00-a\.md<\/code>/);
  assert.doesNotMatch(f.list.html, /<code>0[23]-[cd]\.md<\/code>/);
  assert.match(fileBox(f.list.html, '00-a.md'), /checked/);
  assert.doesNotMatch(fileBox(f.list.html, '01-b.md'), /checked/);
  // 블록 체크를 켜면 전부
  f.fire('change', { target: { dataset: { updateUnit: 'rules/base' }, checked: true } });
  box = updateBox(f.list.html);
  assert.match(box[0], / checked/);
  assert.doesNotMatch(box[0], /data-mixed/);
  assert.equal(box[1], '2/2');
  assert.match(fileBox(f.list.html, '01-b.md'), /checked/);
  assert.match(summary(), /갱신 2/);
  // 풀면 전부
  f.fire('change', { target: { dataset: { updateUnit: 'rules/base' }, checked: false } });
  box = updateBox(f.list.html);
  assert.doesNotMatch(box[0], / checked|data-mixed/);
  assert.equal(box[1], '0/2');
  assert.doesNotMatch(fileBox(f.list.html, '00-a.md'), /checked/);
  assert.match(summary(), /갱신 0/);
  // 파일 하나를 켜면 블록은 다시 일부
  f.fire('change', { target: { dataset: { update: 'rule:rules/base/01-b.md' }, checked: true } });
  box = updateBox(f.list.html);
  assert.match(box[0], /data-mixed/);
  assert.equal(box[1], '1/2');
  assert.match(summary(), /갱신 1/);
});

test('찾기 칸: 한글 조합 중에는 다시 그리지 않고 조합이 끝나면 거른다. 다시 그려도 같은 입력 요소가 남는다', async () => {
  const f = await openForm(TREE);
  const input = f.list.querySelector('[data-search]');
  assert.ok(input);
  globalThis.document.activeElement = input;
  input.focus = () => { input.focused = true; };
  const before = f.list.renders;
  for (const v of ['ㅇ', '오', '올']) {
    input.value = v;
    f.fire('input', { target: input, isComposing: true });
  }
  assert.equal(f.list.renders, before);
  input.value = 'orca';
  [input.selectionStart, input.selectionEnd] = [2, 2];
  f.fire('compositionend', { target: input });
  assert.equal(f.list.renders, before + 1);
  assert.equal(f.list.querySelector('[data-search]'), input);
  // 옮겨 붙인 입력 칸에 포커스와 캐럿(중간 편집 자리)을 되돌린다
  assert.equal(input.focused, true);
  assert.deepEqual(input.range, [2, 2]);
  assert.deepEqual(lane(f.list.html, 'off'), ['rules/base/orca']);
  // 조합이 아닌 입력은 곧바로 거르고, 값이 그대로면 다시 그리지 않는다
  input.value = 'web';
  f.fire('input', { target: input, isComposing: false });
  assert.deepEqual(lane(f.list.html, 'off'), ['rules/web']);
  const n2 = f.list.renders;
  f.fire('compositionend', { target: input });
  assert.equal(f.list.renders, n2);
  assert.equal(f.list.querySelector('[data-search]'), input);
});

test('왼쪽 칸: 부모가 걸러져 숨으면 하위 스택을 들여 쓰지 않고, 그려진 조상 수만큼 들여 쓴다', async () => {
  const f = await openForm({
    stacks: [STACK('a', { categories: ['x'] }), STACK('a/b', { parent: 'a', categories: ['x', 'y'] }), STACK('a/b/c', { parent: 'a/b', categories: ['x', 'y'] })],
    items: [rule('a', '0.md'), rule('a/b', '0.md'), rule('a/b/c', '0.md')],
  });
  const depth = unit => f.list.html.match(new RegExp(`data-card="${unit}" data-depth="(\\d)"`))[1];
  assert.deepEqual([depth('rules/a'), depth('rules/a/b'), depth('rules/a/b/c')], ['0', '1', '2']);
  f.fire('click', { target: at({ '[data-cat]': { dataset: { cat: 'y' } } }) });
  assert.deepEqual(lane(f.list.html, 'off'), ['rules/a/b', 'rules/a/b/c']);
  assert.deepEqual([depth('rules/a/b'), depth('rules/a/b/c')], ['0', '1']);
});

test('파일별 갱신·덮어쓰기 체크와 원본에서 사라진 행의 체크는 다시 그린 뒤에도 그 체크에 포커스가 남는다', async () => {
  const f = await openForm({
    stacks: [STACK('base')],
    items: [
      rule('base', '00-a.md', { state: 'different', lockState: 'upstream' }),
      rule('base', '01-b.md', { state: 'different', lockState: 'local' }),
      { kind: 'orphan', id: 'rules/gone/00-x.md', state: 'orphan' },
    ],
  });
  const cases = [
    [{ update: 'rule:rules/base/00-a.md' }, 'input[data-update="rule:rules/base/00-a.md"]'],
    [{ overwrite: 'rule:rules/base/01-b.md' }, 'input[data-overwrite="rule:rules/base/01-b.md"]'],
    [{ key: 'orphan:rules/gone/00-x.md' }, 'input[data-key="orphan:rules/gone/00-x.md"]'],
  ];
  for (const [dataset, sel] of cases) {
    f.list.focused = null;
    const before = f.list.renders;
    f.fire('change', { target: { dataset, checked: false } });
    assert.equal(f.list.renders, before + 1, sel);
    assert.equal(f.list.focused, sel);
  }
});

test('스킬을 빼면 그 때문에 켰던 묶음 스택도 함께 풀린다', async () => {
  // bundle 은 자기 지침 없이 하위 스택만 담은 스택이라 체크할 항목이 없고 표시만 남는다.
  const f = await openForm({
    stacks: [STACK('bundle'), STACK('bundle/child', { parent: 'bundle' })],
    items: [rule('bundle/child', '00-a.md'), { kind: 'skill', id: 'skills/s', state: 'missing' }],
    skills: [{ name: 's', label: null, requires: ['rules/bundle'], categories: [] }],
  });
  const step = name => f.get('steps').listeners.click.forEach(fn => fn({ target: at({ '[data-step]': { dataset: { step: name } } }) }));
  const chosenRules = () => { step('rules'); return lanes(f.list).default; };
  step('skills');
  f.fire('click', { target: button('skills/s', 'default') });
  assert.deepEqual(chosenRules(), ['rules/bundle']);
  step('skills');
  f.fire('click', { target: button('skills/s', 'off') });
  assert.ok(f.list.html.includes(KO['web.client.autoReleased'].replace('{by}', 's').replace('{needs}', 'bundle')));
  assert.deepEqual(chosenRules(), []);
});

test('마지막 「다음」 을 두 번 눌러도 같은 자리에 나타난 제출은 눌리지 않는다', async t => {
  let now = 10_000;
  t.mock.method(Date, 'now', () => now);
  const f = await openForm(TREE);
  const calls = [];
  const { fetch } = globalThis;
  globalThis.fetch = async (url, opts) => { calls.push(String(url).split('/').at(-1)); return fetch(url, opts); };
  const click = (id, detail) => Promise.all(f.get(id).listeners.click.map(fn => fn({ detail })));
  await click('next', 1);
  assert.equal(f.get('submit').hidden, false);
  await click('submit', 2); // 두 번 누르기의 둘째 클릭
  now += 200;
  await click('submit', 1); // 두 번 두드려도 detail 이 1 인 터치 브라우저
  assert.deepEqual(calls, []);
  now += 1000;
  await click('submit', 1);
  assert.deepEqual(calls, ['submit']);
});
