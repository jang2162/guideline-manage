import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

/** Side.tsx 만 묶는다. 글자판의 판정(keys.js)과 JSX 는 진짜이고, 나머지 import 는 globalThis.sideStub 에서 받는다. */
async function loadSide() {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/Side.tsx', import.meta.url))], bundle: true, write: false, format: 'esm', jsx: 'automatic', platform: 'node',
    plugins: [{ name: 'stub', setup(b) {
      b.onResolve({ filter: /./ }, a => (a.kind === 'entry-point' || /keys\.js$|jsx-runtime$/.test(a.path) || a.importer.includes('node_modules') ? null : { path: a.path, namespace: 'stub' }));
      b.onLoad({ filter: /./, namespace: 'stub' }, () => ({ contents: 'module.exports = globalThis.sideStub' }));
    } }],
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
}

test('새 화면의 블록 찾기: 조합을 끝내거나 취소한 키는 듣지 않고, 보통의 Enter 와 Escape 는 듣는다', async t => {
  const input = { blur() { this.blurred = true; } };
  let query = 'web';
  const SearchInput = () => null;
  globalThis.window = { location: { href: '' } };
  globalThis.sideStub = { SearchInput, useState: () => [query, v => { query = v; }], useRef: () => ({ current: input }), useEffect() {}, useCurrentInView() {}, useT: () => k => k };
  t.after(() => { delete globalThis.window; delete globalThis.sideStub; });
  const { BlockSide } = await loadSide();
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
