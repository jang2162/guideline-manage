import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpDir } from '../../cli/test/helpers.js';
import { start } from '../src/main.js';
import { currentLocale, setLocale } from '../../cli/src/i18n.js';
import { ADMIN, request } from './helpers.js';
import { AUTH_SECRET, ENCRYPTION_KEYS } from './login-config.js';
import { testDb } from './pg.js';

const HANGUL = /[가-힣]/;

async function boot(t, over = {}, dir = null, db = null) {
  db ??= await testDb(t);
  const dataDir = dir ?? tmpDir('guideline-seed-');
  if (!dir) t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const prev = currentLocale();
  t.after(() => setLocale(prev));
  const r = await start({ port: 0, env: { AUTH_SECRET, SECRET_ENCRYPTION_KEYS: ENCRYPTION_KEYS, PUBLIC_URL: 'http://guideline.test', HOST: '127.0.0.1', GUIDELINE_DATA_DIR: dataDir, DATABASE_URL: db.appUrl, ...over }, log: () => {}, error: () => {} });
  assert.equal(r.code, 0);
  let closed = false;
  const close = async () => {
    if (!closed) await r.close();
    closed = true;
  };
  db.onClose(close);
  const base = `http://127.0.0.1:${r.port}`;
  return { r: { ...r, close }, dataDir, get: p => request(base, p, { auth: ADMIN }) };
}

test('빈 서버를 띄우면 서버 언어의 씨앗이 리비전 1 로 들어간다', async t => {
  const s = await boot(t, { GUIDELINE_LANG: 'en' });
  const rev = (await s.get('/api/v1/revisions')).json();
  const list = rev.revisions ?? rev;
  assert.equal(list.length, 1);
  assert.equal(list[0].author, 'system');
  assert.equal(list[0].source, 'seed');
  for (const p of ['docs/authoring.md', 'skills/guideline-sync/SKILL.md', 'skills/guideline-export/SKILL.md']) {
    const f = await s.get(`/api/v1/files/${p}`);
    assert.equal(f.status, 200, p);
    assert.ok(!HANGUL.test(f.text), p);
  }
});

test('한국어 서버의 씨앗은 한국어이고, 리비전이 있으면 다시 넣지 않는다', async t => {
  const dataDir = tmpDir('guideline-seed-');
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const db = await testDb(t);
  const first = await boot(t, { GUIDELINE_LANG: 'ko' }, dataDir, db);
  assert.match((await first.get('/api/v1/files/docs/authoring.md')).text, /이 저장소에 지침을 쓰는 규칙/);
  await first.r.close();
  const second = await boot(t, { GUIDELINE_LANG: 'en' }, dataDir, db);
  const rev = (await second.get('/api/v1/revisions')).json();
  assert.equal((rev.revisions ?? rev).length, 1);
});

test('GUIDELINE_SEED=off 면 넣지 않는다', async t => {
  const s = await boot(t, { GUIDELINE_SEED: 'off' });
  const rev = (await s.get('/api/v1/revisions')).json();
  assert.equal((rev.revisions ?? rev).length, 0);
});
