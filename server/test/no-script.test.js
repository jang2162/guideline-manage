import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, ADMIN, META, testConfig } from './helpers.js';
import { testDb } from './pg.js';
import { read } from './page.js';

// 로그인한 뒤에는 스크립트 없이 되는 일들을 지킨다: 편집, 추가, 설정, 토큰 발급, 제안 수락, 되돌리기, 삭제, 로그아웃.
// 로그인은 스크립트가 있어야 한다(키가 주소의 # 뒤에 있고 패스키를 쓴다). 그렇다고 알리는지만 본다.
// 서버가 보낸 HTML 의 폼만 보고 브라우저가 하듯 제출한다. 폼 밖에서 스크립트가 채워야 하는 값이 있으면 실패한다.

const FILE = 'rules/base/00-a.md';
const RULE = '---\nload: always\n---\n# a\n';

/** 스크립트를 끈 브라우저: 쿠키를 들고 다니고, 303 을 따라가고, 폼을 HTML 에 적힌 대로 낸다. */
async function browser(t) {
  const s = await startApp(t);
  await s.store.commit({ ...META, source: 'import', changes: { 'rules/base/README.md': '# base\n', [FILE]: RULE, 'rules/base/01-b.md': RULE } });
  let cookie = '';
  let url = '/';
  const go = async (path, opts = {}) => {
    const r = await s.req(path, { ...opts, headers: { Cookie: cookie, Origin: s.config.publicUrl.origin, ...opts.headers } });
    if (r.headers['set-cookie']) cookie = r.headers['set-cookie'][0].split(';')[0];
    url = path;
    return r.status === 303 ? go(r.headers.location) : { status: r.status, page: read(r.text), url };
  };
  /** 단추를 눌러 그 단추가 든 폼을 낸다. fill 은 칸 이름 → 적을 값. */
  const press = async (page, button, fill = {}) => {
    const el = typeof button === 'string' ? page.get('button', button) : button;
    const form = el.closest(n => n.tag === 'form');
    assert.ok(form, `폼 밖의 단추: ${el.name}`);
    assert.equal(form.attrs.method, 'post');
    assert.ok(!['button', 'reset'].includes(el.attrs.type), `제출 단추가 아니다: ${el.name}`);
    assert.equal(el.disabled, false);
    const data = new URLSearchParams();
    for (const n of form.findAll(x => ['input', 'select', 'textarea'].includes(x.tag) && x.attrs.name && !('disabled' in x.attrs))) {
      if (n.attrs.type === 'checkbox' && !('checked' in n.attrs)) continue;
      const option = n.tag === 'select' ? n.find(o => o.tag === 'option' && 'selected' in o.attrs) ?? n.find(o => o.tag === 'option') : null;
      data.append(n.attrs.name, fill[n.attrs.name] ?? (option ? option.value : n.value));
    }
    for (const k of Object.keys(fill)) assert.ok(data.has(k), `폼에 없는 칸: ${k}`);
    if (el.attrs.name) data.append(el.attrs.name, el.attrs.value ?? '');
    return go(form.attrs.action || url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: data.toString() });
  };
  const login = async () => { cookie = s.db.cookie; };
  return { s, go, press, login };
}

test('로그인, 첫 설정, 복구 화면은 스크립트가 필요하다고 알린다', async t => {
  const { go } = await browser(t);
  const first = await go('/tokens');
  assert.equal(first.url, '/login?next=%2Ftokens');
  const fresh = await startApp(t, { db: await testDb(t, { account: false }), config: testConfig({ publicRead: null }) });
  assert.match((await fresh.req('/setup')).text, /<noscript>[^<]*<p[^>]*>이 화면은 JavaScript가 필요합니다\./);
  const { s } = await browser(t);
  for (const p of ['/login', '/recover']) assert.match((await s.req(p)).text, /<noscript>[^<]*<p[^>]*>이 화면은 JavaScript가 필요합니다\./, p);
});

test('로그아웃: 머리글의 단추로 나간다', async t => {
  const { s, go, press, login } = await browser(t);
  await login();
  const home = await go('/');
  assert.equal((await press(home.page, '로그아웃')).url, '/');
  assert.equal((await go('/tokens')).url, '/login?next=%2Ftokens');
  assert.deepEqual(await s.sql('SELECT id FROM core.session'), []);
});

test('편집: 경고를 보고, 저장한다', async t => {
  const { s, go, press, login } = await browser(t);
  await login();
  const { page } = await go(`/edit/${FILE}`);
  const checked = await press(page, '경고 검사', { content: '---\nload: nope\n---\n' });
  assert.match(checked.page.text, /다음 경고가 목록에 표시됩니다/);
  assert.equal((await press(checked.page, '저장', { content: `${RULE}b\n`, message: 'm' })).url, '/s/base/00-a.md');
  assert.equal((await s.store.fileAt(FILE)).toString(), `${RULE}b\n`);
});

test('추가: 새 스택과 새 파일', async t => {
  const { s, go, press, login } = await browser(t);
  await login();
  assert.equal((await press((await go('/add?kind=stack')).page, '추가', { name: 'web' })).url, '/s/web');
  assert.ok(await s.store.fileAt('rules/web/README.md'));
  assert.equal((await press((await go('/new?dir=rules/web')).page, '저장', { path: 'rules/web/09-n.md', content: RULE, message: 'm' })).url, '/s/web/09-n.md');
});

test('설정: 표시 이름을 저장하고, 이름을 바꾸고, 블록을 지운다', async t => {
  const { s, go, press, login } = await browser(t);
  await login();
  const saved = await press((await go('/settings/stack/base')).page, '저장', { label: '기본', message: 'm' });
  assert.equal(saved.url, '/settings/stack/base');
  assert.match((await s.store.fileAt('rules/base/README.md')).toString(), /label: 기본/);
  const renamed = await press(saved.page, '이름 바꾸기', { name: 'core', message: 'm' });
  assert.equal(renamed.url, '/settings/stack/core');
  assert.equal((await press(renamed.page, renamed.page.all('button', /삭제/).at(-1), { message: 'm' })).url, '/');
  assert.equal((await s.store.headHashes()).size, 0);
});

test('토큰: 발급하고, 폐기하고, 지운다', async t => {
  const { s, go, press, login } = await browser(t);
  await login();
  const issued = await press((await go('/tokens')).page, '발급', { name: 'laptop', scope: 'read' });
  assert.equal(issued.status, 200);
  assert.match(issued.page.text + issued.page.findAll(n => n.tag === 'input' || n.tag === 'textarea').map(n => n.value).join(), /glt_[A-Za-z0-9_-]{43}/);
  assert.equal((await s.tokens.list())[0].scope, 'read');
  // 앞의 것은 이전 관리자 토큰이다. 그것도 스크립트 없이 폐기된다.
  const [previous, mine] = (await go('/tokens')).page.all('button', '폐기');
  const revoked = await press(null, mine);
  assert.ok((await s.tokens.list())[0].revokedAt);
  await press(revoked.page, '제거');
  assert.equal((await s.tokens.list()).length, 0);
  assert.equal((await s.req('/api/v1/whoami', { auth: ADMIN })).status, 200);
  await press(null, previous);
  assert.equal((await s.req('/api/v1/whoami', { auth: ADMIN })).status, 401);
});

test('제안: 고치고, 수락하고, 다른 것은 거절한다', async t => {
  const { s, go, press, login } = await browser(t);
  await login();
  const propose = title => s.proposals.create({ title, author: 'p', tokenId: null, project: null, changes: [{ path: `rules/base/${title}.md`, content: Buffer.from(RULE), base: null }] });
  const [a, b] = [await propose('10-a'), await propose('11-b')];
  const { page } = await go(`/proposals/${a}`);
  const edited = await press((await go(page.get('main').all('link').find(n => n.href.startsWith(`/proposals/${a}/edit`)).href)).page, '저장', { content: `${RULE}c\n` });
  assert.equal(edited.url, `/proposals/${a}?file=rules%2Fbase%2F10-a.md`);
  await press(edited.page, '수락');
  assert.equal((await s.store.fileAt('rules/base/10-a.md')).toString(), `${RULE}c\n`);
  await press((await go(`/proposals/${b}`)).page, '거절', { note: '안 맞음' });
  assert.equal((await s.proposals.get(b)).status, 'rejected');
});

test('되돌리기: 확인 화면을 거친다', async t => {
  const { s, go, press, login } = await browser(t);
  await login();
  await s.store.commit({ ...META, changes: { [FILE]: 'x\n' } });
  const { page } = await go(`/history/${FILE}`);
  const form = page.forms('/revert').find(f => f.field('rev').value === '1');
  const confirm = await press(page, form.all('button')[0]);
  assert.equal(await s.store.headRevision(), 2);
  assert.equal((await press(confirm.page, '복원', { message: 'm' })).url, '/r/3');
  assert.equal((await s.store.fileAt(FILE)).toString(), RULE);
});

test('삭제: 파일 화면에서 이름을 바꾸고 지운다', async t => {
  const { s, go, press, login } = await browser(t);
  await login();
  const { page } = await go('/s/base/01-b.md');
  const moved = await press(page, page.forms('/rename')[0].all('button')[0], { to: 'rules/base/02-c.md', message: 'm' });
  assert.equal(moved.url, '/s/base/02-c.md');
  await press(moved.page, moved.page.forms('/delete/rules/base/02-c.md')[0].all('button')[0], { message: 'm' });
  assert.equal(await s.store.fileAt('rules/base/02-c.md'), null);
});
