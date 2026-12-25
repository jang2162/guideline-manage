import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { loadPart, stage } from './part.js';
import { startApp, login, getAs, META } from '../../test/helpers.js';
import { read } from '../../test/page.js';

test('파일 업로드: 앱의 언어로 된 버튼을 쓰고, 고르지 않으면 보내지 않고 알리며, 고른 파일을 보낸다', async t => {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { calls.push([url, init.body.name, init.headers['X-Message']]); return { ok: true }; };
  globalThis.window = { location: { reload() { calls.push('reload'); } } };
  const RealFormData = globalThis.FormData;
  globalThis.FormData = class { get() { return 'm'; } };
  t.after(() => { globalThis.fetch = realFetch; globalThis.FormData = RealFormData; delete globalThis.window; delete globalThis.partStub; });
  const { render } = stage({ useLive: () => true, useId: () => 'u' });
  const { UploadForm } = await loadPart('screens/Settings.tsx', /upload\.ts$/);
  const view = () => render(createElement(UploadForm, { dir: 'skills/s', hashes: {} }));
  const submit = () => view().find(n => n.type === 'form').props.onSubmit({ preventDefault() {}, currentTarget: {} });
  const choose = view().find(n => n.type === 'Button' && n.text === 'web.upload.choose');
  assert.ok(choose);
  choose.props.ref.current = { focus() { calls.push('focus'); } };
  await submit();
  assert.deepEqual(calls, ['focus'], '보내지 않고 버튼으로 돌아간다');
  const note = () => view().find(n => n.props.id === choose.props['aria-describedby']);
  assert.ok(view().some(n => n.text === 'web.upload.needFile'));
  assert.equal(note().props['aria-live'], 'polite');
  view().find(n => n.type === 'FileTrigger').props.onSelect([{ name: 'a.png' }]);
  assert.equal(view().find(n => n.props.className === 'path').text, 'a.png');
  await submit();
  assert.deepEqual(calls.slice(1), [['/upload/skills/s/a.png', 'a.png', 'm'], 'reload']);
});

test('파일 선택 버튼은 이름이 있는 묶음 안에 있고 브라우저의 파일 칸은 보이지 않는다', async t => {
  const s = await startApp(t);
  await s.store.commit({ ...META, changes: { 'skills/s/SKILL.md': '---\nname: s\ndescription: d\n---\n' } });
  const page = read((await getAs(s, await login(s), '/settings/skill/s')).text);
  const group = page.find(n => n.attrs.role === 'group' && n.text.startsWith('파일'));
  assert.equal(page.find(n => n.attrs.id === group.attrs['aria-labelledby']).text, '파일');
  assert.ok(group.get('button', '파일 선택'));
  assert.equal(page.field('file'), null);
});
