import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeRichDocsRepo, filesOf, tmpDir, reference } from '../../cli/test/helpers.js';
import { startApp, testConfig, postForm, login, getAs, ADMIN, META } from './helpers.js';
import { createI18n, setLocale, currentLocale } from '../../cli/src/i18n.js';
import { read, blockPanel, filePanel, childStacks, crumbs } from './page.js';

async function seeded(t) {
  const root = makeRichDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const s = await startApp(t);
  await s.store.commit({ ...META, source: 'import', changes: filesOf(root) });
  return { s, cookie: await login(s) };
}

test('관리자 화면은 세션이 없으면 로그인으로 보내고, 맞는 토큰이면 쿠키를 주고 next 로 보낸다', async t => {
  const s = await startApp(t);
  const anon = await s.req('/new?dir=rules');
  assert.equal(anon.status, 303);
  assert.equal(anon.headers.location, '/login?next=%2Fnew%3Fdir%3Drules');
  const wrong = await postForm(s, '/login', { token: 'nope', next: '/' });
  assert.equal(wrong.status, 401);
  assert.match(wrong.text, /관리자 토큰이 올바르지 않습니다\./);
  const ok = await postForm(s, '/login', { token: ADMIN, next: '/d/rules' });
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.location, '/d/rules');
  const cookie = ok.headers['set-cookie'][0];
  assert.match(cookie, /^gs_session=[^;]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=43200$/);
  assert.equal((await getAs(s, cookie.split(';')[0], '/')).status, 200);
  const evil = await postForm(s, '/login', { token: ADMIN, next: '//evil.example.com' });
  assert.equal(evil.headers.location, '/');
});

test('PUBLIC_URL 이 https 면 쿠키에 Secure 가 붙는다', async t => {
  const s = await startApp(t, { config: testConfig({ publicUrl: new URL('https://guideline.test') }) });
  const ok = await postForm(s, '/login', { token: ADMIN });
  assert.match(ok.headers['set-cookie'][0], /; Secure$/);
});

test('10분 안에 5번 틀리면 맞는 토큰도 429', async t => {
  const s = await startApp(t);
  for (let i = 0; i < 5; i++) await postForm(s, '/login', { token: 'nope' });
  const r = await postForm(s, '/login', { token: ADMIN });
  assert.equal(r.status, 429);
  assert.match(r.text, /로그인 시도가 너무 많습니다\./);
});

test('PUBLIC_URL 과 다른 출처의 POST 는 403 이고 PUBLIC_URL 로 접속하라고 알려 준다', async t => {
  const s = await startApp(t);
  const other = await postForm(s, '/login', { token: ADMIN }, { origin: 'http://10.0.0.5:3000' });
  assert.equal(other.status, 403);
  assert.equal(other.headers['content-type'], 'text/html; charset=utf-8');
  assert.match(other.text, /http:\/\/guideline\.test에서 다시 시도하세요\./);
  assert.equal((await postForm(s, '/login', { token: ADMIN }, { origin: null })).status, 403);
  const page = await s.req('/login');
  assert.match(page.text, /에서는 로그인하거나 저장할 수 없습니다\. http:\/\/guideline\.test에서 여세요\./);
  const same = await s.req('/login', { headers: { Host: 'guideline.test' } });
  assert.doesNotMatch(same.text, /저장할 수 없습니다/);
});

test('로그아웃은 쿠키를 지우고 목록으로 보낸다', async t => {
  const s = await startApp(t);
  const cookie = await login(s);
  const r = await postForm(s, '/logout', {}, { cookie });
  assert.equal(r.status, 303);
  assert.equal(r.headers.location, '/');
  assert.match(r.headers['set-cookie'][0], /^gs_session=; .*Max-Age=0/);
});

test('보기는 로그인 없이 되고, 바꾸는 버튼·관리자 링크는 숨기고 로그인 링크를 둔다', async t => {
  const { s } = await seeded(t);
  for (const p of ['/', '/s/base', '/s/base/02-git.md', '/skills', '/skills/demo-skill', '/agents', '/agents/code-reviewer', '/mcp', '/mcp/gitlab', '/history', '/history/rules/base/02-git.md', '/r/1', '/raw/rules/base/02-git.md', '/archive/rules/base']) {
    const r = await s.req(p);
    assert.equal(r.status, 200, p);
  }
  const adminOnly = html => {
    const page = read(html);
    return [...page.hrefs, ...page.forms().map(f => f.attrs.action ?? '')].filter(h => /^\/(edit|new|rename|delete|revert|tokens|proposals|logout|settings|upload)\b/.test(h));
  };
  for (const p of ['/s/base/02-git.md', '/s/base', '/history/rules/base/02-git.md', '/r/1']) assert.deepEqual(adminOnly((await s.req(p)).text), [], p);
  assert.equal(read((await s.req('/s/base/02-git.md')).text).get('link', '로그인').href, '/login?next=%2Fs%2Fbase%2F02-git.md');
  const admin = (await getAs(s, await login(s), '/s/base/02-git.md')).text;
  for (const h of ['/edit/rules/base/02-git.md', '/settings/stack/base', '/rename', '/tokens', '/proposals', '/logout']) assert.ok(adminOnly(admin).includes(h), h);
  assert.ok(!read(admin).hrefs.some(h => h.startsWith('/login')));
});

test('비공개(GUIDELINE_PUBLIC_READ=0)면 보기 화면도 로그인으로 보낸다', async t => {
  const root = makeRichDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const s = await startApp(t, { config: testConfig({ publicRead: false }) });
  await s.store.commit({ ...META, source: 'import', changes: filesOf(root) });
  for (const p of ['/', '/s/base', '/skills', '/s/base/02-git.md', '/raw/rules/base/02-git.md', '/archive/rules/base', '/history', '/r/1']) {
    const r = await s.req(p);
    assert.equal(r.status, 303, p);
    assert.equal(r.headers.location, `/login?next=${encodeURIComponent(p)}`, p);
  }
  assert.equal((await s.req('/llms.txt')).status, 200);
  assert.equal((await getAs(s, await login(s), '/s/base')).status, 200);
});

test('세션 없이 바꾸는 요청은 로그인으로 보내고 아무것도 바꾸지 않는다', async t => {
  const { s } = await seeded(t);
  const head = await s.store.headRevision();
  for (const p of ['/tokens', '/proposals', '/edit/rules/base/02-git.md', '/new', '/cli/login']) {
    const r = await s.req(p);
    assert.equal(r.status, 303, p);
    assert.match(r.headers.location, /^\/login\?next=/, p);
  }
  const posts = [
    ['/edit/rules/base/02-git.md', { content: 'x', base: await s.store.hashAt('rules/base/02-git.md'), message: 'm' }],
    ['/new', { path: 'rules/base/zz.md', content: 'x', message: 'm' }],
    ['/delete/rules/base/02-git.md', { message: 'm' }],
    ['/rename', { from: 'rules/base/02-git.md', to: 'rules/base/zz.md', message: 'm' }],
    ['/revert', { kind: 'revision', rev: '1', confirmed: '1' }],
    ['/tokens', { name: 'x', scope: 'read' }],
  ];
  for (const [p, fields] of posts) {
    const r = await postForm(s, p, fields);
    assert.equal(r.status, 303, p);
    assert.match(r.headers.location, /^\/login\?next=/, p);
  }
  const up = await s.req('/upload/rules/base/zz.md', { method: 'PUT', body: 'x', headers: { Origin: s.config.publicUrl.origin, 'X-Message': 'm' } });
  assert.equal(up.status, 401);
  assert.equal(await s.store.headRevision(), head);
  assert.equal((await s.tokens.list()).length, 0);
});

test('빈 저장소의 목록은 비었다고 알리고 스택 추가로 보낸다', async t => {
  const s = await startApp(t);
  const r = await getAs(s, await login(s), '/');
  const main = read(r.text).get('main');
  assert.ok(main.text.includes('스택이 없습니다'));
  assert.equal(main.get('link', '추가').href, '/add?kind=stack');
  assert.doesNotMatch(r.text, /server-import/);
});

test('목록은 스택·세팅 문서를, 탭은 스킬·서브에이전트·MCP 를 보이고, 분류로 거르고, 내용을 이스케이프한다', async t => {
  const { s, cookie } = await seeded(t);
  await s.store.commit({ ...META, changes: { 'rules/demo/02-xss.md': `${reference('<script>alert(1)</script> 할 때')}# x\n` } });
  const r = await getAs(s, cookie, '/');
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-type'], 'text/html; charset=utf-8');
  const home = read(r.text);
  for (const s2 of ['base', 'orca', '세팅 문서']) assert.ok(home.text.includes(s2), s2);
  assert.ok(!home.text.includes('설정에서 확인'), '경고·무시됨 줄 없음');
  for (const [p, names] of [['/skills', ['demo-skill']], ['/agents', ['code-reviewer']], ['/mcp', ['gitlab', 'GITLAB_TOKEN']]]) {
    const page = (await getAs(s, cookie, p)).text;
    for (const n of names) assert.ok(page.includes(n), `${p} ${n}`);
  }
  const demo = (await getAs(s, cookie, '/s/demo/02-xss.md')).text;
  assert.ok(read(demo).text.includes('<script>alert(1)</script>'));
  assert.ok(!demo.includes('<script>alert'));
  assert.ok(!r.text.includes('<script>alert'));
  const filtered = read((await getAs(s, cookie, `/?cat=${encodeURIComponent('공통')}`)).text);
  assert.ok(filtered.link('/s/base'));
  assert.equal(filtered.link('/s/demo'), null);
});

test('파일 보기는 텍스트를 이스케이프해 보이고, 바이너리는 크기와 내려받기를 보인다', async t => {
  const { s, cookie } = await seeded(t);
  await s.store.commit({ ...META, changes: { 'skills/demo-skill/logo.png': Buffer.from([0x89, 0x50, 0x00]), 'rules/base/03-html.md': '<b>굵게</b>\n' } });
  const text = await getAs(s, cookie, '/s/base/03-html.md');
  assert.ok(!text.text.includes('<b>굵게</b>'));
  assert.ok(read(text.text).text.includes('<b>굵게</b>'));
  assert.ok(read(text.text).link('/edit/rules/base/03-html.md'));
  const bin = await getAs(s, cookie, '/skills/demo-skill/logo.png');
  assert.match(read(bin.text).text, /바이너리 파일 · 3바이트/);
  assert.equal(read(bin.text).link('/edit/skills/demo-skill/logo.png'), null);
  const missing = await getAs(s, cookie, '/s/base/nope.md');
  assert.equal(missing.status, 404);
  assert.equal(missing.headers['content-type'], 'text/html; charset=utf-8');
  const raw = await getAs(s, cookie, '/raw/skills/demo-skill/logo.png');
  assert.ok(raw.body.equals(Buffer.from([0x89, 0x50, 0x00])));
  assert.equal(raw.headers['content-disposition'], "attachment; filename*=UTF-8''logo.png");
});

test('블록 설정 페이지에 올리기 폼(현재 해시 포함)이 있다', async t => {
  const { s, cookie } = await seeded(t);
  assert.ok(read((await getAs(s, cookie, '/skills/demo-skill')).text).link('/skills/demo-skill/SKILL.md'));
  const r = (await getAs(s, cookie, '/settings/skill/demo-skill')).text;
  assert.ok(read(r).get('button', '파일 선택'));
  assert.ok(r.includes(await s.store.hashAt('skills/demo-skill/SKILL.md')));
});

test('정적 파일은 로그인 없이 받고, 없는 이름은 404', async t => {
  const s = await startApp(t);
  const page = read((await s.req('/login')).text);
  const css = await s.req(page.find(n => n.attrs.rel === 'stylesheet').href);
  assert.deepEqual([css.status, css.headers['content-type']], [200, 'text/css; charset=utf-8']);
  const js = await s.req(page.find(n => n.tag === 'script' && n.attrs.src).attrs.src);
  assert.deepEqual([js.status, js.headers['content-type']], [200, 'text/javascript; charset=utf-8']);
  for (const name of ['nope.js', 'board.js', 'keys.js', 'selection.js']) assert.equal((await s.req(`/static/${name}`)).status, 404, name);
});

test('분류 링크와 새 파일의 틀 링크 사이에 빈칸이 있어 좁은 화면에서 줄이 바뀐다', async t => {
  const { s, cookie } = await seeded(t);
  // 붙어 있는 인라인 링크는 줄이 바뀌지 않는다. 사이에 빈칸 글자가 있거나 감싼 상자가 flex-wrap(.chips)이어야 한다.
  for (const [p, name] of [['/', 'gitlab'], ['/', '전체'], ['/new', '빈 파일']]) {
    const page = read((await getAs(s, cookie, p)).text);
    const css = (await s.req(page.find(n => n.attrs.rel === 'stylesheet').href)).text;
    assert.match(css, /\.chips\b[^{}]*\{[^}]*flex-wrap:\s*wrap/);
    assert.match(page.get('main').get('link', name).parent.attrs.class, /\bchips\b/, `${p} ${name}`);
  }
});

test('스택 상세는 왼쪽 목록·그 옆 파일 트리·오른쪽 README 를 보인다', async t => {
  const { s } = await seeded(t);
  const page = read((await s.req('/s/base')).text);
  const [blocks, files] = page.all('complementary');
  assert.equal(blockPanel(page), blocks);
  assert.equal(filePanel(page), files);
  assert.equal(blocks.link('/s/base').current, true);
  assert.ok(files.link('/s/base/02-git.md') && files.link('/s/base/README.md'));
  assert.ok(page.get('main').link('/archive/rules/base'));
  assert.ok(page.get('main').all('heading').length);
});

test('상세에서 파일을 고르면 그 파일을 렌더링하고 트리에서 강조한다', async t => {
  const { s } = await seeded(t);
  const page = read((await s.req('/s/base/02-git.md')).text);
  assert.ok(page.get('main').get('heading', '워크트리는 저장소 안에'));
  assert.equal(filePanel(page).link('/s/base/02-git.md').current, true);
});

test('옛 주소와 전체 내보내기는 404', async t => {
  const { s } = await seeded(t);
  for (const p of ['/f/rules/base/02-git.md', '/d/', '/d/rules', '/export.tar.gz']) assert.equal((await s.req(p)).status, 404, p);
});

test('블록 밖 파일·없는 블록·없는 파일은 404', async t => {
  const { s } = await seeded(t);
  assert.equal((await s.req('/s/nope')).status, 404);
  assert.equal((await s.req('/s/base/nope.md')).status, 404);
  assert.equal((await s.req('/s/base/..%2F..%2Fdocs%2Fauthoring.md')).status, 404);
  assert.equal((await s.req('/skills/no-skill')).status, 404);
});

test('블록 내려받기는 그 블록 파일만 담는다', async t => {
  const { s } = await seeded(t);
  const r = await s.req('/archive/rules/base');
  assert.equal(r.status, 200);
  assert.match(r.headers['content-disposition'], /attachment; filename\*=UTF-8''base-r1\.tar\.gz/);
  const dir = tmpDir('guideline-arc-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'a.tgz'), r.body);
  const list = execFileSync('tar', ['-tzf', path.join(dir, 'a.tgz')], { encoding: 'utf8' }).trim().split('\n');
  assert.ok(list.length > 0);
  assert.ok(list.every(p => p.startsWith('rules/base/')), list.join(','));
  assert.equal((await s.req('/archive/docs')).status, 404);
  assert.equal((await s.req('/archive/rules/nope')).status, 404);
});

test('서브에이전트 상세는 파일 트리가 없다', async t => {
  const { s } = await seeded(t);
  const page = read((await s.req('/agents/code-reviewer')).text);
  assert.ok(blockPanel(page));
  assert.equal(filePanel(page), null);
  assert.ok(page.get('main').link('/raw/agents/code-reviewer.md'));
});

test('비공개 서버는 블록 상세·내려받기를 로그인으로 보낸다', async t => {
  const s = await startApp(t, { config: testConfig({ publicRead: false }) });
  await s.store.commit({ ...META, changes: { 'rules/base/00-a.md': '---\nload: always\n---\n# a\n' } });
  for (const p of ['/s/base', '/s/base/00-a.md', '/archive/rules/base', '/agents/x']) {
    const r = await s.req(p);
    assert.equal(r.status, 303, p);
    assert.match(r.headers.location, /^\/login\?next=/);
  }
});

const TREE = {
  'rules/browser/README.md': '# browser\n',
  'rules/browser/00-a.md': '---\nload: always\n---\n# a\n',
  'rules/browser/neo/README.md': '---\nlabel: 네오\nwhen: "BrowserOS neo 로 웹을 다룰 때"\n---\n# neo\n',
  'rules/browser/neo/00-x.md': '---\nload: always\n---\n# x\n',
  'rules/browser/neo/01-bad.md': '# 칸 없음\n',
  'rules/lang/ts/00-t.md': '---\nload: always\n---\n# t\n',
};

async function tree(t) {
  const s = await startApp(t);
  await s.store.commit({ ...META, changes: TREE });
  return { s, cookie: await login(s) };
}

test('홈은 최상위 스택만 카드로 두고, 경고 개수는 자손 경고를 빼고 센다', async t => {
  const { s } = await tree(t);
  const main = read((await s.req('/')).text).get('main');
  assert.ok(main.link('/s/lang'));
  assert.equal(main.link('/s/browser/neo'), null);
  assert.equal(main.link('/s/lang/ts'), null);
  const card = main.link('/s/browser').text;
  assert.ok(!card.includes('경고'), card);
  assert.ok(card.includes('하위 스택 1개'), card);
});

test('영어 홈 카드의 하위 스택 배지는 수와 무관한 문구라 하나여도 문법이 맞다', async t => {
  const prev = currentLocale();
  setLocale(createI18n({ env: {}, lang: 'en' }));
  t.after(() => setLocale(prev));
  const { s } = await tree(t);
  const card = read((await s.req('/')).text).link('/s/browser').text;
  assert.ok(card.includes('Child stacks: 1'), card);
});

test('부모 상세 화면에 하위 스택 목록과 when 이 있다', async t => {
  const { s, cookie } = await tree(t);
  const page = read((await s.req('/s/browser')).text);
  const kids = childStacks(page);
  assert.match(kids.link('/s/browser/neo').text, /네오/);
  assert.ok(kids.text.includes('BrowserOS neo 로 웹을 다룰 때'));
  assert.equal(page.link('/add?kind=stack&parent=browser'), null);
  assert.ok(read((await getAs(s, cookie, '/s/browser')).text).link('/add?kind=stack&parent=browser'));
  // 부모 화면의 파일 트리에는 하위 스택 파일이 없고, 경고도 부모 것만.
  assert.ok(!filePanel(page).text.includes('00-x.md'));
  assert.ok(!page.text.includes('01-bad.md'));
});

test('하위 스택 상세는 /s/<경로> 로, 파일은 /s/<경로>/<파일> 로 열고 부모가 빵부스러기에 있다', async t => {
  const { s, cookie } = await tree(t);
  const r = await s.req('/s/browser/neo');
  assert.equal(r.status, 200);
  const first = read(r.text);
  assert.ok(first.get('main').text.includes('01-bad.md'), 'own warning shows on the child page');
  assert.deepEqual(crumbs(first).map(c => c[1]), ['/', '/s/browser']);
  const file = await s.req('/s/browser/neo/00-x.md');
  assert.equal(file.status, 200);
  assert.ok(read(file.text).text.includes('rules/browser/neo/00-x.md'));
  const item = blockPanel(first).link('/s/browser/neo');
  assert.equal(item.current, true);
  assert.equal(item.closest(n => 'data-depth' in n.attrs)?.attrs['data-depth'], '1', 'sidebar indents the child under its parent');
  const edit = crumbs(read((await getAs(s, cookie, '/edit/rules/browser/neo/00-x.md')).text)).map(c => c[1]);
  assert.deepEqual(edit, ['/', '/s/browser', '/s/browser/neo']);
  assert.equal((await s.req('/s/browser/nope')).status, 404);
  assert.equal((await s.req('/s/nope/neo')).status, 404);
});

test('파일 없는 묶음 스택도 상세가 열리고 하위 스택을 보인다', async t => {
  const { s } = await tree(t);
  const r = await s.req('/s/lang');
  assert.equal(r.status, 200);
  assert.ok(!r.text.includes('00-t.md'), 'the child file is not the bundle stack own file');
  assert.ok(childStacks(read(r.text)).link('/s/lang/ts'));
});

test('파일 화면에서 하위 스택 폴더를 지우면 남은 부모 상세로 간다', async t => {
  const { s, cookie } = await tree(t);
  const r = await postForm(s, '/delete/rules/browser/neo', { message: '지움' }, { cookie });
  assert.equal(r.status, 303);
  assert.equal(r.headers.location, '/s/browser');
  assert.equal(await s.store.fileAt('rules/browser/neo/00-x.md'), null);
  const top = await postForm(s, '/delete/rules/browser', { message: '지움' }, { cookie });
  assert.equal(top.headers.location, '/');
});
