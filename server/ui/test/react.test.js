// 화면을 그리는 틀의 약속. 화면마다의 동작은 server/test 의 시험이 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUnifiedDiff } from '@develma/ui';
import { startApp, login, getAs, postForm, pageData as dataOf, testConfig, META } from '../../test/helpers.js';
import { testDb } from '../../test/pg.js';
import { read } from '../../test/page.js';
import { UI_CSP } from '../../src/web/ui.js';
import { uploadRequest } from '../src/upload.ts';
import { createI18n, currentLocale, setLocale, t as tr } from '../../../cli/src/i18n.js';

const FILE = 'rules/base/00-a.md';
const RULE = '---\nload: always\n---\n# a\n\n[link](01-b.md)\n';
/** 로그인하고 여는 옮긴 화면들. */
const PAGES = ['/', '/?cat=x', '/skills', '/agents', '/mcp', '/usage', '/s/base', '/s/base/00-a.md', '/s/base/00-a.md?raw=1', '/skills/s', '/docs', '/history', `/history/${FILE}`, '/r/1',
  `/edit/${FILE}`, '/new?dir=rules/base', '/add?kind=stack', '/settings/stack/base', '/settings/agent/w', '/tokens', '/proposals', '/proposals/1', `/proposals/1/edit?path=${encodeURIComponent(FILE)}`, '/security', `/cli/login?callback=${encodeURIComponent('http://127.0.0.1:1/')}&state=${'s'.repeat(20)}&challenge=${'c'.repeat(20)}`];

/** 로그인하면 지나가 버리는 화면. */
const ANONYMOUS = ['/login'];

async function setup(t, changes = {}) {
  const s = await startApp(t);
  await s.store.commit({ ...META, message: 'import', source: 'import', changes: { 'rules/base/README.md': '# base\n\nBase rules.\n', [FILE]: RULE, 'rules/base/01-b.md': RULE, 'skills/s/SKILL.md': '---\nname: s\ndescription: d\n---\n', 'agents/w.md': '---\nname: w\ndescription: d\n---\n', ...changes } });
  await s.proposals.create({ title: 'p', author: 'a', tokenId: null, project: null, changes: [{ path: FILE, content: Buffer.from(`${RULE}more\n`), base: await s.store.hashAt(FILE) }] });
  return { s, cookie: await login(s) };
}

test('옮긴 화면은 엄격한 CSP 로 나가고 인라인 스크립트가 없다', async t => {
  const { s, cookie } = await setup(t);
  assert.doesNotMatch(UI_CSP, /unsafe/);
  for (const p of [...PAGES, '/login', '/recover']) {
    const r = await (ANONYMOUS.includes(p) ? s.req(p) : getAs(s, cookie, p));
    assert.equal(r.status, 200, p);
    assert.equal(r.headers['content-security-policy'], UI_CSP, p);
    assert.equal(r.headers['cache-control'], 'no-store', p);
    for (const [tag] of r.text.matchAll(/<script[^>]*>/g)) assert.match(tag, / src="\/static\/ui\/| type="application\/json"/, p);
    assert.doesNotMatch(r.text, /<style| on[a-z]+="/, p);
  }
});

test('영어 서버의 화면에는 한글이 없다(부품의 기본 문구 포함)', async t => {
  const prev = currentLocale();
  setLocale(createI18n({ env: {}, lang: 'en' }));
  t.after(() => setLocale(prev));
  const { s, cookie } = await setup(t);
  const fresh = await startApp(t, { db: await testDb(t, { account: false }), config: testConfig({ publicRead: null }) });
  const pages = [...await Promise.all(PAGES.map(async p => [p, await getAs(s, cookie, p)])), ...await Promise.all(['/login', '/recover'].map(async p => [p, await s.req(p)])), ['/setup', await fresh.req('/setup')]];
  for (const [p, r] of pages) assert.deepEqual(r.text.match(/[^\n<>]*[가-힣][^\n<>]*/g) ?? [], [], p);
});

test('화면 데이터는 script 블록을 닫지 못하고, 서버가 만든 HTML 은 두 번 싣지 않는다', async t => {
  const { s, cookie } = await setup(t, { 'rules/x/README.md': '# x\n\n</script><script>x</script> 글.\n', 'rules/x/00-a.md': RULE });
  const home = (await getAs(s, cookie, '/')).text;
  assert.ok(!home.includes('<script>x'));
  assert.ok(dataOf(home).props.cards.some(c => c.desc.includes('</script><script>x</script>')));
  const usage = (await getAs(s, cookie, '/usage')).text;
  assert.equal(usage.split('guideline login --server').length, usage.split('<div id="app">')[1].split('id="ui-data"')[0].split('guideline login --server').length);
});

test('묶은 파일은 gzip 으로도 내고 오래 저장하게 하며, 고지 파일이 있고, 모르는 이름은 404 다', async t => {
  const { s, cookie } = await setup(t);
  const js = /src="(\/static\/ui\/[^"]+)"/.exec((await getAs(s, cookie, '/')).text)[1];
  const r = await s.req(js, { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(r.headers['content-encoding'], 'gzip');
  assert.match(r.headers['cache-control'], /immutable/);
  assert.equal((await s.req(js)).headers['content-encoding'], undefined);
  const notice = await s.req('/static/ui/NOTICE.txt');
  assert.equal(notice.headers['cache-control'], 'no-cache');
  for (const name of ['react-dom@', '@develma/ui@', 'react-aria@']) assert.ok(notice.text.includes(name), name);
  assert.match(notice.text, /lucide/i);
  assert.equal((await s.req('/static/ui/no.js')).status, 404);
});

test('조작한 뒤에야 보이는 문구도 페이지에 실려 있다', async t => {
  const { s, cookie } = await setup(t);
  const { messages } = dataOf((await getAs(s, cookie, `/s/base/00-a.md`)).text);
  for (const key of ['web.side.noMatch', 'web.side.clear', 'web.cancel', 'web.delete']) assert.ok(messages[key], key);
});

test('파일 본문은 데이터에 다시 싣지 않고, 원문은 첫 줄이 비었을 때만 줄바꿈을 하나 더 둔다', async t => {
  const { s, cookie } = await setup(t, { 'skills/s/a.txt': '\n본문표시', 'skills/s/b.txt': '본문표시' });
  const [a, b] = await Promise.all(['a', 'b'].map(async n => (await getAs(s, cookie, `/skills/s/${n}.txt`)).text));
  assert.match(a, /<pre[^>]*>\n\n본문표시/);
  assert.match(b, /<pre[^>]*>본문표시/);
  assert.equal(b.split('본문표시').length, 2);
});

test('올리기 요청은 NFD 파일 이름을 NFC 로 맞춰 해시를 찾고 경로를 만든다', () => {
  const name = '그림.png';
  const { url, headers } = uploadRequest('skills/s', { [name]: 'h1' }, { name: name.normalize('NFD') }, '더함');
  assert.equal(decodeURIComponent(url), `/upload/skills/s/${name}`);
  assert.equal(headers['X-Base-Hash'], 'h1');
  assert.equal(decodeURIComponent(headers['X-Message']), '더함');
  assert.equal(uploadRequest('a', {}, { name: 'constructor' }, '').headers['X-Base-Hash'], 'none');
});

test('오류 화면은 상태와 헤더를 지키고, 그리지 못하면 짧은 HTML 로 보낸다', async t => {
  const { s, cookie } = await setup(t);
  const r = await getAs(s, cookie, '/logout');
  assert.equal(r.status, 405);
  assert.equal(r.headers.allow, 'POST');
  assert.equal(r.headers['content-security-policy'], UI_CSP);
  t.mock.method(console, 'error', () => {});
  s.app.deps.ui.render = () => { throw new Error('그리기 실패'); };
  t.after(() => { delete s.app.deps.ui.render; });
  const broken = await getAs(s, cookie, '/');
  assert.equal(broken.status, 500);
  assert.deepEqual([read(broken.text).get('heading').text, read(broken.text).get('link').href], ['500', '/']);
  assert.match(broken.text, /서버에 문제가 생겼습니다\./);
});

test('고르기 폼은 이어받기 전에 막혀 있고, CSP 가 막을 style 속성이 없으며, 스크립트가 없으면 알린다', async t => {
  const { s } = await setup(t);
  const token = (await s.tokens.issue({ name: 'cli', scope: 'read' })).token;
  for (const extra of [{ project: { name: 'p', path: '/x', isNew: false, gitRepo: true, dirty: true } }, { project: { name: 'p', path: '/x', isNew: true } }, { mode: 'personal', project: { name: 'p', path: '/x' }, personal: { chosen: ['rules/base'], required: [], add: [], remove: [], preset: 'local' } }]) {
    const body = { formVersion: 2, revision: 1, overrides: [], diffs: {}, required: [], items: [{ kind: 'rule', id: FILE, stack: 'base', load: 'always', state: 'different', lockState: 'both' }], ...extra };
    const made = await s.req('/api/v1/forms', { method: 'POST', auth: token, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const u = new URL(made.json().url);
    const opened = await s.req(u.pathname + u.search);
    const r = await getAs(s, opened.headers['set-cookie'][0].split(';')[0], opened.headers.location);
    assert.equal(r.status, 200);
    assert.equal(r.headers['content-security-policy'], UI_CSP);
    assert.match(r.text, /<div inert=""><noscript>/);
    assert.match(r.text, /이 폼을 사용하려면 자바스크립트를 켜고/);
    assert.equal(read(r.text).find(n => 'style' in n.attrs), null);
    for (const key of ['web.client.submitted', 'web.diff.more', 'web.diff.added', 'web.noDiff']) assert.ok(dataOf(r.text).messages[key], key);
  }
});

test('style 속성만 data-style 로 옮기고, 값에 든 「 style=」 은 그대로 둔다', async t => {
  const { s, cookie } = await setup(t, { 'skills/s/a style=': '본문' });
  const { parkStyles } = await import('../dist/server.js');
  assert.equal(parkStyles('<i class="a" style="b:c" hidden=""><b style="x">글 style="y"</b>'), '<i class="a" data-style="b:c" hidden=""><b data-style="x">글 style="y"</b>');
  assert.equal(parkStyles('<input value="x style=" class="k" style="b">'), '<input value="x style=" class="k" data-style="b">');
  const bad = await postForm(s, '/add', { kind: 'stack', name: 'BAD', label: 'x style=' }, { cookie });
  assert.equal(bad.status, 400);
  assert.equal(read(bad.text).field('label').value, 'x style=');
  const page = read((await getAs(s, cookie, '/skills/s')).text);
  assert.equal(page.find(n => 'style' in n.attrs), null);
  assert.ok(page.link('/skills/s/a%20style%3D'));
});

test('차이 보기: 어느 쪽이 무엇인지와, 줄바꿈만 다른 까닭을 잃지 않는다', async t => {
  const { s, cookie } = await setup(t);
  const commit = async content => {
    await s.store.commit({ ...META, changes: { [FILE]: content } });
    const id = await s.store.headRevision();
    return { id, text: read((await getAs(s, cookie, `/r/${id}`)).text).text };
  };
  for (const [content, want] of [[`${RULE}더한 줄\n`, /더한 줄/], [`${RULE}더한 줄`, /줄바꿈만 다름/]]) {
    const { id, text } = await commit(content);
    assert.match(text, want);
    assert.ok(text.includes(`--- r${id - 1}`) && text.includes(`+++ r${id}`), text);
    assert.doesNotMatch(text, /변경된 내용이 없습니다\./);
  }
  // CLI 는 차이가 너무 크면 머리 없이 까닭만 보낸다(project-state.js). 줄이 하나도 없으면 「차이 없음」 으로 보인다.
  assert.deepEqual(parseUnifiedDiff(tr('diff.tooBig'), { keepSides: true }), [{ kind: 'gap', text: tr('diff.tooBig') }]);
});

test('좁은 화면에서 쌓이는 표의 열 이름이 서버 HTML 에 있다', async t => {
  const { s, cookie } = await setup(t);
  await s.tokens.issue({ name: 'a', scope: 'read' });
  for (const p of ['/history', '/proposals', '/tokens', '/s/base']) {
    const cells = read((await getAs(s, cookie, p)).text).all('row').flatMap(r => r.findAll(n => n.tag === 'td' && n.attrs.role !== 'rowheader'));
    assert.ok(cells.length > 0, p);
    for (const c of cells) assert.ok('data-label' in c.attrs, `${p}: ${c.text}`);
  }
});

test('시각은 보는 사람의 시간대로 바꾸고, 서버가 그린 화면에서는 UTC 라고 적는다', async t => {
  const { timeText } = await import('../dist/server.js');
  const at = '2026-12-24T16:05:09.000Z';
  assert.deepEqual(timeText(at, { timeZone: 'Asia/Seoul' }), { text: '2026-12-25 01:05', full: '2026-12-25 01:05:09 GMT+9 (Asia/Seoul)' }, '날짜도 넘어간다');
  assert.equal(timeText(at, { timeZone: 'America/New_York', seconds: true }).text, '2026-12-24 11:05:09');
  assert.equal(timeText('2026-12-24T15:00:00.000Z', { timeZone: 'Asia/Seoul' }).text, '2026-12-25 00:00', '자정은 24시가 아니다');
  const { s, cookie } = await setup(t);
  await postForm(s, '/tokens', { name: 'a', scope: 'read' }, { cookie });
  await postForm(s, '/tokens/1/revoke', {}, { cookie });
  const iso = [(await s.store.revision(1)).createdAt, (await s.proposals.get(1)).createdAt, ...[(await s.tokens.list())[0]].flatMap(x => [x.createdAt, x.revokedAt])];
  for (const [p, i] of [['/history', 0], [`/history/${FILE}`, 0], ['/r/1', 0], ['/proposals', 1], ['/proposals/1', 1], ['/tokens', 2], ['/tokens', 3]]) {
    const el = read((await getAs(s, cookie, p)).text).find(n => n.tag === 'time' && n.attrs.datetime === iso[i]);
    assert.ok(el, p);
    const full = timeText(iso[i], { timeZone: 'UTC' }).full;
    assert.match(full, / UTC$/);
    assert.deepEqual([el.attrs.title, el.attrs['aria-label']], [full, full], p);
    assert.match(el.text, /^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)? UTC$/, p);
  }
});
