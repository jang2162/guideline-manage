/**
 * 웹 화면을 찍어 `temp/captures/` 에 둔다. 이미지마다 이름이 같은 웹 캡처(`.html`)가 함께 나온다. 폴더 안의 경로가 Capturebound 의 화면 키다(CONTRIBUTING.md 의 Screen captures).
 *
 * 코드가 같으면 그림도 같아야 한다. 조금이라도 다르면 고치지 않은 화면이 새 버전으로 올라간다. 그래서 서버와 브라우저의 시계를 세운다.
 * 자료는 모두 지어낸 것이다. 올린 캡처는 지울 수 없으니 운영 서버의 지침을 넣지 않는다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { saveWebCapture } from 'capturebound/web';
import { chromium } from 'playwright';
import { login, request, startApp, testConfig } from './helpers.js';
import { testDb } from './pg.js';

const OUT = fileURLToPath(new URL('../../temp/captures', import.meta.url));
const ORIGIN = 'https://guideline.example.com';
/** 폰은 2배로 찍는다. 3배면 긴 화면(사용법)이 서버가 받는 크기를 넘는다. */
const PROFILES = {
  'desktop-1440': { viewport: { width: 1440, height: 900 } },
  'mobile-390': { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
};
/** 자료의 첫 시각. */
const SEEDED = Date.parse('2026-01-05T01:00:00Z');

/** 화면 키와 주소. 키는 한 번 올리면 바꾸지 않는다. 이름은 capturebound.yaml 에 적는다. `form` 은 고르기 폼의 주소다. */
const SHOTS = [
  ['login', '/login'],
  ['stacks', '/'],
  ['stack', '/s/web'],
  ['stack/file', '/s/web/00-layout.md'],
  ['skills', '/skills'],
  ['skill', '/skills/release-notes'],
  ['mcp', '/mcp'],
  ['docs', '/docs'],
  ['add', '/add?kind=stack'],
  ['new-file', '/new?dir=rules%2Fweb'],
  ['edit', '/edit/rules/web/00-layout.md'],
  ['settings', '/settings/stack/web'],
  ['proposals', '/proposals'],
  ['proposal', '/proposals/2'],
  ['history', '/history'],
  ['revision', '/r/3'],
  ['tokens', '/tokens'],
  ['usage', '/usage'],
  ['pick', 'form'],
  ['error', '/s/nothing-here'],
  ['setup', '/setup'],
  ['recover', '/recover'],
  ['security', '/security'],
  ['cli-login', 'cli'],
];
/** 로그인하지 않고 찍는 것. */
const ANONYMOUS = new Set(['login', 'setup', 'recover']);
/** 확인 코드는 찍을 때마다 다르다. */
const CODE = 'K7QF-2M9T';

const rule = (load, title, body, when) => `---\nload: ${load}\n${when ? `when: "${when}"\n` : ''}---\n\n# ${title}\n\n${body}\n`;
const why = (text, reason, how) => `## ${text}\n\n- **Why:** ${reason}\n- **How to apply:** ${how}\n`;
const LAYOUT = rule('reference', '화면의 배치', why('목록은 한 줄에 하나씩 둔다', '카드로 나누면 좁은 화면에서 순서를 알 수 없다.', '제목, 상태, 시각의 순서로 둔다.\n\n```tsx\n<List items={books} />\n```'), '새 화면을 만들거나 배치를 바꿀 때');
const FIRST = {
  'rules/base/README.md': '---\ncategories: [common]\nlabel: "공통"\nwhen: "모든 프로젝트"\n---\n\n# 공통\n\n어느 저장소에서나 참인 규칙이다.\n',
  'rules/base/00-commit.md': rule('always', '커밋', why('한 커밋에는 한 가지 일만 담는다', '섞으면 하나만 되돌릴 수 없다.', '고치다 찾은 다른 문제는 따로 커밋한다.')),
  'rules/base/01-tests.md': rule('always', '시험', why('고친 뒤에는 시험을 돌린다', '돌리지 않은 시험은 아무것도 알려 주지 않는다.', '`pnpm test` 를 돌리고 개수를 적는다.')),
  'rules/web/README.md': '---\ncategories: [web]\nlabel: "웹 화면"\nwhen: "브라우저 화면이 있는 프로젝트"\n---\n\n# 웹 화면\n\n책방 앱들의 화면을 만들 때 쓰는 규칙이다.\n',
  'rules/web/00-layout.md': LAYOUT,
  'rules/web/01-color.md': rule('reference', '색', why('색만으로 상태를 알리지 않는다', '색을 가리지 못하는 사람이 있다.', '글이나 아이콘을 함께 둔다.'), '색을 고를 때'),
  'rules/api/README.md': '---\ncategories: [server]\nlabel: "API"\nwhen: "HTTP API 를 내는 프로젝트"\n---\n\n# API\n\n주소와 오류의 모양을 정한다.\n',
  'rules/api/00-errors.md': rule('reference', '오류', why('오류에는 고칠 방법을 적는다', '번호만 보고는 무엇을 할지 알 수 없다.', '한 문장으로 다음 할 일을 적는다.'), '오류를 새로 낼 때'),
};
const SECOND = {
  'skills/release-notes/SKILL.md': '---\nname: release-notes\ndescription: 바뀐 것을 모아 릴리스 노트를 쓴다. "릴리스 노트 써 줘" 같은 요청에 쓴다.\n---\n\n# 릴리스 노트\n\n1. 지난 태그 뒤의 커밋을 읽는다.\n2. 사람이 알아챌 변화만 고른다.\n',
  'skills/release-notes/example.md': '# 예시\n\n- 책 목록에서 저자로 찾을 수 있습니다.\n',
  'docs/authoring.md': '# 지침을 쓰는 법\n\n규칙 하나에는 까닭과 할 일을 함께 적는다.\n',
  'mcp/book-search/README.md': '---\nlabel: "책 찾기"\nwhen: "책 자료를 찾아야 할 때"\n---\n\n# 책 찾기\n\n제목과 저자로 책을 찾는다.\n',
  'mcp/book-search/server.json': '{\n  "type": "stdio",\n  "command": "npx",\n  "args": ["-y", "book-search-mcp@1.0.0"]\n}\n',
};

/** 부를 때마다 1분씩 가는 시계. 자료를 다 넣으면 그 시각에 세운다. 더 뒤로 보내면 고르기 폼이 만료된다. */
function captureClock() {
  let at = SEEDED;
  let stopped = false;
  return Object.assign(() => new Date(stopped ? at : (at += 60_000)), { stop: () => { stopped = true; } });
}

/** 지어낸 자료를 넣고 고르기 폼의 주소와 쿠키를 돌려준다. */
async function seed(s) {
  const by = { author: 'design-laptop', source: 'proposal' };
  await s.store.commit({ ...by, message: '첫 규칙을 옮긴다', changes: FIRST });
  await s.store.commit({ ...by, message: '스킬과 문서를 더한다', changes: SECOND });
  await s.store.commit({ ...by, author: 'admin', source: 'web', message: '목록의 순서를 분명히 적는다', changes: { 'rules/web/00-layout.md': LAYOUT.replace('제목, 상태, 시각의 순서로', '제목, 저자, 상태의 순서로') } });
  const head = await s.store.headHashes();
  const change = (p, text) => ({ path: p, content: Buffer.from(text), base: head.get(p) ?? null });
  const color = FIRST['rules/web/01-color.md'];
  const tests = FIRST['rules/base/01-tests.md'];
  const laptop = await s.tokens.issue({ name: 'design-laptop', scope: 'propose' });
  const cli = await s.tokens.issue({ name: 'bookshop-ci', scope: 'read' });
  const from = { author: 'design-laptop', tokenId: laptop.id };
  const done = await s.proposals.create({ ...from, title: '시험 개수를 적는 까닭', project: 'bookshop', changes: [change('rules/base/01-tests.md', tests.replace('개수를 적는다', '돌린 개수를 보고에 적는다'))] });
  await s.proposals.accept(done, { author: 'admin' });
  await s.proposals.create({
    ...from, title: '어두운 화면의 색 규칙', project: 'bookshop', description: '책방 앱에서 어두운 화면을 만들며 나온 규칙입니다.',
    changes: [change('rules/web/01-color.md', color.replace('글이나 아이콘을 함께 둔다.', '글이나 아이콘을 함께 둔다. 어두운 화면에서도 확인한다.')), change('rules/web/02-dark.md', rule('reference', '어두운 화면', why('배경을 완전한 검정으로 두지 않는다', '글자의 가장자리가 번져 보인다.', '회색 계열의 토큰을 쓴다.'), '어두운 화면을 만들 때'))],
  });
  const item = (id, stack, load, state, lockState) => ({ kind: 'rule', id, stack, load, state, lockState });
  const body = {
    formVersion: 2, mode: 'project', revision: 4,
    project: { name: 'bookshop', path: '/home/user/bookshop', form: 'ruler', instructionFiles: [], agents: ['claude', 'codex'], isNew: false, gitRepo: true, dirty: false },
    items: [item('rules/base/00-commit.md', 'base', 'always', 'same', 'current'), item('rules/base/01-tests.md', 'base', 'always', 'different', 'local'), item('rules/web/00-layout.md', 'web', 'reference', 'same', 'current'), item('rules/web/01-color.md', 'web', 'reference', 'same', 'current')],
    overrides: [], diffs: {}, required: ['rules/base'],
  };
  const made = await s.req('/api/v1/forms', { method: 'POST', auth: cli.token, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  assert.equal(made.status, 201, made.text);
  // 링크는 폼의 쿠키를 주고 옮겨 보낸다. 옮긴 요청은 context.route 가 잡지 못해 여기서 먼저 연다.
  const { pathname, search } = new URL(made.json().url);
  const opened = await s.req(pathname + search);
  return { path: opened.headers.location, cookie: opened.headers['set-cookie'][0].split(';')[0] };
}

/** 요청을 앱에 넘기는 탭. 바깥으로 나가는 요청은 막는다. */
async function open(browser, s, options, cookies, now) {
  const context = await browser.newContext({ ...options, baseURL: ORIGIN, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
  await context.addCookies(cookies.map(c => ({ name: c.slice(0, c.indexOf('=')), value: c.slice(c.indexOf('=') + 1), url: ORIGIN })));
  await context.route('**/*', async route => {
    const r = route.request();
    const url = new URL(r.url());
    if (url.origin !== ORIGIN) return route.abort();
    const res = await request(s.base, url.pathname + url.search, { method: r.method(), headers: { ...await r.allHeaders(), host: url.host }, body: r.postDataBuffer() ?? undefined });
    return route.fulfill({ status: res.status, headers: res.headers, body: res.body });
  });
  const page = await context.newPage();
  await page.clock.setFixedTime(now());
  return page;
}

/** 그림과 글꼴이 다 오고 움직임이 멎은 뒤에, 창을 화면의 길이로 늘려 찍는다. fullPage 는 폰에서 찍는 동안 폭이 바뀐다. */
async function snap(page, file) {
  // 앱의 스크립트가 늦게 돌면 networkidle 이 먼저 와서 서버가 그린 화면이 찍히고도 성공으로 끝난다. React 가 이어받기를 마쳐야 isDehydrated 가 거짓이 된다.
  await page.waitForFunction(() => {
    const app = document.getElementById('app');
    const key = Object.keys(app).find(k => k.startsWith('__reactContainer$'));
    return key && app[key].stateNode.current.memoizedState.isDehydrated === false;
  });
  await page.waitForLoadState('networkidle');
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, i => i.decode().catch(() => undefined)));
    // 버전이 그대로 찍히면 릴리스마다 모든 화면이 바뀐 것으로 올라간다.
    for (const e of document.querySelectorAll('header *')) if (!e.children.length && /^v\d+\.\d+\.\d+/.test(e.textContent)) e.textContent = 'v1.0.0';
  });
  const { width, height } = page.viewportSize();
  await page.setViewportSize({ width, height: Math.max(height, await page.evaluate(() => document.documentElement.scrollHeight)) });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file, animations: 'disabled' });
  await saveWebCapture(page, file);
}

test('captures', async t => {
  const now = captureClock();
  const s = await startApp(t, { now, config: testConfig({ publicUrl: new URL(ORIGIN) }) });
  const form = await seed(s);
  now.stop();
  const session = await login(s);
  // 첫 설정은 계정이 없는 서버에만 있다.
  const fresh = await startApp(t, { now, db: await testDb(t, { account: false }), config: testConfig({ publicUrl: new URL(ORIGIN), publicRead: null }) });
  const asked = await s.req('/api/v1/cli/logins', { method: 'POST', body: JSON.stringify({ callback: 'http://127.0.0.1:5555/cb', state: 's'.repeat(22), challenge: 'c'.repeat(43), name: 'minas-macbook' }), headers: { 'Content-Type': 'application/json' } });
  const cli = new URL(asked.json().url);
  const paths = { form: form.path, cli: cli.pathname + cli.search };
  // 바뀐 자리만 다시 그리면 그림이 오는 순서에 따라 가장자리의 색이 1~2 달라진다.
  const browser = await chromium.launch({ args: ['--disable-partial-raster', '--num-raster-threads=1', '--disable-gpu'] });
  t.after(() => browser.close());
  // 폴더를 지우지 않고 덮어쓴다. 화면을 목록에서 뺐으면 그 파일은 손으로 지운다.
  await Promise.all(Object.entries(PROFILES).map(async ([profile, options]) => {
    for (const [key, at] of SHOTS) {
      const page = await open(browser, key === 'setup' ? fresh : s, options, ANONYMOUS.has(key) ? [] : [...session.split('; '), form.cookie], now);
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      await page.goto(paths[at] ?? at);
      if (key === 'cli-login') await page.locator('.login-code').evaluate((e, code) => { e.textContent = code; }, CODE);
      await snap(page, `${OUT}/${key}~${profile}.png`);
      assert.deepEqual(errors, [], key);
      await page.context().close();
    }
  }));
});
