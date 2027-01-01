import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ORG_ID } from '@sillplate/config';
import { tmpDir } from '../../cli/test/helpers.js';
import { composeProblems, preflight } from '../src/preflight.ts';
import { legacyDb } from './legacy.js';
import { testDb } from './pg.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOKEN = 'x'.repeat(40);
const KEYS = `k1:${Buffer.alloc(32, 1).toString('base64')}`;
const PASSWORD = 'p@ss/w:o#r%d';
const OK = { AUTH_SECRET: TOKEN, SECRET_ENCRYPTION_KEYS: KEYS, PUBLIC_URL: 'https://g.example.com', DATA_HOST_DIR: '/data/g', POSTGRES_PASSWORD: `'${PASSWORD}'` };
const DOCS_OVERRIDE = `services:
  server:
    ports: !reset []
    networks: !override
      - proxy
networks:
  proxy:
    external: true
    name: \${PROXY_NETWORK:?PROXY_NETWORK is required}
`;
// config 는 Docker 가 꺼져 있어도 된다. compose 가 없는 컴퓨터에서만 건너뛴다. CI 에는 있다.
const hasCompose = spawnSync('docker', ['compose', 'version']).status === 0;

/** compose 가 값을 푼 결과. 저장소의 .env 는 읽지 않는다. */
function config(t, env, override) {
  const dir = tmpDir('guideline-compose-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, '.env'), Object.entries(env).map(([k, v]) => `${k}=${v}\n`).join(''));
  const files = ['-f', path.join(repo, 'compose.yaml')];
  if (override) {
    fs.writeFileSync(path.join(dir, 'compose.override.yaml'), override);
    files.push('-f', path.join(dir, 'compose.override.yaml'));
  }
  const r = spawnSync('docker', ['compose', '--env-file', path.join(dir, '.env'), ...files, 'config', '--format', 'json'], { env: { PATH: process.env.PATH, HOME: process.env.HOME }, encoding: 'utf8' });
  const all = r.status === 0 ? JSON.parse(r.stdout) : null;
  return { code: r.status, err: r.stderr, all, server: all?.services.server ?? null };
}

test('compose: 0.33 의 이름만 있으면 값을 풀 때 새 이름을 말하고 멈춘다. 새 이름을 적으면 지나간다', { skip: !hasCompose }, t => {
  for (const [k, v] of [['ADMIN_TOKEN', TOKEN], ['PUBLIC_READ', '0'], ['BACKUP_KEEP', '30']]) {
    const old = config(t, { ...OK, [k]: v });
    assert.notEqual(old.code, 0, k);
    assert.match(old.err, new RegExp(`${k} was renamed to GUIDELINE_${k}`));
    // 되돌릴 때를 위해 옛 이름을 남겨 두어도 된다. 쓰는 것은 새 이름의 값뿐이다.
    const both = config(t, { ...OK, [k]: v, [`GUIDELINE_${k}`]: '1' });
    assert.equal(both.code, 0, both.err);
    assert.equal(both.server.environment[`GUIDELINE_${k}`], '1');
    assert.equal(k in both.server.environment, false);
  }
});

test('compose: 정하지 않은 것은 빈 값으로 넘겨 서버가 가려낸다. 문서의 override 예시도 그대로 쓴다', { skip: !hasCompose }, t => {
  const { code, err, server } = config(t, { ...OK, GUIDELINE_LANG: 'ko', PROXY_NETWORK: 'edge' }, DOCS_OVERRIDE);
  assert.equal(code, 0, err);
  assert.deepEqual(server.environment, {
    AUTH_SECRET: TOKEN, SECRET_ENCRYPTION_KEYS: KEYS, PUBLIC_URL: OK.PUBLIC_URL, GUIDELINE_BACKUP_KEEP: '14', TRUST_PROXY: '', GUIDELINE_TRUST_PROXY: '', GUIDELINE_ADMIN_TOKEN: '', GUIDELINE_PUBLIC_READ: '', GUIDELINE_LANG: 'ko', GUIDELINE_SEED: 'on',
    DATABASE_URL: 'postgres://guideline_app@localhost/guideline?host=/var/run/postgresql', PGPASSWORD: PASSWORD,
  });
  assert.deepEqual(Object.keys(server.networks), ['proxy']);
});

test('compose: 새로 필요한 값이 없으면 값을 풀 때 멈춘다. 쓰던 서버는 내려가지 않는다', { skip: !hasCompose }, t => {
  for (const name of ['POSTGRES_PASSWORD', 'AUTH_SECRET', 'SECRET_ENCRYPTION_KEYS']) {
    const r = config(t, { ...OK, [name]: '' });
    assert.notEqual(r.code, 0, name);
    assert.match(r.err, new RegExp(`${name} is required`));
  }
});

test('compose: 0.35 의 설정에 두 값만 더하면 뜬다. 옛 관리자 토큰과 공개 여부는 그대로 서버에 간다', { skip: !hasCompose }, t => {
  const { server, all } = config(t, { ...OK, GUIDELINE_ADMIN_TOKEN: TOKEN, GUIDELINE_TRUST_PROXY: '1', GUIDELINE_PUBLIC_READ: '0' });
  const { GUIDELINE_ADMIN_TOKEN, GUIDELINE_PUBLIC_READ } = server.environment;
  assert.deepEqual([GUIDELINE_ADMIN_TOKEN, GUIDELINE_PUBLIC_READ], [TOKEN, '0']);
  const { problems, notes } = composeProblems(all);
  assert.deepEqual(problems, []);
  assert.match(notes.join(), /GUIDELINE_TRUST_PROXY is no longer used/);
});

test('compose: 비밀번호는 하나를 함께 쓰고, 서버는 슈퍼유저가 아니며, 검사는 up 에 끼지 않는다', { skip: !hasCompose }, t => {
  const { all } = config(t, OK);
  const { postgres, backup, migrate, grant, server } = all.services;
  assert.deepEqual(Object.keys(all.services).sort(), ['backup', 'grant', 'migrate', 'postgres', 'server']);
  assert.equal(backup.image, postgres.image, 'pg_dump 의 판이 서버와 같아야 한다');
  assert.equal(backup.environment.PGPASSWORD, PASSWORD);
  assert.equal(postgres.environment.POSTGRES_PASSWORD, PASSWORD);
  for (const s of [migrate, grant, server]) {
    assert.equal(s.environment.PGPASSWORD, PASSWORD);
    assert.ok(!s.environment.DATABASE_URL.includes(PASSWORD));
  }
  assert.equal(new URL(server.environment.DATABASE_URL).username, 'guideline_app');
  assert.equal(postgres.ports, undefined, 'DB 의 포트를 밖에 열지 않는다');
  assert.match(postgres.environment.POSTGRES_INITDB_ARGS, /--auth-local=scram-sha-256/);
  assert.deepEqual(server.ports.map(p => [p.target, p.published]), [[3000, '3000']]);
  assert.deepEqual(['migrate', 'grant', 'server'].filter(n => all.services[n].build), ['migrate'], '이미지는 하나만 짓는다');
});

const pre = (t, over = {}, override = undefined) => composeProblems(config(t, { ...OK, ...over }, override).all);

test('preflight: 문서의 override 는 지나가고, override 에만 있는 잘못을 찾는다', { skip: !hasCompose }, t => {
  assert.deepEqual(pre(t, { PROXY_NETWORK: 'edge' }, DOCS_OVERRIDE), { problems: [], notes: [], adminToken: false });
  // compose 는 override 의 environment 를 보지 못한다. 0.34.0 의 배포를 멈춘 것이 이것이다.
  const env = lines => `services:\n  server:\n    environment:\n${lines.map(l => `      ${l}\n`).join('')}`;
  assert.deepEqual(pre(t, {}, env(['PUBLIC_READ: "0"'])).problems, ['PUBLIC_READ was renamed to GUIDELINE_PUBLIC_READ. Rename it and start again']);
  assert.deepEqual(pre(t, { GUIDELINE_PUBLIC_READ: '0' }, env(['PUBLIC_READ: "0"'])).problems, []);
  assert.match(pre(t, {}, env(['TRUST_PROXY: "1"'])).problems.join(), /^TRUST_PROXY must be proxy addresses or ranges/);
  assert.deepEqual(pre(t, {}, env(['PUBLIC_URL: g.example.com'])).problems, ['PUBLIC_URL must be an address starting with http:// or https://']);
  assert.match(pre(t, {}, 'services:\n  server:\n    volumes: !override\n      - /data/g:/data\n').problems.join(), /does not share \/var\/run\/postgresql/);
  assert.match(pre(t, {}, 'services:\n  server:\n    volumes:\n      - /other:/data\n').problems.join(), /use different data folders/);
  for (const name of ['AUTH_SECRET', 'SECRET_ENCRYPTION_KEYS', 'GUIDELINE_ADMIN_TOKEN']) {
    const file = pre(t, {}, env([`${name}: !reset null`, `${name}_FILE: /run/secrets/x`]));
    assert.deepEqual(file.problems, [], name);
    assert.match(file.notes.join(), new RegExp(`${name}_FILE was not checked`));
  }
});

test('preflight: DB 와 데이터 폴더를 보고, 아무것도 저장하지 않는다', { skip: !hasCompose }, async t => {
  const db = await testDb(t, { migrated: false });
  const dir = tmpDir('guideline-preflight-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = JSON.stringify(config(t, OK).all);
  const run = async (over = {}, text = input) => {
    const lines = [];
    const code = await preflight(text, { DATABASE_URL: db.ownerUrl, GUIDELINE_DATA_DIR: dir, ...over }, { out: l => lines.push(l), err: l => lines.push(l) });
    return { code, text: lines.join('\n') };
  };
  assert.deepEqual(await run(), { code: 0, text: 'database: ready\nready to deploy' });
  const wrong = new URL(db.ownerUrl);
  wrong.password = 'wrong';
  const rejected = await run({ DATABASE_URL: wrong.toString() });
  assert.equal(rejected.code, 1);
  assert.match(rejected.text, /rejected POSTGRES_PASSWORD[\s\S]*not ready to deploy: 1 problem\. The running server was not touched/);
  const legacy = path.join(dir, 'guideline.db');
  fs.copyFileSync(path.join(repo, 'server/test/fixtures/0.33.1/guideline.db'), legacy);
  const ok = await run();
  assert.equal(ok.code, 0, ok.text);
  assert.match(ok.text, /will be moved to PostgreSQL \(up to r8\)/);
  assert.match(ok.text, /note: GUIDELINE_ADMIN_TOKEN is empty/);
  assert.deepEqual(fs.readdirSync(dir), ['guideline.db']);
  assert.deepEqual(await db.sql("SELECT to_regclass('public.revisions') AS t"), [{ t: null }]);
  fs.writeFileSync(legacy, 'broken');
  assert.match((await run()).text, /damaged or is not a guideline DB/);
  fs.rmSync(legacy);
  fs.writeFileSync(path.join(dir, 'postgres.json'), '{}');
  assert.match((await run()).text, /this database is empty/);
  assert.equal((await run({}, 'not json')).code, 2);
});

test('preflight: 0.35 의 DB 는 배포할 수 있다고 하고, 옛 관리자 토큰이 비었으면 먼저 알린다', { skip: !hasCompose }, async t => {
  const { db } = await legacyDb(t);
  const dir = tmpDir('guideline-preflight-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // 쓰던 서버의 폴더에는 표시와 백업이 있다. 그것만 보고 DB 를 잃었다고 하면 안 된다.
  await db.sql("INSERT INTO revisions (org_id, id, created_at, author, message, source) VALUES ($1, 1, now(), 'admin', 'm', 'web')", [DEFAULT_ORG_ID]);
  fs.writeFileSync(path.join(dir, 'postgres.json'), '{}');
  const run = async env => {
    const lines = [];
    const code = await preflight(JSON.stringify(config(t, { ...OK, ...env }).all), { DATABASE_URL: db.ownerUrl, GUIDELINE_DATA_DIR: dir }, { out: l => lines.push(l), err: l => lines.push(l) });
    return { code, text: lines.join('\n') };
  };
  const without = await run({});
  assert.equal(without.code, 0, without.text);
  assert.match(without.text, /note: GUIDELINE_ADMIN_TOKEN is empty\. CLIs and agents/);
  assert.deepEqual(await run({ GUIDELINE_ADMIN_TOKEN: TOKEN }), { code: 0, text: 'database: ready\nready to deploy' });
  assert.deepEqual(await db.sql("SELECT to_regclass('core.instance') AS t"), [{ t: null }], '아무것도 저장하지 않는다');
});
