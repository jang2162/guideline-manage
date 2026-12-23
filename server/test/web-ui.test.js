import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeRichDocsRepo, filesOf } from '../../cli/test/helpers.js';
import { startApp, login, getAs, testConfig, META } from './helpers.js';
import { read, blockPanel, filePanel, crumbs } from './page.js';
import { page } from '../src/web/layout.js';

async function seeded(t) {
  const root = makeRichDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const s = await startApp(t);
  s.store.commit({ ...META, source: 'import', changes: filesOf(root) });
  return { s, cookie: await login(s) };
}

const at = async (s, cookie, p) => read((await getAs(s, cookie, p)).text);
/** 상단 메뉴의 항목(「스택 3」). on 이면 지금 화면으로 표시돼 있어야 한다. */
function tab(page, name, href, on = false) {
  const link = page.get('banner').get('link', name);
  assert.equal(link.href, href, name);
  assert.equal(link.current, on, `${name} 의 지금 화면 표시`);
}

test('틀: 탭 넷에 개수를 보이고 지금 탭을 켠다', async t => {
  const { s, cookie } = await seeded(t);
  const home = await at(s, cookie, '/');
  tab(home, '스택 3', '/', true);
  tab(home, '스킬 2', '/skills');
  tab(home, '서브에이전트 1', '/agents');
  tab(home, 'MCP 5', '/mcp');
  tab(home, '문서 0', '/docs');
  for (const util of ['/history', '/tokens']) assert.ok(home.link(util), util);
  assert.equal(home.forms('/logout').length, 1);
  const menu = home.get('banner').all('link', /^(문서|스택) /).map(n => n.href);
  assert.deepEqual(menu, ['/docs', '/'], '문서 탭이 맨 앞');
  const skill = await at(s, cookie, '/skills/demo-skill/SKILL.md');
  tab(skill, '스킬 2', '/skills', true);
  tab(skill, '스택 3', '/');
  tab(await at(s, cookie, '/mcp/gitlab'), 'MCP 5', '/mcp', true);
  tab(await at(s, cookie, '/agents/code-reviewer'), '서브에이전트 1', '/agents', true);
});

test('틀: 상단 바 맨 오른쪽에 서버 버전을 보인다(로그인하지 않아도)', async t => {
  const { s } = await seeded(t);
  const { version } = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(read((await s.req('/')).text).get('banner').text.endsWith(`v${version}`));
});

test('틀: 탭 개수는 새 리비전을 따라간다', async t => {
  const { s, cookie } = await seeded(t);
  tab(await at(s, cookie, '/'), '스택 3', '/', true);
  s.store.commit({ ...META, changes: { 'rules/new/00-x.md': '---\nload: always\n---\n\n# x\n' } });
  tab(await at(s, cookie, '/'), '스택 4', '/', true);
});

test('틀: 블록 상세의 왼쪽은 같은 종류 블록 목록과 찾기 칸, 지금 블록을 강조한다', async t => {
  const { s, cookie } = await seeded(t);
  const page = await at(s, cookie, '/s/base/02-git.md');
  const blocks = blockPanel(page);
  assert.ok(blocks.get('searchbox').name);
  assert.match(blocks.link('/s/base').text, /^base/);
  assert.equal(blocks.link('/s/base').current, true);
  assert.equal(blocks.link('/s/demo').current, false);
  assert.equal(blocks.link('/skills/demo-skill'), null);
  const file = filePanel(page).link('/s/base/02-git.md');
  assert.equal(file.current, true);
  assert.match(file.text, /02-git\.md/);
  const skill = blockPanel(await at(s, cookie, '/skills/demo-skill'));
  assert.equal(skill.link('/skills/demo-skill').current, true);
  assert.equal(skill.link('/s/base'), null);
});

test('틀: 이력·리비전·토큰 화면에는 켜진 탭이 없고, 편집 화면은 블록의 탭과 빵부스러기', async t => {
  const { s, cookie } = await seeded(t);
  const current = page => page.get('banner').all('link').filter(n => n.current).map(n => n.name);
  for (const [p, on] of [['/history', ['이력']], ['/history/rules/base/02-git.md', ['이력']], ['/r/1', ['이력']], ['/tokens', ['토큰']]]) {
    const page = await at(s, cookie, p);
    assert.deepEqual(current(page), on, p);
    tab(page, '스택 3', '/');
  }
  const edit = await at(s, cookie, '/edit/rules/base/02-git.md');
  tab(edit, '스택 3', '/', true);
  assert.deepEqual(crumbs(edit), [['스택', '/'], ['base', '/s/base']]);
});

test('로그인·오류 화면은 틀 없이 그린다', async t => {
  const { s, cookie } = await seeded(t);
  assert.equal(read((await s.req('/login')).text).all('banner').length, 0);
  const missing = await getAs(s, cookie, '/s/base/nope.md');
  assert.equal(missing.status, 404);
  assert.equal(read(missing.text).all('banner').length, 0);
});

test('홈은 숫자 요약, 분류 칩, 스택 카드(첫 문장·파일 수·칸 수·분류·세팅 문서·경고)를 보인다', async t => {
  const { s, cookie } = await seeded(t);
  s.store.commit({ ...META, changes: { 'rules/demo/README.md': '---\ncategories: [데모]\n---\n\n# demo\n\n<script>alert(1)</script> 데모 스택이다. 둘째 문장.\n' } });
  const r = (await getAs(s, cookie, '/')).text;
  assert.ok(!r.includes('<script>alert'));
  const main = read(r).get('main');
  assert.match(main.text, /3 스택 6 지침 파일 2 스킬 5 MCP 최신 r2/);
  assert.equal(main.get('link', 'r2').href, '/r/2');
  const card = name => main.link(`/s/${name}`).text;
  for (const bit of ['3개', 'always 2', 'reference 1', '공통', '세팅 문서']) assert.ok(card('base').includes(bit), bit);
  assert.ok(card('demo').includes('<script>alert(1)</script> 데모 스택이다.'));
  assert.ok(!card('demo').includes('둘째 문장'));
  assert.match(card('demo'), /경고 1/);
  assert.match(card('orca'), /경고 1/);
  assert.equal(main.get('link', '전체').href, '/');
  const filtered = (await at(s, cookie, `/?cat=${encodeURIComponent('공통')}`)).get('main');
  assert.ok(filtered.link('/s/base'));
  assert.equal(filtered.link('/s/demo'), null);
  assert.equal(filtered.get('navigation', '분류').get('link', '공통').href, '/?cat=%EA%B3%B5%ED%86%B5');
});

test('스택 상세는 README 를 렌더링하고, 아래에 파일 표·세팅 문서·바꿈 표를 보인다', async t => {
  const { s, cookie } = await seeded(t);
  s.store.commit({ ...META, changes: { 'rules/base/03-xss.md': '---\nload: reference\nwhen: "<script>alert(1)</script> 할 때"\n---\n\n# x\n' } });
  const r = await getAs(s, cookie, '/s/base');
  assert.equal(r.status, 200);
  assert.ok(!r.text.includes('<script>alert'));
  const base = read(r.text).get('main');
  assert.equal(base.all('heading', 'base').length, 2, '블록 이름과 README 의 제목');
  const files = base.all('table').find(x => x.all('columnheader', '파일').length);
  const row = name => files.all('row').find(x => x.all('link', name).length);
  assert.equal(row('00-alpha.md').get('link').href, '/s/base/00-alpha.md');
  assert.match(row('00-alpha.md').text, /always/);
  assert.match(row('01-beta.md').text, /reference 베타 작업을 할 때/);
  assert.match(row('03-xss.md').text, /<script>alert\(1\)<\/script> 할 때/);
  assert.equal(files.all('columnheader', '분류').length, 0, '파일 분류가 없는 스택은 분류 칸을 두지 않는다');
  assert.ok(base.link('/s/base/SETUP.md'));
  const orca = (await at(s, cookie, '/s/orca')).get('main');
  const orcaFiles = orca.all('table').find(x => x.all('columnheader', '분류').length);
  assert.ok(orcaFiles.all('row').some(x => / orca$/.test(x.text)));
  assert.ok(orca.text.includes('바꾸는 절'));
  assert.ok(orca.text.includes('워크트리는 저장소 안에'));
  assert.ok(orca.link('/s/base/02-git.md'));
  assert.equal((await getAs(s, cookie, '/s/nope')).status, 404);
  assert.equal((await getAs(s, cookie, '/s/empty')).status, 404);
  const anon = await s.req('/s/base');
  assert.equal(anon.status, 200, '보기는 로그인 없이 된다');
  assert.ok(!read(anon.text).hrefs.some(h => h.startsWith('/edit/') || h.startsWith('/new?dir=')));
});

test('스킬·서브에이전트·MCP 탭은 카드 목록을 보이고 블록 상세로 보낸다', async t => {
  const { s, cookie } = await seeded(t);
  s.store.commit({ ...META, changes: { 'agents/xss.md': '---\nname: xss\ndescription: "<img src=x onerror=alert(1)>"\n---\n' } });
  const skills = (await at(s, cookie, '/skills')).get('main');
  assert.match(skills.link('/skills/demo-skill').text, /데모/);
  assert.ok(skills.link('/skills/cat-skill'));
  const raw = (await getAs(s, cookie, '/agents')).text;
  assert.ok(!raw.includes('<img src=x'));
  const agents = read(raw).get('main');
  assert.match(agents.link('/agents/code-reviewer').text, /검토/);
  assert.match(agents.link('/agents/xss').text, /<img src=x onerror=alert\(1\)>/);
  const mcp = (await at(s, cookie, '/mcp')).get('main');
  assert.match(mcp.link('/mcp/gitlab').text, /GITLAB_TOKEN/);
  assert.match(mcp.text, /반영할 때 README 로 만듦/);
  const anon = await s.req('/skills');
  assert.equal(anon.status, 200);
  assert.ok(!anon.text.includes('/new?dir='));
});

test('파일 보기: .md 는 렌더링하고 frontmatter 는 칩으로, ?raw=1 이면 원문, 빵부스러기와 버튼', async t => {
  const { s, cookie } = await seeded(t);
  const page = await at(s, cookie, '/s/base/01-beta.md');
  const main = page.get('main');
  assert.deepEqual(crumbs(page), [['스택', '/']]);
  assert.equal(main.all('heading')[0].name, 'base');
  assert.ok(main.all('heading', 'beta').length);
  assert.match(main.text, /rules\/base\/01-beta\.md reference when 베타 작업을 할 때/);
  assert.match(main.text, /beta B1/);
  assert.ok(!main.text.includes('load: reference'));
  for (const href of ['/s/base/01-beta.md?raw=1', '/edit/rules/base/01-beta.md', '/history/rules/base/01-beta.md', '/raw/rules/base/01-beta.md']) assert.ok(main.link(href), href);
  const raw = (await at(s, cookie, '/s/base/01-beta.md?raw=1')).get('main');
  assert.match(raw.text, /--- load: reference when: "베타 작업을 할 때" ---/);
  assert.equal(raw.all('heading', 'beta').length, 0);
  assert.ok(raw.link('/s/base/01-beta.md'));
  const json = await at(s, cookie, '/mcp/gitlab/server.json');
  assert.ok(json.get('main').text.includes('{'));
  assert.deepEqual(crumbs(json), [['MCP', '/mcp']]);
});

test('파일 보기: 마크다운 안의 HTML·위험한 링크는 글자로, 상대 링크는 서버 주소로', async t => {
  const { s, cookie } = await seeded(t);
  s.store.commit({
    ...META,
    changes: { 'rules/base/03-x.md': '---\nload: always\n---\n\n# x\n\n<script>alert(1)</script> [옆](02-git.md) [나쁨](javascript:alert(1)) [밖](../../../etc/passwd)\n' },
  });
  const r = (await getAs(s, cookie, '/s/base/03-x.md')).text;
  assert.ok(!r.includes('<script>alert'));
  const main = read(r).get('main');
  assert.match(main.text, /<script>alert\(1\)<\/script> 옆 \[나쁨\]\(javascript:alert\(1\)\) \[밖\]\(\.\.\/\.\.\/\.\.\/etc\/passwd\)/);
  assert.equal(main.get('link', '옆').href, '/s/base/02-git.md');
  assert.ok(!main.hrefs.some(h => h.startsWith('javascript')));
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
  const s = await startApp(t);
  // 주석을 걷고 본다. 주석 안의 「.warn」 설명이 걸리지 않게.
  const css = (await s.req('/static/app.css')).text.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /^\.alert \{/m);
  // 단독 .warn 선택자(.warn, p.warn, .top .warn, a, .warn 등)가 상자 모양을 주면 .badge.warn·.k.warn 이 상자처럼 커진다. 다른 클래스와 붙은 조합(.badge.warn, .warn.x)은 걸리지 않는다.
  assert.doesNotMatch(css, /(^|[\s,}>+~])([a-z][\w-]*)?\.warn(?![-\w.])(?=[^{}]*\{)/m);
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
  const card = read((await s.req('/')).text).get('main').link('/s/deploy-package__gitlab.develma.com');
  assert.match(card.text, /^deploy-package ?gitlab\.develma\.com/);
  assert.ok(card.find(n => n.attrs.title === 'deploy-package__gitlab.develma.com'), '전체 이름은 title 로');
});

test('상단 바에 전체 파일·내보내기·설정이 없고 사용법(/usage)이 있다', async t => {
  const { s, cookie } = await seeded(t);
  const home = await at(s, cookie, '/');
  const { hrefs } = home.get('banner');
  assert.ok(!home.text.includes('전체 파일'));
  for (const href of ['/export.tar.gz', '/settings', '/llms.txt']) assert.ok(!hrefs.includes(href), href);
  assert.ok(hrefs.includes('/usage'));
});

test('로고: 상단 바의 마크는 이름이 붙은 홈 링크이고 그림은 장식이다', async t => {
  const { s } = await seeded(t);
  const brand = read((await s.req('/')).text).get('banner').all('link')[0];
  assert.equal(brand.name, 'Guideline');
  assert.equal(brand.href, '/');
  assert.equal(brand.find(n => n.tag === 'svg').attrs['aria-hidden'], 'true');
});

test('로고: 가운데 패널 화면(로그인·오류)은 테마별 로고를 홈 링크로 보이고, 내보내기 폼 틀에는 없다', async t => {
  const s = await startApp(t);
  const logo = html => read(html).all('link', 'Guideline').find(n => n.all('img', 'Guideline').length);
  for (const p of ['/login', '/nope']) {
    const link = logo((await s.req(p)).text);
    assert.equal(link.href, '/', p);
    const dark = link.find(n => n.tag === 'source');
    assert.deepEqual([dark.attrs.media, dark.attrs.srcset, link.get('img').attrs.src], ['(prefers-color-scheme: dark)', '/static/logo-dark.svg', '/static/logo-light.svg'], p);
  }
  assert.equal(logo((await s.req('/')).text), undefined);
  assert.equal(logo(page({ title: 'x', body: '', nav: false, wide: true })), undefined);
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
  for (const p of ['/', '/skills', '/agents', '/mcp']) assert.equal((await at(s, cookie, p)).all('complementary').length, 0, p);
});

test('사용법 화면은 llms.txt 를 렌더링하고 링크 복사 버튼에 PUBLIC_URL 의 llms.txt 를 단다', async t => {
  const s = await startApp(t);
  const r = await s.req('/usage');
  assert.equal(r.status, 200);
  const page = read(r.text);
  assert.ok(page.get('main').get('button', '링크 복사'));
  assert.ok(r.text.includes('http://guideline.test/llms.txt'));
  assert.ok(page.link('/llms.txt'));
  assert.ok(page.get('main').all('heading').length > 1, '본문의 제목');
  assert.equal(page.get('banner').get('link', '사용법').current, true);
});

test('비공개 서버에서도 사용법은 로그인 없이 열리고, 로그인 화면은 /usage 로 안내한다', async t => {
  const s = await startApp(t, { config: testConfig({ publicRead: false }) });
  assert.equal((await s.req('/usage')).status, 200);
  assert.match((await s.req('/login')).text, /href="\/usage"/);
});
