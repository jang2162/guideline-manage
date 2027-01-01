import assert from 'node:assert/strict';
import http from 'node:http';
import { DEFAULT_ORG_ID } from '@sillplate/config';
import { openDatabase } from '../src/pg/database.ts';
import { createLogin } from '../src/accounts/login.ts';
import { readInstance } from '../src/accounts/instance.ts';
import { settlePublicRead } from '../src/accounts/public-read.ts';
import { openOrg } from '../src/org.ts';
import { sha256 } from '../src/pg/values.ts';
import { Snapshot, SnapshotCache } from '../src/snapshot.ts';
import { ADMIN, LOGIN_CONFIG, PASSWORD } from './login-config.js';
import { checkAtEnd, testDb } from './pg.js';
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

/**
 * 시험에 주는 비동기 함수를 감싸, 부르고 기다리지 않은 것이 있으면 시험을 떨어뜨린다. 저장이 끝나기 전에 다음 줄이 도는 시험은 바쁠 때만 떨어져 찾기 어렵다.
 * 글자로 찾지 않는 것은 Promise 를 돌려주는 짧은 함수로 한 번 감싸면 놓치기 때문이다.
 * @param {import('node:test').TestContext} t
 */
export function watcher(t, atEnd = checkAtEnd) {
  const floating = new Map();
  class Watched extends Promise {
    static get [Symbol.species]() {
      return Promise;
    }

    then(...args) {
      floating.delete(this);
      return super.then(...args);
    }
  }
  atEnd(t, () => {
    if (floating.size) assert.fail(`기다리지 않은 호출 ${floating.size}개:\n${[...floating.values()].join('\n')}`);
  });
  const fn = (name, f) => (...args) => {
    const result = f(...args);
    if (!(result instanceof Promise)) return result;
    const p = new Watched((resolve, reject) => { result.then(resolve, reject); });
    const at = new Error().stack.split('\n').slice(2).filter(l => l.includes('/test/')).slice(0, 2).map(l => l.trim()).join(' ');
    floating.set(p, `${name} ${at}`);
    return p;
  };
  return { fn, all: o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'function' ? fn(k, v) : v])) };
}

/** 시험 하나가 쓰는 조직. HTTP 서버는 띄우지 않는다. sql 은 슈퍼유저로 돈다. */
export async function testOrg(t, { now, mode, formTimers, formLimits } = {}) {
  const db = await testDb(t, { mode });
  const database = await openTestDatabase(db);
  const org = openOrg({ tenant: database.tenant(DEFAULT_ORG_ID), cache: new SnapshotCache(), now, formTimers, formLimits });
  const { all, fn } = watcher(t);
  return { db, database, org, store: all(storeOf(org)), tokens: all(org.tokens), proposals: all(org.proposals), forms: all(org.forms), sql: fn('sql', db.sql) };
}

/** 부를 때마다 1초씩 가는 시계. */
export function clock(start = '2026-10-07T00:00:00.000Z') {
  let t = Date.parse(start);
  return () => new Date((t += 1000));
}

export const META = { author: 'admin', message: '테스트', source: 'web' };

export { ADMIN };

/** 테스트용 설정. PUBLIC_URL 은 http://guideline.test */
export function testConfig(over = {}) {
  return {
    ...LOGIN_CONFIG, publicValues: {}, publicUrl: new URL('http://guideline.test'), dataDir: '', port: 0, backupKeep: 3, publicRead: true, ...over,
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
  const instance = await readInstance(database.pg.pool);
  await settlePublicRead(database.tenant(DEFAULT_ORG_ID), config.publicRead, instance);
  const events = [];
  const auth = createLogin({ config, pg: database.pg, adopted: instance.adopted, lang: 'ko', log: line => events.push(line) });
  const app = createApp({ config, database, auth, now, log: line => lines.push(line), formTimers, formLimits, ui });
  const { server } = app;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  // DB 보다 먼저 닫힌다.
  db.onClose(() => new Promise(resolve => {
    server.closeAllConnections();
    server.close(resolve);
  }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const { all, fn } = watcher(t);
  const { org } = app;
  return {
    app, auth, events, base, db, database, org, lines, config, sql: fn('sql', db.sql), req: fn('req', (path, opts) => request(base, path, opts)),
    store: all(storeOf(org)), tokens: all(org.tokens), proposals: all(org.proposals), forms: all(org.forms),
  };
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

/** 계정 `admin` 으로 로그인한 Cookie 헤더의 값. 로그인 자체는 login.test.js 가 본다. */
export const login = async s => s.db.cookie;

/** 진짜로 로그인해 새 세션을 만든다. 세션이 둘 있어야 하거나 로그인 자체를 보는 시험이 쓴다. */
export async function signIn(s, { username = 'admin', password = PASSWORD } = {}) {
  const r = await s.req('/api/auth/sign-in', { method: 'POST', body: JSON.stringify({ login: username, password }), headers: { 'Content-Type': 'application/json', Origin: s.config.publicUrl.origin } });
  if (r.status !== 200) throw new Error(`로그인하지 못했다: ${r.status} ${r.text}`);
  return r.headers['set-cookie'].find(c => c.includes('session_token=')).split(';')[0];
}

/** 쿠키를 붙여 GET 한다. */
export function getAs(s, cookie, path) {
  return s.req(path, { headers: { Cookie: cookie } });
}

/** 화면에 실려 브라우저로 가는 데이터(props 와 messages). */
export const pageData = html => JSON.parse(/id="ui-data">([\s\S]*?)<\/script>/.exec(html)[1]);
