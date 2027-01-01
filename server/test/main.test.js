import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpDir } from '../../cli/test/helpers.js';
import { start } from '../src/main.js';
import { runCli } from '../src/cli.ts';
import { ADMIN, request } from './helpers.js';
import { AUTH_SECRET, ENCRYPTION_KEYS } from './login-config.js';
import { testDb } from './pg.js';

const bin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../bin/guideline-server.js');

async function env(t, over = {}) {
  const db = await testDb(t);
  const dir = tmpDir('guideline-main-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dir, db, env: { HOST: '127.0.0.1', DATABASE_URL: db.appUrl, AUTH_SECRET, SECRET_ENCRYPTION_KEYS: ENCRYPTION_KEYS, PUBLIC_URL: 'http://guideline.test', GUIDELINE_DATA_DIR: dir, GUIDELINE_SEED: 'off', ...over } };
}

/** 지금 비어 있는 포트. */
const freePort = () => new Promise(resolve => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});

function collector() {
  const lines = [];
  return { lines, fn: m => lines.push(m) };
}

test('start 는 health 에 답하고 닫힌다. 빈 서버는 백업하지 않고, 데이터가 있으면 뜰 때 바로 하나를 남긴다', async t => {
  const { dir, db, env: e } = await env(t);
  const log = collector();
  const r = await start({ port: 0, env: e, log: log.fn, error: log.fn });
  assert.equal(r.code, 0);
  db.onClose(() => r.close());
  assert.match(log.lines.join('\n'), new RegExp(`guideline-server listening on port ${r.port} \\(revision r0, http://guideline\\.test\\)`));
  const h = await request(`http://127.0.0.1:${r.port}`, '/api/v1/health');
  assert.equal(h.json().revision, 0);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'backups')), []);
  await r.close();
  const seeded = await start({ port: 0, env: { ...e, GUIDELINE_SEED: 'on' }, log: log.fn, error: log.fn });
  db.onClose(() => seeded.close());
  assert.equal(fs.readdirSync(path.join(dir, 'backups')).length, 1);
});

test('다시 띄워도 데이터가 남는다', async t => {
  const { db, env: e } = await env(t);
  const quiet = () => {};
  const first = await start({ port: 0, env: e, log: quiet, error: quiet });
  const base = `http://127.0.0.1:${first.port}`;
  const body = JSON.stringify({ title: '채움', changes: [{ path: 'rules/a/00-x.md', text: 'x', base: null }], apply: true });
  const imported = await request(base, '/api/v1/proposals', { method: 'POST', auth: ADMIN, headers: { 'Content-Type': 'application/json' }, body });
  assert.equal(imported.json().revision, 1);
  await first.close();
  const second = await start({ port: 0, env: e, log: quiet, error: quiet });
  db.onClose(() => second.close());
  assert.equal((await request(`http://127.0.0.1:${second.port}`, '/api/v1/health')).json().revision, 1);
});

test('없어진 WEB_UI 가 설정에 남아 있어도 뜨고, 쓰지 않는다고 한 번 알린다', async t => {
  for (const [value, want] of [['classic', 1], ['react', 1], ['', 0], [undefined, 0]]) {
    const { db, env: e } = await env(t, { WEB_UI: value });
    const log = collector();
    const r = await start({ port: 0, env: e, log: log.fn, error: log.fn });
    db.onClose(() => r.close?.());
    assert.equal(r.code, 0, String(value));
    assert.equal(log.lines.filter(l => l.includes('WEB_UI')).length, want, String(value));
    assert.match((await request(`http://127.0.0.1:${r.port}`, '/login')).text, /id="ui-data"/);
  }
});

test('설정이 틀리면 이유를 내고 code 1', async t => {
  const { env: e } = await env(t, { AUTH_SECRET: '' });
  const log = collector();
  assert.equal((await start({ port: 0, env: e, log: log.fn, error: log.fn })).code, 1);
  assert.deepEqual(log.lines, ['AUTH_SECRET is not set']);
});

test('GUIDELINE_DATA_DIR 에 쓸 수 없으면 uid 1000 권한을 안내하고 code 1', async t => {
  const { dir, env: e } = await env(t);
  const file = path.join(dir, 'not-a-dir');
  fs.writeFileSync(file, '');
  const log = collector();
  assert.equal((await start({ port: 0, env: { ...e, GUIDELINE_DATA_DIR: file }, log: log.fn, error: log.fn })).code, 1);
  assert.match(log.lines[0], /^cannot write to .*\. Make DATA_HOST_DIR writable by uid 1000 \(chown 1000:1000\)$/);
});

test('올리지 않은 DB, 옮기지 않은 guideline.db, 붙지 못하는 DB 면 할 일을 내고 code 1', async t => {
  const failed = async e => {
    const log = collector();
    assert.equal((await start({ port: 0, env: e, log: log.fn, error: log.fn })).code, 1);
    return log.lines.join('\n');
  };
  const { dir, env: e } = await env(t);
  assert.match(await failed({ ...e, DATABASE_URL: 'postgres://u:secret-pw@127.0.0.1:1/x' }), /^could not open the DB: .*ECONNREFUSED/);
  const empty = await testDb(t, { migrated: false });
  assert.match(await failed({ ...e, DATABASE_URL: empty.ownerUrl }), /guideline-server migrate/);
  assert.deepEqual(await failed({ ...e, DATABASE_URL: '' }), 'DATABASE_URL is not set');
  fs.writeFileSync(path.join(dir, 'guideline.db'), '');
  assert.match(await failed(e), /guideline\.db has not been moved to PostgreSQL yet\. Run guideline-server migrate/);
});

test('백업이 있는 폴더에 빈 DB 가 붙으면 뜨지 않는다. 씨앗도 넣지 않는다', async t => {
  const { dir, db, env: e } = await env(t, { GUIDELINE_SEED: 'on' });
  fs.mkdirSync(path.join(dir, 'backups'));
  fs.writeFileSync(path.join(dir, 'backups', 'guideline-20261225-000000.db'), '');
  const log = collector();
  assert.equal((await start({ port: 0, env: e, log: log.fn, error: log.fn })).code, 1);
  assert.match(log.lines[0], /this database is empty[\s\S]*guideline-server restore/);
  assert.deepEqual(await db.sql('SELECT id FROM revisions'), []);
});

test('서버가 도는 동안에는 복원하지 않는다. DB 연결이 끊겼다 이어져도 같다', async t => {
  const { dir, db, env: e } = await env(t, { GUIDELINE_SEED: 'on' });
  const quiet = () => {};
  const r = await start({ port: 0, env: e, log: quiet, error: quiet });
  db.onClose(() => r.close());
  const [backup] = fs.readdirSync(path.join(dir, 'backups'));
  const restore = async () => {
    const err = [];
    const code = await runCli(['restore', path.join(dir, 'backups', backup)], { DATABASE_URL: db.ownerUrl, GUIDELINE_DATA_DIR: dir }, { out: quiet, err: l => err.push(l) });
    return { code, err: err.join() };
  };
  assert.match((await restore()).err, /the server is running/);
  await db.sql('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = $1 AND datname = $2', [db.app, db.name]);
  await new Promise(resolve => setTimeout(resolve, 2500));
  assert.match((await restore()).err, /the server is running/);
  assert.equal((await request(`http://127.0.0.1:${r.port}`, '/ready')).status, 200);
  await r.close();
  assert.equal((await restore()).code, 0);
});

test('실행 파일은 듣기 시작하고 SIGTERM 에 0 으로 끝난다', async t => {
  const { env: e } = await env(t, { PORT: String(await freePort()) });
  const child = spawn(process.execPath, [bin], { env: { ...process.env, ...e }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => child.kill('SIGKILL'));
  const port = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', d => {
      out += d;
      const m = /listening on port (\d+)/.exec(out);
      if (m) resolve(Number(m[1]));
    });
    child.on('exit', code => reject(new Error(`일찍 끝났다: ${code}`)));
  });
  assert.equal((await request(`http://127.0.0.1:${port}`, '/api/v1/health')).status, 200);
  const exited = new Promise(resolve => child.on('exit', resolve));
  child.kill('SIGTERM');
  assert.equal(await exited, 0);
});

test('멈출 때 기다리던 폼의 결과에 답하고 바로 닫힌다', async t => {
  const { db, env: e } = await env(t);
  const quiet = () => {};
  const r = await start({ port: 0, env: e, log: quiet, error: quiet });
  db.onClose(() => r.close());
  const base = `http://127.0.0.1:${r.port}`;
  const json = { 'Content-Type': 'application/json' };
  await request(base, '/api/v1/proposals', { method: 'POST', auth: ADMIN, headers: json, body: JSON.stringify({ title: 'x', apply: true, changes: [{ path: 'rules/a/00-x.md', text: 'x', base: null }] }) });
  const form = { formVersion: 2, revision: 1, project: { name: 'p' }, items: [], overrides: [] };
  const { id } = (await request(base, '/api/v1/forms', { method: 'POST', auth: ADMIN, headers: json, body: JSON.stringify(form) })).json();
  const waiting = request(base, `/api/v1/forms/${id}/result?wait=30`, { auth: ADMIN });
  await new Promise(resolve => setTimeout(resolve, 300));
  const from = Date.now();
  await r.close();
  assert.ok(Date.now() - from < 3000);
  assert.deepEqual((await waiting).json(), { status: 'pending' });
});
