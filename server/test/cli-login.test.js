// 브라우저 승인. 남의 요청을 모르고 승인하지 않게 하는 것들을 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createCliLogins, deviceName, REQUEST_TTL_MS } from '../src/cli-login.ts';
import { ADMIN, getAs, login, pageData, postForm, startApp } from './helpers.js';

const STATE = 's'.repeat(22);
const verifier = 'v'.repeat(43);
const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
const CALLBACK = 'http://127.0.0.1:5555/cb';
const asked = { callback: CALLBACK, state: STATE, challenge, name: 'minas-macbook' };
const open = (s, body = asked, headers = {}) => s.req('/api/v1/cli/logins', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } });
const exchange = (s, code) => s.req('/api/v1/cli/token', { method: 'POST', body: JSON.stringify({ code, verifier }), headers: { 'Content-Type': 'application/json' } });
const propsOf = r => pageData(r.text).props;

test('새 CLI: 화면의 코드는 서버가 만들어 준 그 코드이고, 기기와 권한과 승인하는 계정이 보인다', async t => {
  const s = await startApp(t);
  const cookie = await login(s);
  const made = await open(s);
  assert.equal(made.status, 201);
  assert.equal(made.headers['cache-control'], 'no-store');
  const { id, code, url } = made.json();
  assert.match(code, /^[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$/);
  assert.equal(url, `http://guideline.test/cli/login?request=${id}`);
  const page = await getAs(s, cookie, `/cli/login?request=${id}`);
  assert.deepEqual(propsOf(page), { name: 'minas-macbook', code, account: 'admin', hidden: { request: id } });
  for (const text of [code, 'minas-macbook', '지침 읽기(read)', 'admin', '거부', '승인']) assert.ok(page.text.includes(text), text);
  const done = await postForm(s, '/cli/login', { request: id, decision: 'approve' }, { cookie });
  const back = new URL(done.headers.location);
  assert.deepEqual([back.origin + back.pathname, back.searchParams.get('state')], [CALLBACK, STATE]);
  const token = (await exchange(s, back.searchParams.get('code'))).json();
  assert.match(token.name, /^cli-minas-macbook-[0-9a-f]{6}$/);
  assert.equal((await s.tokens.verify(token.token)).scope, 'read');
});

test('주소에 적은 코드, 이름, 콜백은 화면에 나오지도 쓰이지도 않는다', async t => {
  const s = await startApp(t);
  const cookie = await login(s);
  const { id, code } = (await open(s)).json();
  const forged = new URLSearchParams({ request: id, code: 'FAKE-C0DE', name: 'evil-name', callback: 'http://127.0.0.1:6666/evil', state: 'x'.repeat(22), challenge: 'y'.repeat(43) });
  const page = await getAs(s, cookie, `/cli/login?${forged}`);
  assert.deepEqual(propsOf(page), { name: 'minas-macbook', code, account: 'admin', hidden: { request: id } });
  for (const text of ['FAKE-C0DE', 'evil-name', '6666']) assert.ok(!page.text.includes(text), text);
  // 폼에 다른 콜백을 끼워 넣어도 요청에 적힌 곳으로만 간다.
  const done = await postForm(s, '/cli/login', { ...Object.fromEntries(forged), decision: 'approve' }, { cookie });
  assert.ok(done.headers.location.startsWith(`${CALLBACK}?`));
  // 코드를 모르는 옛 주소에 코드를 적어도 확인된 것처럼 보이지 않는다.
  const old = await getAs(s, cookie, `/cli/login?${new URLSearchParams({ ...asked, code: 'FAKE-C0DE' })}`);
  assert.equal(propsOf(old).code, null);
  assert.ok(!old.text.includes('FAKE-C0DE'));
});

test('지난 CLI: 견줄 코드가 없다고 경고하고, 승인하면 전처럼 토큰을 받는다', async t => {
  const s = await startApp(t);
  const cookie = await login(s);
  const page = await getAs(s, cookie, `/cli/login?${new URLSearchParams(asked)}`);
  assert.match(page.text, /확인 코드가 없는 CLI입니다/);
  const { hidden, code } = propsOf(page);
  assert.equal(code, null);
  // 0.35 의 화면처럼 decision 이 없어도 승인이다. 열어 둔 화면에서 누를 수 있다.
  for (const more of [{ decision: 'approve' }, {}]) {
    const done = await postForm(s, '/cli/login', { ...hidden, ...more }, { cookie });
    assert.equal((await exchange(s, new URL(done.headers.location).searchParams.get('code'))).status, 200);
  }
});

test('거부하면 코드를 주지 않고, 답한 요청은 다시 쓸 수 없다', async t => {
  const s = await startApp(t);
  const cookie = await login(s);
  const { id } = (await open(s)).json();
  const denied = new URL((await postForm(s, '/cli/login', { request: id, decision: 'deny' }, { cookie })).headers.location);
  assert.deepEqual(Object.fromEntries(denied.searchParams), { error: 'denied', state: STATE });
  assert.equal((await postForm(s, '/cli/login', { request: id, decision: 'approve' }, { cookie })).status, 404);
  assert.equal((await getAs(s, cookie, `/cli/login?request=${id}`)).status, 404);
  for (const bad of ['', 'nope', '__proto__']) assert.equal((await getAs(s, cookie, `/cli/login?request=${bad}`)).status, 404);
});

test('승인은 로그인한 계정만, 이 서버의 화면에서만 한다. 다른 사이트는 누르게 할 수도 끼워 넣을 수도 없다', async t => {
  const s = await startApp(t);
  const cookie = await login(s);
  const { id } = (await open(s)).json();
  const at = `/cli/login?request=${id}`;
  const anonymous = await s.req(at);
  assert.deepEqual([anonymous.status, anonymous.headers.location], [303, `/login?next=${encodeURIComponent(at)}`]);
  const approve = opts => postForm(s, '/cli/login', { request: id, decision: 'approve' }, opts);
  assert.equal((await approve({})).status, 403);
  for (const origin of ['https://evil.example', 'http://guideline.test:81', 'null']) assert.equal((await approve({ cookie, origin })).status, 403, origin);
  assert.equal((await approve({ cookie, origin: null })).status, 403, '출처를 밝히지 않은 요청');
  // 발급한 토큰도, 0.35 까지의 관리자 토큰도 승인하지 못한다. 누가 승인했는지가 없다.
  const { token } = await s.tokens.issue({ name: 'boss', scope: 'admin' });
  for (const auth of [token, ADMIN]) {
    assert.equal((await approve({ headers: { Authorization: `Bearer ${auth}` } })).status, 403);
    assert.notEqual((await s.req(at, { auth })).status, 200);
  }
  const page = await getAs(s, cookie, at);
  assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal((await approve({ cookie })).status, 303, '앞의 시도들이 요청을 쓰지 않았다');
});

test('콜백은 이 기기뿐이고, 틀린 요청은 만들지 않는다', async t => {
  const s = await startApp(t);
  for (const bad of [{ callback: 'http://evil.example/cb' }, { callback: 'https://127.0.0.1/cb' }, { callback: 'http://127.0.0.1.evil.example/' }, { callback: null }, { state: 'short' }, { challenge: '' }]) {
    assert.equal((await open(s, { ...asked, ...bad })).status, 400, JSON.stringify(bad));
  }
  assert.equal((await open(s, [])).status, 400);
});

test('로그인하지 않은 쪽이 만드는 요청에는 상한이 있다', async t => {
  const s = await startApp(t);
  for (let i = 0; i < 30; i++) assert.equal((await open(s)).status, 201);
  const r = await open(s);
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers['retry-after']) > 0);
});

test('요청은 5분 뒤 사라지고, 많이 만들어도 들고 있는 수는 늘지 않는다', () => {
  let now = 0;
  const logins = createCliLogins({ now: () => now });
  const request = { callback: CALLBACK, state: STATE, challenge, name: 'a' };
  const first = logins.open(request);
  now = REQUEST_TTL_MS - 1;
  assert.equal(logins.find(first.id).code, first.code);
  now += 1;
  assert.equal(logins.find(first.id), null);
  assert.equal(logins.close(first.id), null);
  const ids = Array.from({ length: 1500 }, () => logins.open(request).id);
  assert.equal(ids.filter(id => logins.find(id)).length, 1000);
  assert.ok(logins.find(ids.at(-1)));
  assert.equal(new Set(Array.from({ length: 200 }, () => logins.open(request).code)).size, 200);
});

test('기기 이름: 자르고, 글의 방향을 바꾸는 글자와 보이지 않는 글자를 걷는다', () => {
  const cases = [
    ['minas-macbook', 'minas-macbook'],
    ['미나의 맥북', '미나의 맥북'],
    ['  a \n\t b  ', 'a b'],
    ['mac\u202Ekoobcam\u202C', 'mackoobcam'],
    ['a\u2066b\u2069c\u200Fd\u200Ee\u061Cf', 'abcdef'],
    ['a\u200Bb\u200Cc\u200Dd\uFEFFe\u00ADf\u2060g', 'abcdefg'],
    ['a\u3164b\u115Fc\u1160d\uFFA0e\u2800f', 'abcdef'],
    ['a\u{E0041}\u{E0001}b\uFE0Fc\u{E0100}', 'abc'],
    ['a\u0000\u0007\u001B[31mb\u009B', 'a[31mb'],
    ['\u202E\u200B', ''],
    [null, ''],
    [undefined, ''],
    [{}, '[object Object]'],
    ['x'.repeat(300), 'x'.repeat(40)],
    ['😀'.repeat(50), '😀'.repeat(40)],
  ];
  for (const [raw, want] of cases) assert.equal(deviceName(raw), want, JSON.stringify(raw));
});
