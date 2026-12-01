import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, login, testConfig, META } from './helpers.js';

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

test('화면 상단에 사용법(/usage) 링크가 있다', async t => {
  const s = await startApp(t);
  const cookie = await login(s);
  assert.match((await s.req('/', { headers: { Cookie: cookie } })).text, /<a href="\/usage">사용법<\/a>/);
});

const BROWSER = 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8';
const HINT = /<p class="agent-hint">에이전트는 이 서버의 사용법을 <a href="\/llms\.txt">\/llms\.txt<\/a> 에서 읽는다\.<\/p>/;
const ALT = '<link rel="alternate" type="text/markdown" href="/llms.txt" title="llms.txt">';

test('루트 HTML 은 본문 첫머리에 /llms.txt 안내를, head 에 alternate 링크를 두고 Link·Vary 헤더를 단다', async t => {
  const s = await startApp(t);
  const r = await s.req('/');
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-type'], 'text/html; charset=utf-8');
  assert.match(r.text, HINT);
  // 본문(main) 의 첫 요소다.
  assert.match(r.text, /<main[^>]*>\n<p class="agent-hint">/);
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
  assert.match(login.text, HINT);
  assert.ok(login.text.includes(ALT));
});

test('다른 화면에도 안내와 alternate 링크가 있다', async t => {
  const s = await startApp(t);
  for (const p of ['/skills', '/usage', '/history', '/nope']) {
    const r = await s.req(p);
    assert.match(r.text, HINT, p);
    assert.ok(r.text.includes(ALT), p);
  }
});

test('루트의 Accept 가 HTML 보다 markdown·plain 을 원하면 llms.txt 본문을 준다', async t => {
  for (const publicRead of [true, false]) {
    const s = await startApp(t, { config: testConfig({ publicRead }) });
    const llms = (await s.req('/llms.txt')).text;
    for (const accept of ['text/markdown', 'text/plain', 'text/markdown, text/html;q=0.9', 'text/html;q=0.5, text/plain', 'application/json, text/plain;q=0.1']) {
      const r = await s.req('/', { headers: { Accept: accept } });
      assert.equal(r.status, 200, accept);
      assert.equal(r.headers['content-type'], 'text/plain; charset=utf-8', accept);
      assert.equal(r.headers.vary, 'Accept', accept);
      assert.equal(r.text, llms, accept);
    }
  }
});

test('브라우저·*/*·Accept 없음·같은 q 는 루트에서 HTML 을 받는다', async t => {
  const s = await startApp(t);
  for (const accept of [BROWSER, '*/*', null, 'text/*', 'text/plain, text/html', 'text/markdown;q=0.8, text/html;q=0.8', 'text/plain;q=0', 'application/json', 'text/html;q=0.9, text/*;q=0.1, */*;q=0.95']) {
    const r = await s.req('/', { headers: accept === null ? {} : { Accept: accept } });
    assert.equal(r.headers['content-type'], 'text/html; charset=utf-8', String(accept));
    assert.equal(r.headers.vary, 'Accept', String(accept));
  }
});

test('prefersText 는 가장 구체적인 범위의 q 로 비교한다', async () => {
  const { prefersText } = await import('../src/web/negotiate.js');
  assert.equal(prefersText('text/markdown'), true);
  assert.equal(prefersText('text/*, text/html;q=0.5'), true);
  assert.equal(prefersText('*/*;q=0.5, text/plain'), true);
  assert.equal(prefersText('text/plain; charset=utf-8; q=0.7, text/html; q=0.6'), true);
  assert.equal(prefersText('TEXT/PLAIN'), true);
  assert.equal(prefersText('text/plain, text/html;q=1'), false);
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
  assert.match(r.text, /class="detail[^"]*"/);
  assert.match(r.text, /<main>\n<p class="agent-hint">/);
});
