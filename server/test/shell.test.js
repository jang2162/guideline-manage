import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { isReservedPath } from '@sillplate/http';
import { startApp, testConfig, login, signIn, postForm, getAs, META, ADMIN } from './helpers.js';

test('/health, /ready, /api/config 는 로그인 없이 답하고 비밀을 싣지 않는다', async t => {
  const s = await startApp(t, { config: testConfig({ publicRead: false }) });
  assert.equal((await s.req('/health')).status, 200);
  assert.equal((await s.req('/ready')).status, 200);
  const r = await s.req('/api/config');
  assert.equal(r.status, 200);
  assert.equal(r.json().publicRead, false);
  assert.ok(!r.text.includes(ADMIN));
});

test('DB 를 읽지 못하면 /ready 는 503 이고 /health 는 200 이다', async t => {
  const s = await startApp(t);
  t.mock.method(console, 'error', () => {});
  t.mock.method(s.database.readiness.find(c => c.name === 'db'), 'check', async () => { throw new Error('disk I/O error'); });
  const r = await s.req('/ready');
  assert.equal(r.status, 503);
  assert.ok(!r.text.includes('disk I/O error'));
  assert.equal((await s.req('/health')).status, 200);
});

test('모든 답에 요청 ID 와 보안 헤더가 있다', async t => {
  const s = await startApp(t);
  for (const p of ['/health', '/ready', '/api/v1/health', '/api/v1/nope', '/login', '/nope']) {
    const r = await s.req(p);
    assert.ok(r.headers['x-request-id'], p);
    assert.equal(r.headers['x-content-type-options'], 'nosniff', p);
    assert.match(r.headers['content-security-policy'], /default-src 'self'/, p);
  }
  assert.equal((await s.req('/login', { headers: { 'X-Request-Id': 'abc-123' } })).headers['x-request-id'], 'abc-123');
});

test('안쪽 라우트는 sillplate 의 경로를 쓰지 않는다', async t => {
  const s = await startApp(t);
  const taken = s.app.router.list().map(r => r.slice(r.indexOf(' ') + 1)).filter(isReservedPath);
  assert.deepEqual(taken, []);
});

test('주소의 한글, %2F, 끝의 / 를 전과 같이 읽는다', async t => {
  const s = await startApp(t);
  await s.store.commit({ changes: { 'rules/한글/가.md': '# 가\n' }, base: 0, ...META });
  const at = p => s.req(`/api/v1/files/${p}`);
  const name = encodeURIComponent('한글');
  assert.equal((await at(`rules/${name}/${encodeURIComponent('가.md')}`)).status, 200);
  assert.equal((await at(`rules%2F${name}/${encodeURIComponent('가.md')}`)).status, 200);
  assert.equal((await at(`rules/${name}/${encodeURIComponent('가.md')}/`)).status, 404);
  assert.equal((await s.req('/api/v1/tree/')).status, 404);
});

test('폼의 결과를 기다리던 쪽이 끊으면 더 기다리지 않는다', async t => {
  const s = await startApp(t);
  await s.store.commit({ changes: { 'rules/a/a.md': '# a\n' }, base: 0, ...META });
  const f = await s.forms.create({ tokenId: null, revision: 1, payload: {} });
  let loads = 0;
  const { load } = s.org.forms;
  s.org.forms.load = id => { loads++; return load(id); };
  const req = http.get(`${s.base}/api/v1/forms/${f.id}/result?wait=30`, { headers: { 'X-Form-Link': f.link } });
  req.on('error', () => {});
  // 바쁜 컴퓨터에서는 되풀이가 늦게 온다. 결과의 대기(30초)보다 짧게만 기다린다.
  for (const until = Date.now() + 25_000; loads <= 1 && Date.now() < until;) await new Promise(resolve => setTimeout(resolve, 20));
  assert.ok(loads > 1, '기다리는 중이다');
  req.destroy();
  await new Promise(resolve => setTimeout(resolve, 1100));
  const after = loads;
  await new Promise(resolve => setTimeout(resolve, 1200));
  assert.equal(loads, after);
});

test('본문을 보내다 만 요청이 있어도 다른 요청에 답한다', async t => {
  const s = await startApp(t);
  const { port } = new URL(s.base);
  const sock = net.connect(Number(port), '127.0.0.1');
  sock.on('error', () => {});
  sock.write('POST /tokens HTTP/1.1\r\nHost: guideline.test\r\nOrigin: http://guideline.test\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: 100\r\n\r\ntoken=');
  await new Promise(resolve => setTimeout(resolve, 50));
  sock.destroy();
  assert.equal((await s.req('/health')).status, 200);
});

test('로그아웃한 세션은 받지 않고, 다른 세션은 그대로다', async t => {
  const s = await startApp(t);
  const [one, two] = [await signIn(s), await signIn(s)];
  assert.notEqual(one, two);
  assert.equal((await getAs(s, one, '/tokens')).status, 200);
  await postForm(s, '/logout', {}, { cookie: one });
  assert.equal((await getAs(s, one, '/tokens')).status, 303);
  assert.equal((await getAs(s, two, '/tokens')).status, 200);
  const again = await startApp(t, { db: s.db });
  assert.equal((await getAs(again, one, '/tokens')).status, 303, '서버를 다시 띄워도 같다');
  assert.equal((await getAs(again, two, '/tokens')).status, 200);
});

test('로그인 없이 읽는 이력에는 저장한 토큰의 이름과 번호가 없다', async t => {
  const s = await startApp(t);
  const { id: tokenId, token } = await s.tokens.issue({ name: 'secret-laptop', scope: 'admin' });
  await s.store.commit({ changes: { 'docs/a.md': '# a\n' }, base: 0, ...META, author: 'secret-laptop', tokenId });
  const pages = ['/api/v1/revisions', '/api/v1/revisions/1', '/api/v1/revisions/1?diff=1', '/history', '/history/docs/a.md', '/r/1', '/docs/a.md', '/view/docs/a.md'];
  for (const p of pages) assert.ok(!(await s.req(p)).text.includes('secret-laptop'), p);
  const [r] = (await s.req('/api/v1/revisions')).json().revisions;
  assert.equal(r.author, 'token');
  assert.ok(!('tokenId' in r));
  assert.equal((await s.req('/api/v1/revisions/1')).json().message, META.message);
  const cookie = await login(s);
  for (const p of ['/history', '/r/1']) assert.ok((await getAs(s, cookie, p)).text.includes('secret-laptop'), p);
  assert.equal((await s.req('/api/v1/revisions/1', { auth: token })).json().author, 'secret-laptop');
});

test('로그인 없이 읽는 이력에는 계정의 이름도 없다. 전처럼 admin 으로 보인다', async t => {
  const s = await startApp(t);
  const cookie = await login(s);
  // 시험의 계정은 이름이 admin 이라, 이력에서 가려낼 수 있는 이름으로 바꾼다.
  await s.sql(`UPDATE core."user" SET username = 'mina.kim' WHERE username = 'admin'`);
  await s.store.commit({ changes: { 'docs/0.md': '# 0\n' }, base: 0, ...META, author: 'system' });
  await postForm(s, '/new', { path: 'docs/a.md', content: '# a\n', message: 'm' }, { cookie });
  await postForm(s, '/edit/docs/a.md', { content: '# b\n', message: 'm', base: await s.store.hashAt('docs/a.md') }, { cookie });
  const [b, a, seed] = (await s.req('/api/v1/revisions', { headers: { Cookie: cookie } })).json().revisions;
  assert.deepEqual([b.author, a.author, seed.author], ['mina.kim', 'mina.kim', 'system']);
  for (const p of ['/history', '/r/2']) assert.ok((await getAs(s, cookie, p)).text.includes('mina.kim'), p);
  const pages = ['/', '/docs', '/api/v1/revisions', '/api/v1/orgs/default/revisions', '/api/v1/revisions/2', '/api/v1/revisions/2?diff=1', '/history', '/history/docs/a.md', '/r/2', '/docs/a.md', '/view/docs/a.md', '/login', '/api/config'];
  for (const p of pages) assert.ok(!(await s.req(p)).text.includes('mina.kim'), p);
  assert.deepEqual((await s.req('/api/v1/revisions')).json().revisions.map(r => r.author), ['admin', 'admin', 'system']);
});

/** 풀이 연결을 주지 못하게 한다. `pool.query` 는 connect 에 콜백을 준다. */
const failConnect = (t, s, e) => t.mock.method(s.database.pg.pool, 'connect', callback => (callback ? void callback(e) : Promise.reject(e)));

test('DB 에 닿지 못하면 500 이 아니라 503 과 다시 할 때를 답한다', async t => {
  const s = await startApp(t);
  t.mock.method(console, 'error', () => {});
  failConnect(t, s, Object.assign(new Error('connect ECONNREFUSED 10.0.0.9:5432'), { code: 'ECONNREFUSED' }));
  const r = await s.req('/api/v1/orgs/default/tree');
  assert.deepEqual([r.status, r.headers['retry-after'], r.json().code], [503, '5', 'unavailable']);
  assert.ok(!r.text.includes('10.0.0.9'));
  assert.equal((await s.req('/api/v1/tree')).status, 503);
  const page = await s.req('/');
  assert.deepEqual([page.status, page.headers['content-type']], [503, 'text/html; charset=utf-8']);
  const signIn = await s.req('/api/auth/sign-in', { method: 'POST', body: '{"login":"a","password":"b"}', headers: { 'Content-Type': 'application/json', Origin: 'http://guideline.test' } });
  assert.deepEqual([signIn.status, signIn.headers['retry-after'], signIn.json().code], [503, '5', 'unavailable']);
  assert.equal((await s.req('/health')).status, 200);
});

test('보낸 뒤에 연결이 끊긴 것도 503 이고, DB 가 답한 오류는 500 이다', async t => {
  const s = await startApp(t);
  t.mock.method(console, 'error', () => {});
  const statusOf = async e => {
    const m = failConnect(t, s, e);
    const { status } = await s.req('/api/v1/tree');
    m.mock.restore();
    return status;
  };
  for (const message of ['timeout exceeded when trying to connect', 'Connection terminated unexpectedly', 'Query read timeout']) assert.equal(await statusOf(new Error(message)), 503, message);
  for (const code of ['57P01', '57P03', '53300', 'ECONNRESET']) assert.equal(await statusOf(Object.assign(new Error('x'), { code })), 503, code);
  for (const code of ['57014', '22P02', '23514', '42501']) assert.equal(await statusOf(Object.assign(new Error('x'), { code })), 500, code);
});
