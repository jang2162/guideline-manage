import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeRichDocsRepo, filesOf } from '../../cli/test/helpers.js';
import { startApp, login, getAs, testConfig, META } from './helpers.js';
import { page } from '../src/web/layout.js';

async function seeded(t) {
  const root = makeRichDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const s = await startApp(t);
  s.store.commit({ ...META, source: 'import', changes: filesOf(root) });
  return { s, cookie: await login(s) };
}

const tab = (label, count, href, on = false) => new RegExp(
  `<a class="tab${on ? ' on' : ''}" href="${href}"${on ? ' aria-current="page"' : ''}>${label} <small>${count}</small></a>`,
);

test('틀: 탭 넷에 개수를 보이고 지금 탭을 켠다', async t => {
  const { s, cookie } = await seeded(t);
  const home = (await getAs(s, cookie, '/')).text;
  assert.match(home, tab('스택', 3, '/', true));
  assert.match(home, tab('스킬', 2, '/skills'));
  assert.match(home, tab('서브에이전트', 1, '/agents'));
  assert.match(home, tab('MCP', 5, '/mcp'));
  for (const util of ['href="/history"', 'href="/tokens"', 'action="/logout"']) assert.ok(home.includes(util), util);
  assert.match(home, tab('문서', 0, '/docs'));
  const tabs = home.slice(home.indexOf('<nav class="tabs"'));
  assert.ok(tabs.indexOf('href="/docs"') < tabs.indexOf('href="/"'), '문서 탭이 맨 앞');
  const skill = (await getAs(s, cookie, '/skills/demo-skill/SKILL.md')).text;
  assert.match(skill, tab('스킬', 2, '/skills', true));
  assert.match(skill, tab('스택', 3, '/'));
  assert.match((await getAs(s, cookie, '/mcp/gitlab')).text, tab('MCP', 5, '/mcp', true));
  assert.match((await getAs(s, cookie, '/agents/code-reviewer')).text, tab('서브에이전트', 1, '/agents', true));
});

test('틀: 상단 바 맨 오른쪽에 서버 버전을 보인다(로그인하지 않아도)', async t => {
  const { s } = await seeded(t);
  const version = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
  const home = (await s.req('/')).text;
  assert.match(home, new RegExp(`</nav>\\s*<span class="ver"[^>]*>v${version.replaceAll('.', '\\.')}</span>\\s*</header>`));
});

test('틀: 탭 개수는 새 리비전을 따라간다', async t => {
  const { s, cookie } = await seeded(t);
  assert.match((await getAs(s, cookie, '/')).text, tab('스택', 3, '/', true));
  s.store.commit({ ...META, changes: { 'rules/new/00-x.md': '---\nload: always\n---\n\n# x\n' } });
  assert.match((await getAs(s, cookie, '/')).text, tab('스택', 4, '/', true));
});

test('틀: 블록 상세의 왼쪽은 같은 종류 블록 목록과 찾기 칸, 지금 블록을 강조한다', async t => {
  const { s, cookie } = await seeded(t);
  const r = (await getAs(s, cookie, '/s/base/02-git.md')).text;
  assert.match(r, /<input type="search" class="side-search"[^>]*data-side-search/);
  assert.match(r, /<a class="blk on" href="\/s\/base" aria-current="page"><b><span class="nm" title="base">base<\/span><\/b>/);
  assert.match(r, /<a class="blk" href="\/s\/demo">/);
  assert.match(r, /<a class="on" href="\/s\/base\/02-git\.md" title="02-git\.md" aria-current="page"><span class="dot a"[^>]*><\/span><span class="nm">02-git\.md<\/span><\/a>/);
  assert.ok(!r.includes('href="/skills/demo-skill"'));
  const skill = (await getAs(s, cookie, '/skills/demo-skill')).text;
  assert.match(skill, /<a class="blk on" href="\/skills\/demo-skill" aria-current="page"><b><span class="nm" title="demo-skill">demo-skill<\/span><\/b>/);
  assert.ok(!skill.includes('href="/s/base"'));
});

test('틀: 이력·리비전·토큰 화면에는 켜진 탭이 없고, 편집 화면은 블록의 탭과 빵부스러기', async t => {
  const { s, cookie } = await seeded(t);
  for (const p of ['/history', '/history/rules/base/02-git.md', '/r/1', '/tokens']) {
    const r = (await getAs(s, cookie, p)).text;
    assert.ok(!r.includes('class="side"'), p);
    assert.ok(!r.includes('class="tab on"'), p);
    assert.match(r, tab('스택', 3, '/'), p);
  }
  assert.match((await getAs(s, cookie, '/history')).text, /<a class="on" href="\/history" aria-current="page">이력<\/a>/);
  assert.match((await getAs(s, cookie, '/tokens')).text, /<a class="on" href="\/tokens" aria-current="page">토큰<\/a>/);
  const edit = (await getAs(s, cookie, '/edit/rules/base/02-git.md')).text;
  assert.match(edit, tab('스택', 3, '/', true));
  assert.match(edit, /<nav class="crumbs"><a href="\/">스택<\/a> › <a href="\/s\/base">base<\/a><\/nav>/);
});

test('로그인·오류 화면은 틀 없이 그린다', async t => {
  const { s, cookie } = await seeded(t);
  const loginPage = (await s.req('/login')).text;
  assert.ok(!loginPage.includes('class="top"'));
  const missing = await getAs(s, cookie, '/s/base/nope.md');
  assert.equal(missing.status, 404);
  assert.ok(!missing.text.includes('class="top"'));
});

test('홈은 숫자 요약, 분류 칩, 스택 카드(첫 문장·파일 수·칸 수·분류·세팅 문서·경고)를 보인다', async t => {
  const { s, cookie } = await seeded(t);
  s.store.commit({ ...META, changes: { 'rules/demo/README.md': '---\ncategories: [데모]\n---\n\n# demo\n\n<script>alert(1)</script> 데모 스택이다. 둘째 문장.\n' } });
  const r = (await getAs(s, cookie, '/')).text;
  assert.match(r, /<b>3<\/b> 스택/);
  assert.match(r, /<b>6<\/b> 지침 파일/);
  assert.match(r, /<b>2<\/b> 스킬/);
  assert.match(r, /<b>5<\/b> MCP/);
  assert.match(r, /최신 <a href="\/r\/2">r2<\/a>/);
  const card = name => {
    const m = new RegExp(`<a class="card" href="/s/${name}">([\\s\\S]*?)</a>`).exec(r);
    assert.ok(m, name);
    return m[1];
  };
  assert.match(card('base'), /3개/);
  assert.match(card('base'), /always 2/);
  assert.match(card('base'), /reference 1/);
  assert.match(card('base'), /<span class="tag">공통<\/span>/);
  assert.match(card('base'), /세팅 문서/);
  assert.match(card('demo'), /<p class="card-d">&lt;script&gt;alert\(1\)&lt;\/script&gt; 데모 스택이다\.<\/p>/);
  assert.match(card('demo'), /경고 1/);
  assert.match(card('orca'), /경고 1/);
  assert.ok(!r.includes('<script>alert'));
  assert.match(r, /<a class="chip on" href="\/">전체<\/a>/);
  const filtered = (await getAs(s, cookie, `/?cat=${encodeURIComponent('공통')}`)).text;
  assert.ok(filtered.includes('<a class="card" href="/s/base">'));
  assert.ok(!filtered.includes('<a class="card" href="/s/demo">'));
  assert.match(filtered, /<a class="chip on" href="\/\?cat=%EA%B3%B5%ED%86%B5">공통<\/a>/);
});

test('스택 상세는 README 를 렌더링하고, 아래에 파일 표·세팅 문서·바꿈 표를 보인다', async t => {
  const { s, cookie } = await seeded(t);
  s.store.commit({ ...META, changes: { 'rules/base/03-xss.md': '---\nload: reference\nwhen: "<script>alert(1)</script> 할 때"\n---\n\n# x\n' } });
  const base = await getAs(s, cookie, '/s/base');
  assert.equal(base.status, 200);
  assert.match(base.text, /<div class="doc">\s*<h1>base<\/h1>/);
  assert.match(base.text, /<td class="name"><a href="\/s\/base\/00-alpha\.md">00-alpha\.md<\/a><\/td>/);
  assert.ok(!base.text.includes('>rules/base/00-alpha.md<'));
  assert.match(base.text, /<span class="k">always<\/span>/);
  assert.match(base.text, /<span class="k ref">reference<\/span>/);
  assert.ok(base.text.includes('베타 작업을 할 때'));
  assert.ok(base.text.includes('&lt;script&gt;alert(1)&lt;/script&gt; 할 때'));
  assert.ok(!base.text.includes('<script>alert'));
  assert.ok(base.text.includes('href="/s/base/SETUP.md"'));
  assert.ok(!base.text.includes('<th>분류</th>'), '파일 분류가 없는 스택은 분류 칸을 두지 않는다');
  const orca = (await getAs(s, cookie, '/s/orca')).text;
  assert.ok(orca.includes('<th>분류</th>'));
  assert.match(orca, /<td><span class="tag">orca<\/span><\/td>/);
  assert.ok(orca.includes('바꾸는 절'));
  assert.ok(orca.includes('워크트리는 저장소 안에'));
  assert.ok(orca.includes('href="/s/base/02-git.md"'));
  assert.equal((await getAs(s, cookie, '/s/nope')).status, 404);
  assert.equal((await getAs(s, cookie, '/s/empty')).status, 404);
  const anon = await s.req('/s/base');
  assert.equal(anon.status, 200, '보기는 로그인 없이 된다');
  assert.ok(!anon.text.includes('href="/edit/'));
  assert.ok(!anon.text.includes('/new?dir='));
});

test('스킬·서브에이전트·MCP 탭은 카드 목록을 보이고 블록 상세로 보낸다', async t => {
  const { s, cookie } = await seeded(t);
  s.store.commit({ ...META, changes: { 'agents/xss.md': '---\nname: xss\ndescription: "<img src=x onerror=alert(1)>"\n---\n' } });
  const skills = (await getAs(s, cookie, '/skills')).text;
  assert.match(skills, /<a class="card" href="\/skills\/demo-skill">/);
  assert.ok(skills.includes('데모'));
  assert.match(skills, /<a class="card" href="\/skills\/cat-skill">/);
  const agents = (await getAs(s, cookie, '/agents')).text;
  assert.match(agents, /<a class="card" href="\/agents\/code-reviewer">/);
  assert.ok(agents.includes('검토'));
  assert.ok(agents.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!agents.includes('<img'));
  const mcp = (await getAs(s, cookie, '/mcp')).text;
  assert.match(mcp, /<a class="card" href="\/mcp\/gitlab">/);
  assert.ok(mcp.includes('GITLAB_TOKEN'));
  assert.ok(mcp.includes('반영할 때 README 로 만듦'));
  const anon = await s.req('/skills');
  assert.equal(anon.status, 200);
  assert.ok(!anon.text.includes('/new?dir='));
});

test('파일 보기: .md 는 렌더링하고 frontmatter 는 칩으로, ?raw=1 이면 원문, 빵부스러기와 버튼', async t => {
  const { s, cookie } = await seeded(t);
  const r = (await getAs(s, cookie, '/s/base/01-beta.md')).text;
  assert.match(r, /<nav class="crumbs"><a href="\/">스택<\/a><\/nav>/);
  assert.match(r, /<h1><span class="nm" title="base">base<\/span><\/h1>/);
  assert.match(r, /<code class="path">rules\/base\/01-beta\.md<\/code>/);
  assert.match(r, /<div class="doc">\s*<h1>beta<\/h1>\s*<p>B1<\/p>/);
  assert.match(r, /<span class="pill k ref">reference<\/span>/);
  assert.match(r, /<span class="pill"><b>when<\/b> 베타 작업을 할 때<\/span>/);
  assert.ok(!r.includes('load: reference'));
  assert.ok(r.includes('href="/s/base/01-beta.md?raw=1"'));
  assert.ok(r.includes('href="/edit/rules/base/01-beta.md"'));
  assert.ok(r.includes('href="/history/rules/base/01-beta.md"'));
  assert.ok(r.includes('href="/raw/rules/base/01-beta.md"'));
  const raw = (await getAs(s, cookie, '/s/base/01-beta.md?raw=1')).text;
  assert.match(raw, /<pre class="file">---\nload: reference\nwhen: &quot;베타 작업을 할 때&quot;\n---/);
  assert.ok(!raw.includes('<div class="doc">'));
  assert.ok(raw.includes('href="/s/base/01-beta.md"'));
  const json = (await getAs(s, cookie, '/mcp/gitlab/server.json')).text;
  assert.match(json, /<pre class="file">\{/);
  assert.match(json, /<nav class="crumbs"><a href="\/mcp">MCP<\/a><\/nav>/);
});

test('파일 보기: 마크다운 안의 HTML·위험한 링크는 글자로, 상대 링크는 서버 주소로', async t => {
  const { s, cookie } = await seeded(t);
  s.store.commit({
    ...META,
    changes: { 'rules/base/03-x.md': '---\nload: always\n---\n\n# x\n\n<script>alert(1)</script> [옆](02-git.md) [나쁨](javascript:alert(1)) [밖](../../../etc/passwd)\n' },
  });
  const r = (await getAs(s, cookie, '/s/base/03-x.md')).text;
  assert.ok(r.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!r.includes('<script>alert'));
  assert.ok(r.includes('<a href="/s/base/02-git.md">옆</a>'));
  assert.ok(r.includes('[나쁨](javascript:alert(1))'));
  assert.ok(!r.includes('href="javascript'));
  assert.ok(r.includes('[밖](../../../etc/passwd)'));
});

test('정적 파일: 블록 찾기와 / 키, 휴대폰 폭에서 한 단으로', async t => {
  const s = await startApp(t);
  const js = (await s.req('/static/app.js')).text;
  assert.match(js, /data-side-search/);
  assert.match(js, /event\.key === '\/'/);
  const css = (await s.req('/static/app.css')).text;
  assert.match(css, /white-space: pre-wrap/);
  assert.match(css, /overflow-wrap: anywhere/);
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /prefers-color-scheme: dark/);
});

test('알림 상자는 alert 이고, warn 은 배지·칩의 색 수식어로만 남아 상자 모양이 새지 않는다', async t => {
  const { s, cookie } = await seeded(t);
  // 주석을 걷고 본다. 주석 안의 「.warn」 설명이 걸리지 않게.
  const css = (await s.req('/static/app.css')).text.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /^\.alert \{/m);
  // 단독 .warn 선택자(.warn, p.warn, .top .warn, a, .warn 등)가 상자 모양을 주면 .badge.warn·.k.warn 이 상자처럼 커진다. 다른 클래스와 붙은 조합(.badge.warn, .warn.x)은 걸리지 않는다.
  assert.doesNotMatch(css, /(^|[\s,}>+~])([a-z][\w-]*)?\.warn(?![-\w.])(?=[^{}]*\{)/m);
  const page = (await getAs(s, cookie, '/tokens')).text;
  assert.match(page, /<p class="alert" data-scope-warning hidden>/);
  assert.ok(!page.includes('class="warn"'));
});

test('서버가 그리는 HTML 에 단독 class="warn" 이 없다(알림 상자는 alert)', () => {
  const dirs = [new URL('../src/web/', import.meta.url), new URL('../static/', import.meta.url)];
  const hits = [];
  for (const dir of dirs) {
    for (const name of fs.readdirSync(dir).filter(n => n.endsWith('.js'))) {
      const text = fs.readFileSync(new URL(name, dir), 'utf8');
      for (const m of text.matchAll(/class\s*=\s*["'`]\s*warn\s*["'`]/g)) hits.push(`${name}: ${m[0]}`);
    }
  }
  assert.deepEqual(hits, []);
});

test('목록 카드는 도메인 스택을 도구 이름과 도메인 꼬리표로 나눠 보인다', async t => {
  const s = await startApp(t);
  s.store.commit({ ...META, changes: { 'rules/deploy-package__gitlab.develma.com/00-a.md': '---\nload: always\n---\n# a\n' } });
  const home = (await s.req('/')).text;
  assert.match(home, /<span class="nm" title="deploy-package__gitlab\.develma\.com">deploy-package<\/span><span class="domain">gitlab\.develma\.com<\/span>/);
});

test('상단 바에 전체 파일·내보내기·설정이 없고 사용법(/usage)이 있다', async t => {
  const { s, cookie } = await seeded(t);
  const home = (await getAs(s, cookie, '/')).text;
  const top = home.slice(home.indexOf('<header'), home.indexOf('</header>'));
  assert.ok(!top.includes('/export.tar.gz'));
  assert.ok(!home.includes('전체 파일'));
  assert.ok(!top.includes('href="/settings"'));
  assert.ok(top.includes('href="/usage"'));
  assert.ok(!top.includes('href="/llms.txt"'));
});

test('로고: 상단 바의 마크는 이름이 붙은 홈 링크이고 그림은 장식이다', async t => {
  const { s } = await seeded(t);
  const home = (await s.req('/')).text;
  assert.match(home, /<header class="top">\s*<a class="brand" href="\/" aria-label="Guideline"><svg [^>]*aria-hidden="true"/);
});

test('로고: 가운데 패널 화면(로그인·오류)은 테마별 로고를 홈 링크로 보이고, 내보내기 폼 틀에는 없다', async t => {
  const s = await startApp(t);
  const logo = /<a class="logo" href="\/"><picture><source media="\(prefers-color-scheme: dark\)" srcset="\/static\/logo-dark\.svg"><img src="\/static\/logo-light\.svg" width="\d+" height="\d+" alt="Guideline"><\/picture><\/a>/;
  assert.match((await s.req('/login')).text, logo);
  assert.match((await s.req('/nope')).text, logo);
  assert.doesNotMatch((await s.req('/')).text, logo);
  assert.doesNotMatch(page({ title: 'x', body: '', nav: false, wide: true }), logo);
});

test('파비콘: 모든 화면이 걸고, 건 주소는 모두 로그인 없이 그림으로 열린다', async t => {
  const s = await startApp(t, { config: testConfig({ publicRead: false }) });
  const loginPage = (await s.req('/login')).text;
  const icons = [...loginPage.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]* href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(icons, ['/static/favicon-32.png', '/static/favicon.svg', '/static/apple-touch-icon.png']);
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  // /favicon.ico 는 link 를 못 거는 화면(/llms.txt, 원문)에서 브라우저가 스스로 찾는 주소다.
  for (const href of [...icons, '/favicon.ico', '/static/logo-light.svg', '/static/logo-dark.svg']) {
    const r = await s.req(href);
    assert.equal(r.status, 200, href);
    const svg = href.endsWith('.svg');
    assert.equal(r.headers['content-type'], svg ? 'image/svg+xml' : 'image/png', href);
    assert.ok(svg ? r.text.startsWith('<svg ') : r.body.subarray(0, 4).equals(PNG), href);
  }
});

test('목록 화면에는 사이드바도 3단 틀도 없다', async t => {
  const { s, cookie } = await seeded(t);
  for (const p of ['/', '/skills', '/agents', '/mcp']) {
    const page = (await getAs(s, cookie, p)).text;
    assert.ok(!page.includes('class="side"'), p);
    assert.ok(!page.includes('class="detail'), p);
  }
});

test('사용법 화면은 llms.txt 를 렌더링하고 링크 복사 버튼에 PUBLIC_URL 의 llms.txt 를 단다', async t => {
  const s = await startApp(t);
  const r = await s.req('/usage');
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('data-copy="http://guideline.test/llms.txt"'));
  assert.ok(r.text.includes('링크 복사'));
  assert.ok(r.text.includes('href="/llms.txt"'));
  assert.match(r.text, /<div class="doc">\s*<h1>/);
  assert.match(r.text, /<a class="on" href="\/usage" aria-current="page">사용법<\/a>/);
});

test('비공개 서버에서도 사용법은 로그인 없이 열리고, 로그인 화면은 /usage 로 안내한다', async t => {
  const s = await startApp(t, { config: testConfig({ publicRead: false }) });
  assert.equal((await s.req('/usage')).status, 200);
  assert.match((await s.req('/login')).text, /href="\/usage"/);
});
