import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { startApp, login as adminLogin, postForm, getAs, pageData } from '../../server/test/helpers.js';
import { testConfig } from '../../server/test/helpers.js';
import { testDb } from '../../server/test/pg.js';
import { tmpDir, collect } from './helpers.js';
import { login, logout } from '../src/commands/login.js';
import { getToken, credentialsPath } from '../src/credentials.js';

function homeOf(t) {
  const home = tmpDir('guideline-home-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

/** 브라우저 대신: 승인 화면을 열고 단추를 누른 뒤 콜백으로 간다. 화면에 보인 확인 코드를 seen 에 남긴다. */
function browserFor(s, cookie, { decision = 'approve', seen = {} } = {}) {
  return async url => {
    const u = new URL(url);
    const page = await getAs(s, cookie, u.pathname + u.search);
    assert.equal(page.status, 200);
    const { code, hidden } = pageData(page.text).props;
    seen.code = code;
    seen.url = url;
    const r = await postForm(s, '/cli/login', { ...hidden, decision }, { cookie });
    await fetch(r.headers.location);
  };
}

test('브라우저로 승인하면 읽기 토큰을 받아 저장한다', async t => {
  const s = await startApp(t);
  const home = homeOf(t);
  const cookie = await adminLogin(s);
  const o = collect();
  const e = collect();
  const seen = {};
  const code = await login({ server: s.base, env: {}, home, out: o.out, err: e.out, open: browserFor(s, cookie, { seen }), hostname: 'test-mac' });
  assert.equal(code, 0, e.text());
  assert.match(e.text(), /^로그인: http:\/\/guideline\.test\/cli\/login\?request=[\w-]+$/m);
  // 터미널과 승인 화면의 코드가 같고, 그 코드는 주소에 없다.
  assert.match(seen.code, /^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  assert.ok(e.text().includes(`확인 코드: ${seen.code}`));
  assert.ok(!seen.url.includes(seen.code));
  assert.match(o.text(), /로그인했습니다: .*\(cli-test-mac-[0-9a-f]{6}\)/);
  assert.match(o.text(), /^토큰 범위: read$/m);
  const token = getToken(s.base, { env: {}, home });
  assert.equal((await s.tokens.verify(token)).scope, 'read');
  assert.equal(fs.statSync(credentialsPath({ env: {}, home })).mode & 0o777, 0o600);
});

test('브라우저에서 거부하면 바로 멈추고 아무것도 저장하지 않는다', async t => {
  const s = await startApp(t);
  const home = homeOf(t);
  const e = collect();
  const cookie = await adminLogin(s);
  assert.equal(await login({ server: s.base, env: {}, home, out: () => {}, err: e.out, open: browserFor(s, cookie, { decision: 'deny' }) }), 1);
  assert.match(e.text(), /브라우저에서 거부했습니다\./);
  assert.equal(getToken(s.base, { env: {}, home }), null);
  assert.equal((await s.tokens.list()).length, 0);
});

test('확인 코드를 모르는 0.35 까지의 서버에서는 전처럼 값을 주소에 싣는다', async t => {
  const s = await startApp(t);
  const home = homeOf(t);
  const e = collect();
  const old = (url, init) => (String(url).endsWith('/api/v1/cli/logins') ? Promise.resolve(new Response('{"error":"페이지 없음"}', { status: 404 })) : fetch(url, init));
  const cookie = await adminLogin(s);
  assert.equal(await login({ server: s.base, env: {}, home, out: () => {}, err: e.out, open: browserFor(s, cookie), fetchImpl: old, hostname: 'old-mac' }), 0, e.text());
  assert.match(e.text(), /^로그인: http:\/\/127\.0\.0\.1:\d+\/cli\/login\?callback=/m);
  assert.doesNotMatch(e.text(), /확인 코드/);
  assert.ok(getToken(s.base, { env: {}, home }));
});

test('첫 설정을 마치지 않은 서버면 브라우저를 열지 않고 그렇게 알린다', async t => {
  const s = await startApp(t, { db: await testDb(t, { account: false }), config: testConfig({ publicRead: null }) });
  const e = collect();
  assert.equal(await login({ server: s.base, env: {}, home: homeOf(t), out: () => {}, err: e.out, open: () => assert.fail('열지 않는다') }), 1);
  assert.match(e.text(), /첫 설정이 끝나지 않았습니다/);
});

test('시간 안에 승인하지 않으면 1', async t => {
  const s = await startApp(t);
  const e = collect();
  const code = await login({ server: s.base, env: {}, home: homeOf(t), err: e.out, out: () => {}, open: () => {}, timeoutMs: 50 });
  assert.equal(code, 1);
  assert.match(e.text(), /3분 안에 로그인하지 않아 종료했습니다\./);
});

test('--token-stdin 은 토큰을 확인한 뒤 저장한다', async t => {
  const s = await startApp(t);
  const home = homeOf(t);
  const { token } = await s.tokens.issue({ name: 'ci', scope: 'read' });
  assert.equal(await login({ server: s.base, tokenStdin: true, stdin: Readable.from([`${token}\n`]), env: {}, home, out: () => {} }), 0);
  assert.equal(getToken(s.base, { env: {}, home }), token);
  const e = collect();
  assert.equal(await login({ server: s.base, tokenStdin: true, stdin: Readable.from(['glt_wrong']), env: {}, home, out: () => {}, err: e.out }), 1);
  assert.match(e.text(), /토큰을 확인하지 못했습니다/);
});

test('--token-stdin 은 저장한 뒤 토큰 범위를 알린다. whoami 가 없는 옛 서버면 범위 줄 없이 저장한다', async t => {
  const s = await startApp(t);
  const home = homeOf(t);
  const { token } = await s.tokens.issue({ name: 'boss', scope: 'admin' });
  const o = collect();
  assert.equal(await login({ server: s.base, tokenStdin: true, stdin: Readable.from([token]), env: {}, home, out: o.out }), 0);
  assert.match(o.text(), /토큰을 저장했습니다: /);
  assert.match(o.text(), /^토큰 범위: admin$/m);
  const old = (url, init) => (String(url).endsWith('/api/v1/whoami')
    ? Promise.resolve(new Response(JSON.stringify({ error: '페이지 없음' }), { status: 404 }))
    : fetch(url, init));
  const o2 = collect();
  assert.equal(await login({ server: s.base, tokenStdin: true, stdin: Readable.from([token]), env: {}, home, out: o2.out, fetchImpl: old }), 0);
  assert.match(o2.text(), /토큰을 저장했습니다: /);
  assert.doesNotMatch(o2.text(), /토큰 범위/);
});

test('--token-stdin 은 터미널이면 안내를 띄우고 가린 채 한 줄을 읽는다', async t => {
  const s = await startApp(t);
  const home = homeOf(t);
  const { token } = await s.tokens.issue({ name: 'tty', scope: 'read' });
  const tty = (text) => {
    const r = new Readable({ read() {} });
    r.isTTY = true;
    const modes = [];
    r.setRawMode = on => modes.push(on);
    r.modes = modes;
    setImmediate(() => r.push(text));
    return r;
  };
  const shown = collect();
  const stdin = tty(`${token.slice(0, 5)}x\u007f${token.slice(5)}\r`);
  const p = s => shown.out(s);
  assert.equal(await login({ server: s.base, tokenStdin: true, stdin, env: {}, home, out: () => {}, prompt: p }), 0);
  assert.equal(getToken(s.base, { env: {}, home }), token);
  assert.match(shown.text(), /토큰을 붙여넣고 Enter/);
  assert.ok(!shown.text().includes(token), '토큰은 화면에 나오지 않는다');
  assert.deepEqual(stdin.modes, [true, false]);
  assert.equal(await login({ server: s.base, tokenStdin: true, stdin: tty('\u0003'), env: {}, home, out: () => {}, prompt: () => {} }), 130);
});

test('서버 주소가 없으면 2', async t => {
  const e = collect();
  assert.equal(await login({ env: {}, home: homeOf(t), err: e.out }), 2);
  assert.match(e.text(), /서버 주소가 없습니다/);
});

test('logout 은 서버에서 폐기하고 로컬 토큰을 지운다', async t => {
  const s = await startApp(t);
  const home = homeOf(t);
  const { token } = await s.tokens.issue({ name: 'cli-x', scope: 'read' });
  await login({ server: s.base, tokenStdin: true, stdin: Readable.from([token]), env: {}, home, out: () => {} });
  const o = collect();
  assert.equal(await logout({ server: s.base, env: {}, home, out: o.out }), 0);
  assert.equal(await s.tokens.verify(token), null);
  assert.equal(getToken(s.base, { env: {}, home }), null);
  assert.match(o.text(), /로그아웃했습니다/);
  const again = collect();
  assert.equal(await logout({ server: s.base, env: {}, home, out: again.out }), 0);
  assert.match(again.text(), /로그인하지 않았습니다\./);
});
