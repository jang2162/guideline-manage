import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';
import { scheduleBackups } from '../src/backup.js';
import { runCli } from '../src/cli.ts';
import { errorLine } from '../src/error-line.ts';
import { scheduleSweep } from '../src/sweep.js';
import { tmpDir } from '../../cli/test/helpers.js';
import { ADMIN, META, request, startApp } from './helpers.js';
import { AUTH_SECRET, ENCRYPTION_KEYS } from './login-config.js';
import { testDb } from './pg.js';

const bin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../bin/guideline-server.js');
const VALUE = 'row-value-not-logged';
const PASSWORD = 'p4ss-not-logged';
const FORM = { formVersion: 2, revision: 1, project: { name: VALUE, path: '/x/p', form: 'ruler', isNew: false, gitRepo: true, dirty: false }, items: [], overrides: [] };

/** 폼을 넣을 때 나는 오류. 앞의 것은 문구에, 뒤의 것은 detail 에 행의 값이 있다. */
const BREAKS = [
  ['22P02', ["CREATE FUNCTION public.boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM NEW.payload::int; RETURN NEW; END $$", 'CREATE TRIGGER boom BEFORE INSERT ON forms FOR EACH ROW EXECUTE FUNCTION public.boom()']],
  ['23514', ['DROP TRIGGER IF EXISTS boom ON forms', `ALTER TABLE forms ADD CONSTRAINT boom CHECK (payload NOT LIKE '%${VALUE}%')`]],
];
const postForm = req => req('/api/v1/orgs/default/forms', { method: 'POST', auth: ADMIN, body: JSON.stringify(FORM), headers: { 'Content-Type': 'application/json' } });

/** 진짜 서버 프로세스. 출력을 모두 모은다. */
function serve(t, env) {
  const dir = tmpDir('guideline-log-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const child = spawn(process.execPath, [bin], {
    env: { PATH: process.env.PATH, HOST: '127.0.0.1', PORT: '0', PUBLIC_URL: 'http://guideline.test', AUTH_SECRET, SECRET_ENCRYPTION_KEYS: ENCRYPTION_KEYS, GUIDELINE_DATA_DIR: dir, GUIDELINE_SEED: 'off', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const s = { child, output: '', exited: new Promise(resolve => child.on('close', resolve)) };
  for (const stream of [child.stdout, child.stderr]) stream.on('data', d => { s.output += d; });
  t.after(() => child.kill('SIGKILL'));
  return s;
}
async function until(check) {
  for (const end = Date.now() + 25_000; Date.now() < end;) {
    const found = check();
    if (found) return found;
    await sleep(20);
  }
  return assert.fail('기다리던 것이 오지 않았다');
}

test('서버의 로그에 행의 값과 DB 비밀번호가 없고, 오류의 번호는 있다', async t => {
  const db = await testDb(t);
  const s = serve(t, { DATABASE_URL: db.appUrl, PORT: String(20_000 + Math.floor(Math.random() * 20_000)) });
  db.onClose(async () => { s.child.kill('SIGTERM'); await s.exited; });
  const port = await until(() => /listening on port (\d+)/.exec(s.output)?.[1]);
  const at = (p, opts) => request(`http://127.0.0.1:${port}`, p, opts);
  const seeded = await at('/api/v1/orgs/default/proposals', { method: 'POST', auth: ADMIN, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 't', apply: true, changes: [{ path: 'rules/a/a.md', text: 'a', base: null }] }) });
  assert.equal(seeded.status, 201, seeded.text);
  for (const [code, statements] of BREAKS) {
    for (const q of statements) await db.sql(q);
    const r = await postForm(at);
    assert.equal(r.status, 500, code);
    assert.ok(!r.text.includes(VALUE), code);
    await until(() => s.output.includes(`"code":"${code}"`));
  }
  assert.ok(!s.output.includes(VALUE) && !s.output.includes('Failing row'), s.output);
  assert.ok(!s.output.includes('postgres://') && !s.output.includes(`${db.app}@`) && !s.output.includes(ADMIN));
});

test('로거가 없을 때 콘솔에 찍는 오류에도 행의 값이 없다', async t => {
  const s = await startApp(t);
  await s.store.commit({ ...META, changes: { 'rules/a/a.md': 'a\n' } });
  const written = t.mock.method(console, 'error', () => {});
  for (const [, statements] of BREAKS) {
    for (const q of statements) await s.sql(q);
    assert.equal((await postForm(s.req)).status, 500);
  }
  const shown = inspect(written.mock.calls.map(c => c.arguments), { depth: 10 });
  assert.deepEqual(written.mock.calls.map(c => c.arguments[0].code), ['22P02', '23514']);
  assert.ok(!shown.includes(VALUE) && !shown.includes('Failing row'), shown);
});

test('한 줄로 알리는 오류(명령, 백업, 폼 치우기)에도 행의 값이 없다', async t => {
  const db = await testDb(t);
  const e = await db.sql(`SELECT '${VALUE}'::int`).catch(x => x);
  assert.match(e.message, new RegExp(VALUE), '시험의 재료: 문구에 값이 있다');
  assert.equal(errorLine(e), 'error 22P02');
  assert.equal(errorLine(new Error('disk full')), 'disk full');
  const lines = [];
  const fail = async () => { throw e; };
  const dir = tmpDir('guideline-log-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  (await scheduleSweep({ sweep: fail }, { log: l => lines.push(l) }))();
  await (await scheduleBackups(fail, dir, 1, { log: l => lines.push(l) }))();
  // migrate 가 읽는 기록을 망가뜨려 명령이 DB 의 오류로 끝나게 한다.
  await db.sql(`CREATE FUNCTION public.boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM '${VALUE}'::int; RETURN NEW; END $$`);
  await db.sql('CREATE TRIGGER boom BEFORE INSERT ON kysely_migration FOR EACH ROW EXECUTE FUNCTION public.boom()');
  await db.sql('DELETE FROM kysely_migration');
  await db.sql(`DROP TABLE ${(await db.sql("SELECT string_agg(quote_ident(relname), ', ') AS n FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname NOT LIKE 'kysely%'"))[0].n} CASCADE`);
  const code = await runCli(['migrate'], { DATABASE_URL: db.ownerUrl, GUIDELINE_DATA_DIR: dir }, { out: l => lines.push(l), err: l => lines.push(l) });
  assert.equal(code, 1);
  assert.match(lines.join('\n'), /form cleanup failed: error 22P02\nbackup failed: error 22P02\n[\s\S]*error: error 22P02/);
  assert.ok(!lines.join('\n').includes(VALUE));
});

test('DB 에 붙지 못해 뜨지 않는 서버는 비밀번호와 주소를 내지 않고 까닭을 낸다', async t => {
  const db = await testDb(t);
  const wrong = Object.assign(new URL(db.appUrl), { password: PASSWORD }).toString();
  const urls = [wrong, `postgres://u:${PASSWORD}@127.0.0.1:1/x`, `postgres://u:${PASSWORD}@127.0.0.1:port/x`];
  await Promise.all(urls.map(async url => {
    const s = serve(t, { DATABASE_URL: url });
    assert.equal(await s.exited, 1, url);
    assert.ok(s.output.length > 0);
    for (const secret of [PASSWORD, 'postgres://', ADMIN]) assert.ok(!s.output.includes(secret), s.output);
  }));
});
