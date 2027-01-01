// 사람의 로그인. 흐름 자체는 @sillplate/auth 의 시험이 본다. 여기서는 이 서버에 붙인 자리를 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { checkSetupContract } from '@sillplate/testing/setup-contract';
import { tmpDir } from '../../cli/test/helpers.js';
import { ADMIN, getAs, login, META, postForm, signIn, startApp, testConfig } from './helpers.js';
import { AUTH_SECRET, ENCRYPTION_KEYS, LOGIN_CONFIG, PASSWORD } from './login-config.js';
import { testDb } from './pg.js';

const bin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../bin/guideline-server.js');
const withProxy = trust => testConfig({ auth: { ...LOGIN_CONFIG.auth, TRUST_PROXY: trust } });
const attempt = (s, body, headers = {}) => s.req('/api/auth/sign-in', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Origin: s.config.publicUrl.origin, ...headers } });

test('로그인하면 관리자이고, 세션의 값은 쿠키로만 통한다', async t => {
  const s = await startApp(t);
  const cookie = await signIn(s);
  assert.deepEqual((await getAs(s, cookie, '/api/v1/whoami')).json(), { kind: 'admin', name: 'admin', scope: 'admin' });
  const value = decodeURIComponent(cookie.split('=').slice(1).join('='));
  const [{ token }] = await s.sql('SELECT token FROM core.session ORDER BY created_at DESC LIMIT 1');
  for (const auth of [value, value.split('.')[0], token]) assert.equal((await s.req('/api/v1/whoami', { auth })).status, 401);
  // DB 의 값만으로는 들어올 수 없다. 서버의 비밀 키로 서명한 쿠키여야 한다.
  assert.equal((await getAs(s, `guideline.session_token=${token}`, '/api/v1/whoami')).status, 401);
  // 토큰이 있으면 토큰으로만 정한다. 틀린 토큰에 쿠키를 얹어도 통하지 않는다.
  assert.equal((await s.req('/api/v1/whoami', { auth: 'glt_wrong', headers: { Cookie: cookie } })).status, 401);
  const { token: read } = await s.tokens.issue({ name: 'r', scope: 'read' });
  assert.equal((await s.req('/api/v1/whoami', { auth: read, headers: { Cookie: cookie } })).json().scope, 'read');
});

test('쿠키는 스크립트가 읽지 못하고, https 서버에서는 암호화된 연결로만 간다', async t => {
  const http = await startApp(t);
  const plain = (await attempt(http, { login: 'admin', password: PASSWORD })).headers['set-cookie'];
  for (const c of plain) assert.match(c, /; HttpOnly/);
  const auth = { ...LOGIN_CONFIG.auth, PUBLIC_URL: 'https://guideline.test', TRUST_PROXY: '127.0.0.1' };
  const s = await startApp(t, { config: testConfig({ publicUrl: new URL('https://guideline.test'), auth }) });
  const over = proto => attempt(s, { login: 'admin', password: PASSWORD }, { Origin: `${proto}://guideline.test`, 'X-Forwarded-Proto': proto });
  assert.equal((await over('http')).status, 403, '비밀번호를 평문으로 받지 않는다');
  const r = await over('https');
  assert.equal(r.status, 200, r.text);
  for (const c of r.headers['set-cookie']) assert.match(c, /^__Secure-guideline\..*; Secure/);
  assert.equal((await getAs(s, r.headers['set-cookie'][0].split(';')[0], '/tokens')).status, 200);
});

test('관리자가 아닌 계정은 읽기만 한다', async t => {
  const s = await startApp(t, { config: testConfig({ publicRead: false }) });
  await s.store.commit({ ...META, changes: { 'docs/a.md': '# a\n' } });
  const { id } = await s.proposals.create({ title: 'p', author: 'a', tokenId: null, project: null, changes: [{ path: 'docs/b.md', content: Buffer.from('b'), base: null }] });
  const cookie = await signIn(s);
  await s.sql(`UPDATE core."user" SET role = 'user'`);
  const json = { 'Content-Type': 'application/json', Origin: 'http://guideline.test', Cookie: cookie };
  assert.equal((await getAs(s, cookie, '/api/v1/tree')).status, 200);
  assert.equal((await getAs(s, cookie, '/api/v1/whoami')).json().scope, 'read');
  assert.deepEqual((await getAs(s, cookie, '/api/v1/proposals')).json(), { proposals: [] });
  assert.equal((await getAs(s, cookie, `/api/v1/proposals/${id}`)).status, 404);
  assert.equal((await s.req('/api/v1/proposals', { method: 'POST', body: '{"title":"x","changes":[]}', headers: json })).status, 403);
  assert.equal((await s.req(`/api/v1/proposals/${id}/accept`, { method: 'POST', headers: json })).status, 403);
  for (const p of ['/tokens', '/proposals', '/new', '/security', '/cli/login?request=x']) assert.equal((await getAs(s, cookie, p)).status, 303, p);
  assert.equal((await postForm(s, '/tokens', { name: 'x', scope: 'admin' }, { cookie })).status, 303);
  assert.equal((await postForm(s, '/cli/login', { request: 'x' }, { cookie })).status, 403);
  assert.equal((await s.tokens.list()).length, 0);
});

test('다른 사이트가 이 사람의 세션으로 API 를 바꾸게 할 수 없다', async t => {
  const s = await startApp(t);
  const cookie = await login(s);
  const body = JSON.stringify({ title: 'x', apply: true, changes: [{ path: 'docs/a.md', text: 'a', base: null }] });
  const send = headers => s.req('/api/v1/proposals', { method: 'POST', body, headers: { 'Content-Type': 'application/json', Cookie: cookie, ...headers } });
  for (const headers of [{ Origin: 'https://evil.example' }, { Origin: 'null' }, { 'Sec-Fetch-Site': 'cross-site' }]) assert.equal((await send(headers)).status, 403, JSON.stringify(headers));
  assert.equal(await s.store.headRevision(), 0);
  assert.equal((await send({ Origin: 'http://guideline.test' })).status, 201);
});

for (const trust of ['uniquelocal, loopback', '127.0.0.1']) {
  test(`프록시 뒤에서 방문자마다 따로 센다: TRUST_PROXY=${trust}`, async t => {
    const s = await startApp(t, { config: withProxy(trust) });
    const from = (ip, password) => attempt(s, { login: 'admin', password }, { 'X-Forwarded-For': ip });
    for (let i = 0; i < 10; i++) assert.equal((await from('198.51.100.7', 'wrong')).status, 401);
    assert.equal((await from('198.51.100.7', PASSWORD)).status, 429);
    assert.equal((await from('203.0.113.9', PASSWORD)).status, 200, '남이 막혀도 들어온다');
    // 앞에 적어 보낸 주소는 클라이언트가 지어낸 것이다.
    assert.equal((await from('203.0.113.200, 198.51.100.7', PASSWORD)).status, 429);
  });
}

test('TRUST_PROXY 가 없으면 X-Forwarded-For 를 믿지 않는다. 그래도 로그인했던 브라우저는 막히지 않는다', async t => {
  const s = await startApp(t);
  const first = await attempt(s, { login: 'admin', password: PASSWORD });
  const known = first.headers['set-cookie'].map(c => c.split(';')[0]).find(c => c.includes('known_browser'));
  for (let i = 0; i < 10; i++) await attempt(s, { login: 'admin', password: 'wrong' }, { 'X-Forwarded-For': `198.51.100.${i}` });
  assert.equal((await attempt(s, { login: 'admin', password: PASSWORD }, { 'X-Forwarded-For': '203.0.113.9' })).status, 429);
  assert.equal((await attempt(s, { login: 'admin', password: PASSWORD }, { Cookie: known })).status, 200);
});

test('로그인의 일을 적고, 비밀값과 로그인 칸에 친 글자는 적지 않는다', async t => {
  const s = await startApp(t);
  await attempt(s, { login: 'my-secret-typed-here', password: 'wrong-pass-typed' });
  const cookie = await signIn(s);
  await postForm(s, '/logout', {}, { cookie });
  assert.deepEqual(s.events.map(e => e.replace(/ \(.*/, '')), ['auth.login_failed failure', 'auth.login_succeeded success', 'auth.logged_out success']);
  assert.match(s.events[0], /account unknown/);
  assert.match(s.events[1], /account admin, address (::ffff:)?127\.0\.0\.1/);
  const all = [...s.events, ...s.lines].join('\n');
  for (const secret of ['my-secret', 'typed', PASSWORD, ADMIN, cookie.split('=')[1]]) assert.ok(!all.includes(secret), secret);
});

test('비밀번호를 바꾸면 다른 브라우저는 나간다', async t => {
  const s = await startApp(t);
  const [mine, other] = [await signIn(s), await signIn(s)];
  const changed = await s.req('/api/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword: PASSWORD, newPassword: 'a brand new passphrase' }), headers: { 'Content-Type': 'application/json', Origin: 'http://guideline.test', Cookie: mine } });
  assert.ok(changed.status < 300, changed.text);
  assert.equal((await getAs(s, other, '/tokens')).status, 303);
  const kept = changed.headers['set-cookie']?.find(c => c.includes('session_token='))?.split(';')[0] ?? mine;
  assert.equal((await getAs(s, kept, '/tokens')).status, 200);
});

test('첫 설정의 계약을 지킨다: 진짜 프로세스를 밖에서 두드린다', { timeout: 120_000 }, async t => {
  const db = await testDb(t, { account: false });
  const dir = tmpDir('guideline-contract-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const port = await new Promise(resolve => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port: free } = probe.address();
      probe.close(() => resolve(free));
    });
  });
  const env = {
    PATH: process.env.PATH, HOST: '127.0.0.1', PORT: String(port), AUTH_SECRET, SECRET_ENCRYPTION_KEYS: ENCRYPTION_KEYS, PUBLIC_URL: 'https://guideline.test',
    DATABASE_URL: db.appUrl, GUIDELINE_DATA_DIR: dir, GUIDELINE_LANG: 'en',
  };
  const children = [];
  const node = args => {
    const child = spawn(process.execPath, [bin, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const run = { child, out: '', err: '', closed: new Promise(resolve => child.once('close', resolve)) };
    child.stdout.on('data', d => { run.out += d; });
    child.stderr.on('data', d => { run.err += d; });
    children.push(run);
    return run;
  };
  db.onClose(async () => {
    for (const { child, closed } of children) {
      if (child.exitCode === null) child.kill('SIGTERM');
      await closed;
    }
  });
  const server = node([]);
  for (const end = Date.now() + 25_000; !server.out.includes('To get a new key') && Date.now() < end;) await sleep(50);
  assert.match(server.out, /^guideline needs its first setup\.\nOpen this link within 24 hours\. It works once\.\n\n {2}https:\/\/guideline\.test\/setup#[0-9A-Z-]{23}\n/m);
  assert.match(server.out, /^To get a new key: docker compose exec server guideline-server setup key$/m);
  const checked = await checkSetupContract({
    baseUrl: `http://127.0.0.1:${port}`, publicUrl: 'https://guideline.test', readLog: () => server.out + server.err,
    run: async args => {
      const command = node(args);
      if (await command.closed !== 0) throw new Error(command.err);
      return command.out;
    },
    // 옛 주소(`/api/v1/tree` 등)의 오류는 0.33 의 모양이라 계약의 대상이 아니다.
    protectedPaths: ['/api/v1/orgs/default/tree', '/api/v1/orgs/default/proposals'],
  });
  for (const step of ['2단계 인증을 켜면 비밀번호만으로 열리지 않는다', '로그인 방식을 바꾸면 도는 서버가 따른다']) assert.ok(checked.includes(step), step);
  // 영어로 켠 서버는 명령과 로그에 한글을 내지 않는다.
  for (const { out, err } of children) assert.doesNotMatch(out + err, /[가-힣]/);
});
