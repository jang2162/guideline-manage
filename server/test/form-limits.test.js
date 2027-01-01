import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_ORG_ID } from '@sillplate/config';
import { dropRest } from '../src/http.js';
import * as rate from '../src/rate-limit.js';
import { backupNow } from '../src/backup.js';
import { exportFile } from '../src/sqlite-file/export.ts';
import { start } from '../src/main.js';
import { tmpDir } from '../../cli/test/helpers.js';
import { startApp, testOrg, testConfig, ADMIN, META } from './helpers.js';
import { AUTH_SECRET, ENCRYPTION_KEYS } from './login-config.js';

const KB = 1024;
const MB = 1024 * KB;
const FORM = { formVersion: 2, revision: 1, project: { name: 'p', path: '/x/p', form: 'ruler', isNew: false, gitRepo: true, dirty: false }, items: [], overrides: [] };
const LIMITS = { shared: { pending: 3, bytes: 100 * KB }, owned: { pending: 2, bytes: 100 * KB }, selectionBytes: 10 * KB, graceMs: 1000 };
const TIMERS = { notOpenedMs: 10_000, gapMs: 5000, keepMs: 1e8 };

/** 손으로 움직이는 시계. */
function manualClock() {
  let t = Date.parse('2026-12-25T00:00:00.000Z');
  return Object.assign(() => new Date(t), { advance: ms => { t += ms; } });
}
const post = (s, body, { auth, headers = {} } = {}) => s.req('/api/v1/forms', { method: 'POST', auth, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } });
async function app(t, opts) {
  const s = await startApp(t, opts);
  await s.store.commit({ ...META, changes: { 'rules/a/00-x.md': 'a\n' } });
  return s;
}
const count = async sql => (await sql('SELECT count(*)::int AS n FROM forms'))[0].n;
const payloadOf = async (sql, id) => (await sql('SELECT payload FROM forms WHERE id = $1', [id]))[0].payload;
async function forms(t, limits = {}) {
  const now = manualClock();
  const { sql, forms: f } = await testOrg(t, { now, formTimers: TIMERS, formLimits: { ...LIMITS, ...limits } });
  return { sql, now, f };
}

test('한 주소가 만드는 폼의 수에 상한이 있다: 429, Retry-After, 읽을 수 있는 문장. 토큰과 다른 주소는 따로 센다', async t => {
  const s = await app(t, { config: testConfig({ auth: { ...testConfig().auth, TRUST_PROXY: '127.0.0.1' } }) });
  const from = ip => ({ headers: { 'X-Forwarded-For': ip } });
  const { token } = await s.tokens.issue({ name: 'cli-a', scope: 'read' });
  for (let i = 0; i < 60; i++) assert.equal((await post(s, FORM, from('1.1.1.1'))).status, 201, String(i));
  const r = await post(s, FORM, from('1.1.1.1'));
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers['retry-after']) > 0 && Number(r.headers['retry-after']) <= 600);
  assert.match(r.json().error, /^폼을 너무 많이 만들었습니다\. 10분 뒤 다시 시도하세요\.$/);
  assert.equal((await post(s, FORM, from('2.2.2.2'))).status, 201);
  assert.equal((await post(s, FORM, { auth: token, ...from('1.1.1.1') })).status, 201);
  assert.equal((await post(s, FORM, { auth: ADMIN, ...from('1.1.1.1') })).status, 201);
});

test('한 주소가 만드는 폼의 크기에도 상한이 있고, 창이 지나면 풀린다', () => {
  let t = 0;
  const l = rate.createFormLimiter({ max: 10, maxBytes: 100, windowMs: 1000, now: () => t });
  l.add('ip:a', 60);
  assert.equal(l.blockedFor('ip:a', 40), 0);
  t = 400;
  assert.equal(l.blockedFor('ip:a', 41), 600);
  assert.equal(l.blockedFor('ip:b', 41), 0);
  t = 1000;
  assert.equal(l.blockedFor('ip:a', 41), 0);
});

test('저장한 폼의 총량을 넘으면 새 폼만 거절한다. 열어 둔 폼과 토큰의 폼은 그대로 된다', async t => {
  const s = await app(t, { formLimits: LIMITS });
  const { token } = await s.tokens.issue({ name: 'cli-a', scope: 'read' });
  const open = (await post(s, { ...FORM, pad: 'x'.repeat(90 * KB) })).json();
  const link = new URL(open.url).searchParams.get('k');
  const full = await post(s, { ...FORM, pad: 'x'.repeat(20 * KB) });
  assert.equal(full.status, 429);
  assert.equal(full.headers['retry-after'], '60');
  assert.match(full.json().error, /열려 있는 폼이 너무 많습니다.*guideline login/);
  assert.equal(await count(s.sql), 1);
  assert.equal((await post(s, { ...FORM, pad: 'x'.repeat(20 * KB) }, { auth: token })).status, 201, '발급 토큰');
  assert.equal((await post(s, { ...FORM, pad: 'x'.repeat(20 * KB) }, { auth: ADMIN })).status, 201, '관리자 토큰');

  const cookie = (await s.req(`/forms/${open.id}?k=${link}`)).headers['set-cookie'][0].split(';')[0];
  const send = (name, body) => s.req(`/forms/${open.id}/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: 'http://guideline.test' } });
  assert.equal((await send('ping', {})).status, 200);
  assert.equal((await send('submit', { choices: {} })).status, 200);
  assert.equal((await s.req(`/api/v1/forms/${open.id}/result`, { headers: { 'X-Form-Link': link } })).json().status, 'submitted');
  assert.equal((await post(s, { ...FORM, pad: 'x'.repeat(20 * KB) })).status, 201, '끝난 폼이 자리를 비운다');
});

test('끝나지 않은 폼의 수에도 상한이 있고, 한 토큰이 차도 다른 토큰은 된다', async t => {
  const { f, now } = await forms(t);
  const make = tokenId => f.create({ tokenId, revision: 1, payload: {} });
  for (let i = 0; i < 3; i++) await make(null);
  await assert.rejects(() => make(null));
  await make(1);
  await make(1);
  await assert.rejects(() => make(1));
  await make(2);
  now.advance(TIMERS.notOpenedMs);
  await make(null);
});

test('끝난 폼은 재료를 비우고 상태와 결과는 남긴다. 닫힌 화면도 열린다', async t => {
  const s = await app(t);
  const finished = {};
  for (const status of ['submitted', 'cancelled']) {
    const { id, url } = (await post(s, { ...FORM, mode: 'project', pad: 'x'.repeat(500 * KB) })).json();
    await s.forms.finish(id, status, status === 'submitted' ? { version: 1, items: [] } : null);
    assert.ok((await payloadOf(s.sql, id)).length < KB, status);
    finished[status] = { id, link: new URL(url).searchParams.get('k') };
  }
  const { id, link } = finished.submitted;
  assert.deepEqual((await s.req(`/api/v1/forms/${id}/result`, { headers: { 'X-Form-Link': link } })).json(), { status: 'submitted', selection: { version: 1, items: [] } });
  const page = await s.req(`/forms/${id}`, { headers: { Cookie: `gf=${link}` } });
  assert.equal(page.status, 200);
  assert.match(page.text, /\/x\/p/);
});

test('새 폼이 없어도 치우기가 만료된 폼을 닫고, 이전 버전이 남긴 재료를 비우고, 하루 지난 폼을 지운다', async t => {
  const { sql, f, now } = await forms(t, { shared: { pending: 9, bytes: MB } });
  const pad = 'x'.repeat(50 * KB);
  const left = await f.create({ tokenId: null, revision: 1, payload: { pad } });
  const old = await f.create({ tokenId: null, revision: 1, payload: { pad } });
  await sql("UPDATE forms SET status = 'submitted', selection = '{\"a\":1}' WHERE id = $1", [old.id]);
  now.advance(TIMERS.notOpenedMs);
  await f.sweep();
  assert.equal((await sql('SELECT status FROM forms WHERE id = $1', [left.id]))[0].status, 'expired');
  for (const { id } of [left, old]) assert.ok((await payloadOf(sql, id)).length < KB);
  assert.deepEqual((await f.load(old.id)).selection, { a: 1 });
  now.advance(TIMERS.keepMs);
  await f.sweep();
  assert.equal(await count(sql), 0);
});

test('폼 하나의 결과에도 상한이 있다', async t => {
  const s = await app(t, { formLimits: LIMITS });
  const personal = { chosen: [], required: [], add: [], remove: [], preset: 'none' };
  const { id, url } = (await post(s, { ...FORM, mode: 'personal', personal })).json();
  const submit = n => s.req(`/forms/${id}/submit`, {
    method: 'POST', body: JSON.stringify({ personalChoices: Object.fromEntries(Array.from({ length: n }, (_, i) => [`skills/s${i}`, 'add'])) }),
    headers: { 'Content-Type': 'application/json', Cookie: `gf=${new URL(url).searchParams.get('k')}`, Origin: 'http://guideline.test' },
  });
  assert.equal((await submit(2000)).status, 413);
  assert.equal((await submit(20)).status, 200, '거절해도 폼은 열려 있다');
});

test('끝난 폼이 자리를 차지하면 유예가 지난 것부터 지운다', async t => {
  const { sql, f, now } = await forms(t, { shared: { pending: 9, bytes: 2 * KB } });
  const make = () => f.create({ tokenId: null, revision: 1, payload: { pad: 'x'.repeat(KB) } });
  const a = await make();
  await f.finish(a.id, 'submitted', { pad: 'y'.repeat(KB) });
  await assert.rejects(make);
  now.advance(LIMITS.graceMs + 1);
  await make();
  assert.equal(await count(sql), 1);
});

test('요청 횟수를 세는 메모리에도 상한이 있다', () => {
  const l = rate.createLoginLimiter({ max: 2, maxKeys: 100 });
  for (let i = 0; i < 1000; i++) l.fail(`10.0.${i >> 8}.${i & 255}`);
  assert.equal(l.size(), 100);
  l.fail('10.0.3.231');
  assert.ok(l.blockedFor('10.0.3.231') > 0, '최근 것은 남는다');
});

test('백업에는 폼이 없고 나머지는 같다. 서버의 DB 는 바뀌지 않는다', async t => {
  const dir = tmpDir('guideline-form-backup-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { sql, store, forms: f, database } = await testOrg(t);
  await store.commit({ ...META, changes: { 'rules/a/00-x.md': 'x' } });
  await f.create({ tokenId: null, revision: 1, payload: { pad: 'x'.repeat(MB) } });
  const file = await backupNow(to => database.tenant(DEFAULT_ORG_ID).run(tx => exportFile(tx, to)), path.join(dir, 'backups'));
  assert.ok(fs.statSync(file).size < 200 * KB, String(fs.statSync(file).size));
  const copy = new DatabaseSync(file, { readOnly: true });
  assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM forms').get().n, 0);
  assert.equal(Buffer.from(copy.prepare('SELECT content FROM file_versions').get().content).toString(), 'x');
  copy.close();
  assert.equal(await count(sql), 1);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'backups')), [path.basename(file)]);
});

test('서버가 뜰 때 이전 버전이 남긴 폼의 재료를 비운다', async t => {
  const dir = tmpDir('guideline-form-start-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { sql, forms: f, db } = await testOrg(t);
  const { id } = await f.create({ tokenId: null, revision: 1, payload: {} });
  await sql("UPDATE forms SET status = 'cancelled', payload = $1 WHERE id = $2", [JSON.stringify({ pad: 'x'.repeat(MB) }), id]);
  const r = await start({ port: 0, env: { AUTH_SECRET, SECRET_ENCRYPTION_KEYS: ENCRYPTION_KEYS, HOST: '127.0.0.1', PUBLIC_URL: 'http://127.0.0.1', DATABASE_URL: db.appUrl, GUIDELINE_DATA_DIR: dir, GUIDELINE_LANG: 'ko' }, log: () => {}, error: () => {} });
  await r.close();
  assert.ok((await payloadOf(sql, id)).length < KB);
});

/** 원시 소켓으로 total 만큼 보낸다. 답의 첫 줄과 본문, 서버가 끊기 전까지 보낸 양을 돌려준다. */
function sendLong(base, reqPath, total = 1024 * MB) {
  return new Promise(resolve => {
    const chunk = Buffer.alloc(256 * KB, 'x');
    let sent = 0;
    let text = '';
    const socket = net.connect(new URL(base).port, '127.0.0.1');
    socket.on('data', c => { text += c; }).on('error', () => {}).on('close', () => resolve({ text, sent }));
    socket.write(`POST ${reqPath} HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n`);
    const pump = () => {
      while (!socket.destroyed) {
        if (sent >= total) {
          socket.destroy();
          return;
        }
        sent += chunk.length;
        socket.write(`${chunk.length.toString(16)}\r\n`);
        socket.write(chunk);
        if (!socket.write('\r\n')) {
          socket.once('drain', pump);
          return;
        }
      }
    };
    pump();
  });
}

test('본문이 한도를 넘으면 413 을 보내고, 남은 본문은 조금만 받은 뒤 연결을 끊는다. 본문을 읽지 않는 주소도 같다', async t => {
  const s = await app(t);
  const big = await sendLong(s.base, '/api/v1/forms');
  assert.match(big.text, /^HTTP\/1\.1 413 /);
  assert.match(big.text, /2097152바이트를 넘었습니다/);
  assert.ok(big.sent < 1024 * MB, `${big.sent / MB}MB`);
  const none = await sendLong(s.base, '/nope');
  assert.match(none.text, /^HTTP\/1\.1 404 /);
  assert.ok(none.sent < 1024 * MB, `${none.sent / MB}MB`);
  assert.equal((await post(s, FORM)).status, 201);
});

test('조금씩 끝없이 보내는 본문은 시간으로 끊는다', async () => {
  const socket = { bytesRead: 0, destroyed: false, destroy() { this.destroyed = true; } };
  dropRest({ complete: false, socket, resume() {} }, { bytes: 100, ms: 60, everyMs: 5 });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(socket.destroyed, false);
  await new Promise(r => setTimeout(r, 100));
  assert.equal(socket.destroyed, true);
});
