import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { loadPart, stage } from './part.js';

test('블록 찾기: 조합을 끝내거나 취소한 키는 듣지 않고, 보통의 Enter 와 Escape 는 듣는다', async t => {
  const input = { blur() { this.blurred = true; } };
  let query = 'web';
  const SearchInput = () => null;
  globalThis.window = { location: { href: '' } };
  globalThis.partStub = { SearchInput, useState: () => [query, v => { query = v; }], useRef: () => ({ current: input }), useEffect() {}, useCurrentInView() {}, useT: () => k => k };
  t.after(() => { delete globalThis.window; delete globalThis.partStub; });
  const { BlockSide } = await loadPart('Side.tsx', /keys\.js$/);
  const items = [{ name: 'web', label: null, href: '/s/web', desc: '', depth: 0, current: false }];
  const press = (key, nativeEvent) => {
    query = 'web';
    input.blurred = false;
    window.location.href = '';
    const box = BlockSide({ find: '찾기', items }).props.children.find(e => e?.type === SearchInput);
    box.props.onKeyDown({ key, nativeEvent, preventDefault() {} });
    return [query, input.blurred, window.location.href];
  };
  // 첫째가 Safari 가 보내는 모양이다(server/static/keys.js).
  for (const event of [{ isComposing: false, keyCode: 229 }, { isComposing: true, keyCode: 229 }]) {
    for (const key of ['Enter', 'Escape']) assert.deepEqual(press(key, event), ['web', false, ''], `${key} ${JSON.stringify(event)}`);
  }
  assert.deepEqual(press('Enter', { isComposing: false, keyCode: 13 }), ['web', false, '/s/web']);
  assert.deepEqual(press('Escape', { isComposing: false, keyCode: 27 }), ['', true, '']);
});

test('파일 목록과 변경된 파일 목록: 접힌 채 시작하고, 단추를 누르면 펼치고 다시 누르면 접는다', async t => {
  const { render, close } = stage({ useCurrentInView() {} });
  t.after(close);
  const { FileSide, ChangeSide } = await loadPart('Side.tsx', /keys\.js$/);
  const files = ['a.md', 'b.md'].map(rel => ({ rel, href: `/${rel}`, title: rel, current: false }));
  const changes = files.map(f => ({ ...f, path: f.rel, add: 1, del: 0, conflict: false }));
  for (const [side, name] of [[createElement(FileSide, { files, settings: null }), 'web.files 2'], [createElement(ChangeSide, { groups: [{ kind: 'k', blocks: [{ name: null, label: null, files: changes }] }] }), 'web.change.files 2']]) {
    const look = () => {
      const all = render(side);
      const toggle = all.find(n => n.type === 'Button' && n.props['aria-expanded'] !== undefined);
      assert.ok(toggle, `${name}: 여닫는 단추가 없다`);
      assert.equal(toggle.text, name);
      return { toggle, state: [toggle.props['aria-expanded'], all.find(n => n.type === 'aside').props['data-open']] };
    };
    assert.deepEqual(look().state, [false, undefined]);
    look().toggle.props.onClick();
    assert.deepEqual(look().state, [true, true]);
    look().toggle.props.onClick();
    assert.deepEqual(look().state, [false, undefined]);
  }
});

test('지금 항목 맞추기: 접혀 있으면 미루고, 펼쳤을 때 한 번 맞춘다', async t => {
  const { close } = stage({ useRef: () => ref });
  const ref = { current: false };
  t.after(close);
  const { useCurrentInView } = await loadPart('parts.tsx', /^$/);
  const rect = (top, height) => ({ top, height, bottom: top + height });
  let shown = false;
  const on = { getClientRects: () => (shown ? [1] : []), getBoundingClientRect: () => rect(500, 20) };
  const box = { scrollTop: 0, clientHeight: 100, get scrollHeight() { return shown ? 900 : 100; }, querySelector: () => on, getBoundingClientRect: () => rect(0, 100) };
  useCurrentInView()(box);
  assert.equal(box.scrollTop, 0);
  shown = true;
  useCurrentInView()(box);
  assert.equal(box.scrollTop, 460);
  useCurrentInView()(box);
  assert.equal(box.scrollTop, 460);
});
