import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { startApp, login, getAs, META } from './helpers.js';
import { read, filePanel, childStacks } from './page.js';

const FILES = {
  'rules/base/README.md': '# base\n',
  'rules/base/00-a.md': '---\nload: always\n---\n# a\n',
  'rules/base/01-b.md': '---\nload: reference\nwhen: "b 할 때"\n---\n# b\n',
  'rules/한글/00-a.md': '---\nload: always\n---\n# a\n',
  'skills/x/SKILL.md': '---\nname: x\ndescription: 스킬\n---\n# x\n',
  'skills/x/scripts/sync.sh': 'echo\n',
  'agents/w.md': '---\nname: w\ndescription: 작업\n---\n# w\n',
};

async function setup(t) {
  const s = await startApp(t);
  s.store.commit({ ...META, changes: FILES });
  return { s, cookie: await login(s) };
}

const panel = html => filePanel(read(html));
/** 접히는 폴더: 이름이 그 폴더인 여닫는 단추를 품은 요소. */
const folder = (el, name) => el.all('button', name)[0]?.parent;
const isOpen = el => 'open' in el.attrs;

test('하위 폴더는 접히는 트리로, 평평한 경로 글자는 없다', async t => {
  const { s } = await setup(t);
  const right = panel((await s.req('/skills/x')).text);
  assert.equal(folder(right, 'scripts').link('/skills/x/scripts/sync.sh').name, 'sync.sh');
  assert.equal(isOpen(folder(right, 'scripts')), false);
  assert.equal(isOpen(folder(panel((await s.req('/skills/x/scripts/sync.sh')).text), 'scripts')), true);
});

test('지침 파일 옆에는 점 하나, 배지 글자는 없고 범례가 있다. 파일 이름은 title 로 전체를 둔다', async t => {
  const { s } = await setup(t);
  const right = panel((await s.req('/s/base')).text);
  const dot = href => right.link(href).find(n => ['always', 'reference'].includes(n.attrs['aria-label']))?.attrs['aria-label'];
  assert.equal(dot('/s/base/00-a.md'), 'always');
  assert.equal(dot('/s/base/01-b.md'), 'reference');
  assert.equal(dot('/s/base/README.md'), undefined);
  assert.ok(!/always|reference/.test(right.text));
  assert.ok(right.text.includes('● 상시 ○ 참조'));
  const link = right.link('/s/base/00-a.md');
  assert.ok([link, ...link.findAll(n => n.attrs.title)].some(n => n.attrs.title === '00-a.md'));
});

test('트리 아래에는 관리자에게만 설정 버튼 하나, 관리 도구는 없다', async t => {
  const { s, cookie } = await setup(t);
  const admin = panel((await getAs(s, cookie, '/s/base')).text);
  assert.ok(admin.link('/settings/stack/base'));
  assert.equal(admin.forms().length, 0);
  assert.ok(!admin.hrefs.some(h => h.startsWith('/new?dir=')));
  assert.equal(panel((await s.req('/s/base')).text).link('/settings/stack/base'), null);
});

test('서브에이전트 설정 버튼은 위쪽 버튼 줄에, 블록 내려받기는 누구나 위쪽 버튼 줄에서', async t => {
  const { s, cookie } = await setup(t);
  // 위쪽 버튼 줄은 제목과 같은 상자 안에 있다.
  const actions = html => {
    const h1 = read(html).get('main').all('heading')[0];
    return h1.closest(n => n.tag === 'header') ?? h1.parent;
  };
  assert.ok(actions((await getAs(s, cookie, '/agents/w')).text).link('/settings/agent/w'));
  const page = (await s.req('/s/base')).text;
  assert.equal(actions(page).get('link', '블록 내려받기(.tar.gz)').href, '/archive/rules/base');
  assert.equal(panel(page).link('/archive/rules/base'), null);
});

test('블록 내려받기: 빈 조각 경로는 404, 한글 이름은 filename*', async t => {
  const { s } = await setup(t);
  assert.equal((await s.req('/archive/rules//base')).status, 404);
  const r = await s.req(`/archive/rules/${encodeURIComponent('한글')}`);
  assert.equal(r.status, 200);
  assert.match(r.headers['content-disposition'], /filename\*=UTF-8''%ED%95%9C%EA%B8%80-r1\.tar\.gz/);
});

test('하위 스택의 설정 버튼과 내려받기는 경로 주소, 내려받기에 자손 파일은 없다', async t => {
  const s = await startApp(t);
  s.store.commit({ ...META, changes: {
    'rules/base/00-a.md': '---\nload: always\n---\n# a\n',
    'rules/base/neo/00-x.md': '---\nload: always\n---\n# x\n',
  } });
  const cookie = await login(s);
  const page = (await getAs(s, cookie, '/s/base/neo')).text;
  assert.ok(read(page).link('/settings/stack/base/neo'));
  assert.ok(read(page).link('/archive/rules/base/neo'));
  const parent = await s.req('/archive/rules/base');
  assert.equal(parent.status, 200);
  assert.match(parent.headers['content-disposition'], /filename\*=UTF-8''base-r\d+\.tar\.gz/);
  const names = zlib.gunzipSync(parent.body).toString('latin1');
  assert.ok(names.includes('rules/base/00-a.md'));
  assert.ok(!names.includes('rules/base/neo/00-x.md'));
  const child = await s.req('/archive/rules/base/neo');
  assert.equal(child.status, 200);
  assert.match(child.headers['content-disposition'], /filename\*=UTF-8''base-neo-r\d+\.tar\.gz/);
});

test('README 없는 부모 스택도 첫 화면에 하위 스택 목록과 추가 링크가 있다', async t => {
  const s = await startApp(t);
  s.store.commit({ ...META, changes: {
    'rules/base/00-a.md': '---\nload: always\n---\n# a\n',
    'rules/base/neo/00-x.md': '---\nload: always\n---\n# x\n',
  } });
  const cookie = await login(s);
  const kids = childStacks(read((await getAs(s, cookie, '/s/base')).text));
  assert.ok(kids.link('/s/base/neo'));
  assert.ok(kids.link('/add?kind=stack&parent=base'));
  // 파일을 고른 화면에는 붙이지 않는다.
  assert.equal(childStacks(read((await getAs(s, cookie, '/s/base/00-a.md')).text)), null);
});
