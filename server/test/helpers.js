import http from 'node:http';
import { DEFAULT_ORG_ID } from '@sillplate/config';
import { openDatabase } from '../src/pg/database.ts';
import { openOrg } from '../src/org.ts';
import { sha256 } from '../src/pg/values.ts';
import { Snapshot, SnapshotCache } from '../src/snapshot.ts';
import { testDb } from './pg.js';
import { createApp } from '../src/app.js';
import { loadUi } from '../src/web/ui.js';

/** 파일들로 바로 만든 스냅숏. DB 가 없어도 되는 시험이 쓴다. */
export const snapshotFrom = files => new Snapshot(1, Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, c]) => ({ path, hash: sha256(Buffer.from(c)), content: Buffer.from(c) })));

/** 서버와 같은 로그인으로 연 DB. 시험이 끝나면 저절로 닫힌다. 바쁜 컴퓨터에서도 줄을 선 요청이 끝나게 연결을 오래 기다린다. */
export async function openTestDatabase(db) {
  const database = await openDatabase({ DATABASE_URL: db.appUrl, DATABASE_POOL_MAX: 5, dataDir: '/nonexistent' }, undefined, 60_000);
  db.onClose(() => database.close());
  return database;
}

/** 시험 하나가 쓰는 조직. HTTP 서버는 띄우지 않는다. sql 은 슈퍼유저로 돈다. */
export async function testOrg(t, { now, mode, formTimers, formLimits } = {}) {
  const db = await testDb(t, { mode });
  const database = await openTestDatabase(db);
  const org = openOrg({ tenant: database.tenant(DEFAULT_ORG_ID), cache: new SnapshotCache(), publicRead: true, now, formTimers, formLimits });
  return { db, database, org, store: storeOf(org), tokens: org.tokens, proposals: org.proposals, forms: org.forms, sql: db.sql };
}

/** 부를 때마다 1초씩 가는 시계. */
export function clock(start = '2026-10-07T00:00:00.000Z') {
  let t = Date.parse(start);
  return () => new Date((t += 1000));
}

export const META = { author: 'admin', message: '테스트', source: 'web' };

export const ADMIN = 'admin-token-'.padEnd(40, 'x');

/** 테스트용 설정. PUBLIC_URL 은 http://guideline.test */
export function testConfig(over = {}) {
  return {
    adminToken: ADMIN, publicValues: { publicRead: true }, publicUrl: new URL('http://guideline.test'), dataDir: '', port: 0, backupKeep: 3, trustProxy: false, publicRead: true, ...over,
  };
}

/**
 * node:http 로 요청한다. fetch 와 달리 Origin·Host 같은 헤더를 그대로 보낸다. 리다이렉트는 따라가지 않는다.
 * @param {string} base
 * @param {string} path
 * @param {{ method?: string, headers?: Record<string, string>, body?: string | Buffer, auth?: string }} [opts]
 */
export function request(base, path, { method = 'GET', headers = {}, body, auth } = {}) {
  const all = { ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...headers };
  return new Promise((resolve, reject) => {
    const req = http.request(base + path, { method, headers: all }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, body: buf, text: buf.toString('utf8'), json: () => JSON.parse(buf.toString('utf8')) });
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

/** 앱의 저장소에 시험이 쓰는 읽기를 더한 것. 앱과 같이 모두 비동기다. */
const storeOf = org => ({
  ...org.store,
  snapshot: async rev => (rev === undefined ? org.head() : org.snapshot(rev)),
  headRevision: async () => (await org.head()).rev,
  pathsAt: async rev => (rev === undefined ? await org.head() : await org.snapshot(rev)).list(),
  headHashes: async () => (await org.head()).hashes,
  fileAt: async (p, rev) => (rev === undefined ? await org.head() : await org.snapshot(rev)).read(p),
  hashAt: async (p, rev) => (rev === undefined ? await org.head() : await org.snapshot(rev)).hash(p),
});

/** 새 DB 로 앱을 띄운다. 테스트가 끝나면 닫는다. db 는 testDb 가 준 것이다. */
export async function startApp(t, { config = testConfig(), now, formTimers, formLimits, db } = {}) {
  db ??= await testDb(t);
  const database = await openTestDatabase(db);
  const lines = [];
  const ui = await loadUi();
  const app = createApp({ config, database, now, log: line => lines.push(line), formTimers, formLimits, ui });
  const { server } = app;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  // DB 보다 먼저 닫힌다.
  db.onClose(() => new Promise(resolve => {
    server.closeAllConnections();
    server.close(resolve);
  }));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { app, base, db, database, sql: db.sql, org: app.org, store: storeOf(app.org), tokens: app.org.tokens, proposals: app.org.proposals, forms: app.org.forms, lines, config, req: (path, opts) => request(base, path, opts) };
}

/** 폼을 POST 한다. Origin 은 기본으로 PUBLIC_URL 의 origin 이다. origin: null 이면 보내지 않는다. */
export function postForm(s, path, fields, { cookie, origin = s.config.publicUrl.origin, headers = {} } = {}) {
  return s.req(path, {
    method: 'POST',
    body: new URLSearchParams(fields).toString(),
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(origin ? { Origin: origin } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
  });
}

/** 관리자로 로그인하고 Cookie 헤더에 넣을 값을 돌려준다. */
export async function login(s) {
  const r = await postForm(s, '/login', { token: ADMIN, next: '/' });
  return r.headers['set-cookie'][0].split(';')[0];
}

/** 쿠키를 붙여 GET 한다. */
export function getAs(s, cookie, path) {
  return s.req(path, { headers: { Cookie: cookie } });
}

/** 화면에 실려 브라우저로 가는 데이터(props 와 messages). */
export const pageData = html => JSON.parse(/id="ui-data">([\s\S]*?)<\/script>/.exec(html)[1]);
