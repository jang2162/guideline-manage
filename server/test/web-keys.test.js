import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isComposingKey } from '../static/keys.js';
import { html, page } from '../src/web/layout.js';

// Safari 는 한글 조합이 끝났다고 먼저 알린 뒤 조합을 끝낸 키를 보낸다. isComposing 은 거짓이고 keyCode 229 만 남는다.
const KEYS = [
  ['Safari', { isComposing: false, keyCode: 229 }, true],
  ['그 밖의 브라우저', { isComposing: true, keyCode: 229 }, true],
  ['보통의 키', { isComposing: false, keyCode: 13 }, false],
];

test('한글을 조합하는 중의 키인지 가른다', () => {
  for (const [name, event, want] of KEYS) assert.equal(isComposingKey(event), want, name);
});

test('옛 화면의 블록 찾기: 조합을 끝내거나 취소한 키는 듣지 않고, 보통의 Enter 와 Escape 는 듣는다', async t => {
  const on = {};
  const search = { value: '', addEventListener: (type, fn) => { on[type] = fn; }, blur() { this.blurred = true; } };
  const item = { hidden: false, textContent: 'web', querySelector: () => ({ href: '/s/web' }) };
  globalThis.window = { location: { href: '' } };
  globalThis.document = {
    getElementById: () => null, addEventListener() {},
    querySelector: sel => (sel === 'input[data-side-search]' ? search : null),
    querySelectorAll: sel => (sel === '.side-list > li' ? [item] : []),
  };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  await import('../static/app.js');
  for (const [name, event, composing] of KEYS) {
    const press = key => {
      Object.assign(search, { value: '웹', blurred: false });
      window.location.href = '';
      on.keydown({ ...event, key, preventDefault() {} });
      return [search.value, search.blurred, window.location.href];
    };
    assert.deepEqual(press('Escape'), composing ? ['웹', false, ''] : ['', true, ''], `${name} Escape`);
    assert.deepEqual(press('Enter'), composing ? ['웹', false, ''] : ['웹', false, '/s/web'], `${name} Enter`);
  }
});

test('옛 화면은 app.js 를 모듈로 부른다. import 가 있어 보통 스크립트로 부르면 전체가 멈춘다', () => {
  assert.match(String(page({ title: 't', body: html`` })), /<script type="module" src="\/static\/app\.js"><\/script>/);
});
