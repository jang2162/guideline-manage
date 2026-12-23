import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startApp, login, testConfig, META } from './helpers.js';
import { read } from './page.js';

test('/llms.txt 는 로그인 없이 열리고, 이 서버의 주소로 사용·세팅 방법을 낸다', async t => {
  const s = await startApp(t);
  const r = await s.req('/llms.txt');
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-type'], 'text/plain; charset=utf-8');
  const text = r.text;
  assert.match(text, /^# 지침 서버\n\n> /);
  assert.match(text, /guideline login --server http:\/\/guideline\.test\n/);
  assert.doesNotMatch(text, /\{\{/);
  for (const cmd of ['guideline pick', 'guideline status', 'guideline update', 'guideline pick --new', 'guideline propose', 'guideline source']) assert.ok(text.includes(cmd), cmd);
  for (const kind of ['mcp-build', 'env', 'setup', 'conflict', 'skipped', 'override', 'subagents-off', 'ruler-apply', 'removed-upstream', 'blocked', 'leftover', 'nested-off', 'adopted', 'alias', 'apply', 'root-apply', 'untracked', 'stray-ruler-output', 'override-unchosen', 'no-copy', 'mcp-conflict', 'dev-dependency', 'apply-hook', 'migrated', 'manifest-v3', 'prepare']) {
    assert.ok(text.includes(`\`${kind}\``), `할 일 ${kind}`);
  }
  assert.doesNotMatch(text, /`mcp-local`|`moved`|`new-file`/);
  // 새 배치: 사본은 .guideline/, 생성물은 gitignore, 클론 직후에는 guideline apply
  for (const want of ['guideline apply', '.guideline/rules/<스택>/NN-*.md', '.ruler/ruler.project.toml', '# START guideline generated files', '.guideline/overrides/<스택 경로>/override.md']) assert.ok(text.includes(want), want);
  assert.doesNotMatch(text, /`\.ruler\/<스택>\/override\.md`|사본 자리: /);
  assert.doesNotMatch(text, /old-section|guideline:begin|CLAUDE\.md·AGENTS\.md 형/);
  assert.match(text, /POST http:\/\/guideline\.test\/api\/v1\/proposals/);
  assert.match(text, /guideline pick --source/);
  assert.match(text, /"aliases"/);
  // 개인 범위: pick --local 과 그 할 일, 머신 기본값
  for (const want of ['guideline pick --local', '## 내 머신에서만 (개인 범위)', 'defaults.json', 'info/exclude', 'scope: "personal"']) assert.ok(text.includes(want), want);
  for (const kind of ['setup-personal', 'personal-ignored', 'personal-shadowed', 'personal-revision', 'personal-sync', 'local-bad', 'ruler-leftover', 'override-target', 'unit-write-failed', 'role-missing', 'role-bad']) {
    assert.ok(text.includes(`| \`${kind}\` |`), `할 일 ${kind}`);
  }
  // 개인 역할: 역할 폼과 워크트리 역할 고르기
  for (const want of ['guideline pick --local --role', 'guideline role use']) assert.ok(text.includes(want), want);
});

// CLI 가 로그인과 폼에서 안으로만 부르는 API. 에이전트는 같은 일을 CLI 명령(login·logout·pick)으로 하므로 llms.txt 에 적지 않는다.
const CLI_ONLY = ['DELETE /api/v1/tokens/self', 'POST /api/v1/cli/token', 'POST /api/v1/forms', 'GET /api/v1/forms/{}/result'];

test('llms.txt 의 API 목록은 실제 /api/v1 경로와 같다(CLI 만 쓰는 것 빼고)', async t => {
  const s = await startApp(t);
  const routes = s.app.router.list().filter(r => r.includes(' /api/v1/')).map(r => r.replace(/[:*][^/]+/g, '{}')).sort();
  assert.ok(routes.length > CLI_ONLY.length, `경로 ${routes.length}개`);
  for (const r of CLI_ONLY) assert.ok(routes.includes(r), `없어진 경로가 CLI_ONLY 에 남았다: ${r}`);
  const want = routes.filter(r => !CLI_ONLY.includes(r));
  for (const lang of ['en', 'ko']) {
    const text = fs.readFileSync(new URL(`../../locales/${lang}/templates/llms.txt`, import.meta.url), 'utf8');
    // `GET {{SERVER}}/api/v1/…` 또는 GET 으로 여는 링크 `]({{SERVER}}/api/v1/…)`
    const found = [...text.matchAll(/(?:`([A-Z]+) |\]\()\{\{SERVER\}\}(\/api\/v1\/[^`?)\s]+)/g)].map(m => `${m[1] ?? 'GET'} ${m[2].replace(/<[^>]+>/g, '{}')}`);
    assert.deepEqual([...new Set(found)].sort(), want, lang);
  }
});

test('화면 상단에 사용법(/usage) 링크가 있다', async t => {
  const s = await startApp(t);
  const cookie = await login(s);
  assert.equal(read((await s.req('/', { headers: { Cookie: cookie } })).text).get('banner').get('link', '사용법').href, '/usage');
});

const BROWSER = 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8';
// Claude Code WebFetch 가 보내는 Accept.
const CLAUDE_CODE = 'text/markdown, text/html, */*';
const HINT = '에이전트는 이 서버의 사용법을 /llms.txt 에서 읽는다.';
/** 안내가 본문의 첫 글이고 링크인가. 블록 상세는 틀의 첫 글로 둔다. */
function hasHint(html, p) {
  const page = read(html);
  assert.ok(page.get('main').text.startsWith(HINT), p);
  assert.ok(page.get('main').link('/llms.txt'), p);
}
const ALT = '<link rel="alternate" type="text/markdown" href="/llms.txt" title="llms.txt">';

test('루트 HTML 은 본문 첫머리에 /llms.txt 안내를, head 에 alternate 링크를 두고 Link·Vary 헤더를 단다', async t => {
  const s = await startApp(t);
  const r = await s.req('/');
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-type'], 'text/html; charset=utf-8');
  hasHint(r.text);
  assert.ok(r.text.includes(ALT));
  assert.equal(r.headers.link, '</llms.txt>; rel="alternate"; type="text/markdown"');
  assert.equal(r.headers.vary, 'Accept');
});

test('비공개 서버에서 로그인 없이 루트로 오면 로그인 화면으로 가도 Link 가 달리고 로그인 화면에 안내가 있다', async t => {
  const s = await startApp(t, { config: testConfig({ publicRead: false }) });
  const r = await s.req('/');
  assert.equal(r.status, 303);
  assert.equal(r.headers.link, '</llms.txt>; rel="alternate"; type="text/markdown"');
  assert.equal(r.headers.vary, 'Accept');
  const login = await s.req(r.headers.location);
  hasHint(login.text);
  assert.ok(login.text.includes(ALT));
});

test('다른 화면에도 안내와 alternate 링크가 있다', async t => {
  const s = await startApp(t);
  for (const p of ['/skills', '/usage', '/history', '/nope']) {
    const r = await s.req(p);
    hasHint(r.text, p);
    assert.ok(r.text.includes(ALT), p);
  }
});

test('루트의 Accept 가 HTML 보다 markdown·plain 을 원하면 llms.txt 본문을 준다', async t => {
  for (const publicRead of [true, false]) {
    const s = await startApp(t, { config: testConfig({ publicRead }) });
    const llms = (await s.req('/llms.txt')).text;
    for (const accept of [CLAUDE_CODE, 'text/markdown', 'text/plain', 'text/markdown, text/html;q=0.9', 'text/html;q=0.5, text/plain', 'application/json, text/plain;q=0.1', 'text/plain, text/html', 'text/markdown;q=0.8, text/html;q=0.8']) {
      const r = await s.req('/', { headers: { Accept: accept } });
      assert.equal(r.status, 200, accept);
      assert.equal(r.headers['content-type'], 'text/plain; charset=utf-8', accept);
      assert.equal(r.headers.vary, 'Accept', accept);
      assert.equal(r.text, llms, accept);
    }
  }
});

test('브라우저·*/*·Accept 없음·HTML 이 먼저 적힌 같은 q 는 루트에서 HTML 을 받는다', async t => {
  const s = await startApp(t);
  for (const accept of [BROWSER, '*/*', null, '', 'text/*', 'text/html, text/markdown', 'text/html;q=0.8, text/plain;q=0.8', 'text/plain;q=0', 'application/json', 'text/html;q=0.9, text/*;q=0.1, */*;q=0.95', 'text/html;q=abc, text/plain']) {
    const r = await s.req('/', { headers: accept === null ? {} : { Accept: accept } });
    assert.equal(r.headers['content-type'], 'text/html; charset=utf-8', String(accept));
    assert.equal(r.headers.vary, 'Accept', String(accept));
  }
});

test('prefersText 는 가장 구체적인 범위의 q 로 비교하고, 같은 q 면 먼저 적힌 범위가 이긴다', async () => {
  const { prefersText } = await import('../src/web/negotiate.js');
  assert.equal(prefersText('text/markdown'), true);
  assert.equal(prefersText('text/*, text/html;q=0.5'), true);
  assert.equal(prefersText('*/*;q=0.5, text/plain'), true);
  assert.equal(prefersText('text/plain; charset=utf-8; q=0.7, text/html; q=0.6'), true);
  assert.equal(prefersText('TEXT/PLAIN'), true);
  assert.equal(prefersText(CLAUDE_CODE), true);
  assert.equal(prefersText('text/plain, text/html;q=1'), true);
  assert.equal(prefersText('text/html, text/plain'), false);
  assert.equal(prefersText('*/*'), false);
  assert.equal(prefersText('text/*, text/plain;q=1'), false);
  assert.equal(prefersText('text/*'), false);
  // text/plain 은 */*(셋째)가 아니라 자기 범위(둘째)의 순서로 HTML(*/* 의 셋째) 보다 앞선다.
  assert.equal(prefersText('application/json, text/plain, */*'), true);
  // HTML 은 */* 가 맨 앞이어도 그 순서를 쓴다.
  assert.equal(prefersText('*/*, text/plain'), false);
  // 순서는 처음 맞은 범위가 아니라 q 를 준(가장 구체적인) 범위의 것이다.
  assert.equal(prefersText('text/*;q=0.5, text/plain;q=0.5, text/html;q=0.5'), true);
  // 와일드카드로 얻은 q 는 같은 q 의 명시한 text/html 을 순서로 이기지 못한다.
  assert.equal(prefersText('*/*, text/html'), false);
  assert.equal(prefersText('text/*, text/html'), false);
  assert.equal(prefersText('*/*, text/markdown;q=0.5, text/html'), false);
  // markdown 이 */* 로만 맞아도, 직접 적은 text/plain 이 HTML 보다 앞이면 글.
  assert.equal(prefersText('*/*, text/plain, text/html'), true);
  // q 는 RFC 9110 qvalue 형식(0, 0.xxx, 1, 1.000)만 받는다. 아니면 헤더 전체를 없는 것으로(HTML).
  for (const q of ['0', '0.', '0.5', '0.123', '1', '1.', '1.0', '1.000']) {
    assert.equal(prefersText(`text/plain;q=${q}, text/html;q=0`), q !== '0' && q !== '0.', q);
  }
  for (const q of ['abc', '-1', '', '0x1', '1e0', '2', '1.5', '1.0001', '1.0000', '0.9999', '.5', '+1', ' 1 x']) {
    assert.equal(prefersText(`text/plain;q=${q}, text/html;q=0.9`), false, q);
  }
  assert.equal(prefersText('text/html;q=abc, text/plain'), false);
  assert.equal(prefersText('text/html;q=0.9, text/plain;q=2'), false);
  assert.equal(prefersText('text/plain;q=0, text/html;q=0'), false);
  assert.equal(prefersText(''), false);
  assert.equal(prefersText(undefined), false);
  assert.equal(prefersText('text/plain;q=abc'), false);
});

test('블록 상세(3단) 화면도 본문 맨 앞에 안내가 있다', async t => {
  const s = await startApp(t);
  s.store.commit({ ...META, changes: { 'rules/x/00-a.md': '---\nload: always\n---\n\n# a\n' } });
  const r = await s.req('/s/x');
  assert.equal(r.status, 200);
  // 글로 바꿔 읽는 도구가 왼쪽 목록보다 먼저 만나야 한다. 문서 순서로 상단 바 다음의 첫 글이다.
  const page = read(r.text);
  const { text } = page;
  assert.ok(text.includes(HINT));
  assert.ok(text.indexOf(HINT) < text.indexOf(page.all('complementary')[0].text));
});

test('안내 줄의 /llms.txt 는 링크로 보인다(밑줄)', async t => {
  const s = await startApp(t);
  const css = (await s.req('/static/app.css')).text.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.agent-hint a \{[^}]*text-decoration: underline/);
});

test('휴대폰 폭 3단 화면에서도 안내 줄 아래 간격이 다른 화면과 같다(8px)', async t => {
  const s = await startApp(t);
  const css = (await s.req('/static/app.css')).text.replace(/\/\*[\s\S]*?\*\//g, '');
  const mobile = css.slice(css.indexOf('@media (max-width: 760px)'));
  const rule = mobile.match(/\.detail > \.agent-hint \{([^}]*)\}/)[1];
  assert.match(rule, /padding: \S+ \S+ 8px;/);
});

test('web.agentHint.* 키는 알파벳순 자리에 있다', async () => {
  const fs = await import('node:fs');
  for (const lang of ['en', 'ko']) {
    const keys = Object.keys(JSON.parse(fs.readFileSync(new URL(`../../locales/${lang}/messages.json`, import.meta.url), 'utf8')));
    const i = keys.indexOf('web.agentHint.after');
    assert.equal(keys[i + 1], 'web.agentHint.before', lang);
    assert.ok(keys[i - 1] < keys[i] && keys[i + 2] > keys[i + 1], `${lang}: ${keys[i - 1]} < agentHint < ${keys[i + 2]}`);
  }
});
