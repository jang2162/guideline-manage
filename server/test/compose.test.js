import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpDir } from '../../cli/test/helpers.js';
import { composeProblems, preflight } from '../src/preflight.ts';
import { testDb } from './pg.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOKEN = 'x'.repeat(40);
const PASSWORD = 'p@ss/w:o#r%d';
const OK = { GUIDELINE_ADMIN_TOKEN: TOKEN, PUBLIC_URL: 'https://g.example.com', DATA_HOST_DIR: '/data/g', POSTGRES_PASSWORD: `'${PASSWORD}'` };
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
  const { GUIDELINE_ADMIN_TOKEN, ...rest } = OK;
  const admin = config(t, { ...rest, ADMIN_TOKEN: TOKEN });
  assert.notEqual(admin.code, 0);
  assert.match(admin.err, /GUIDELINE_ADMIN_TOKEN is required\. Before 0\.34 its name was ADMIN_TOKEN/);
  for (const [k, v] of [['PUBLIC_READ', '0'], ['TRUST_PROXY', '1'], ['BACKUP_KEEP', '30']]) {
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

test('compose: 0.34 의 설정에 POSTGRES_PASSWORD 만 더하면 뜬다. 문서의 override 예시도 그대로 쓴다', { skip: !hasCompose }, t => {
  const { code, err, server } = config(t, { ...OK, GUIDELINE_LANG: 'ko', PROXY_NETWORK: 'edge' }, DOCS_OVERRIDE);
  assert.equal(code, 0, err);
  assert.deepEqual(server.environment, {
    GUIDELINE_ADMIN_TOKEN: TOKEN, PUBLIC_URL: OK.PUBLIC_URL, GUIDELINE_BACKUP_KEEP: '14', GUIDELINE_TRUST_PROXY: '0', GUIDELINE_PUBLIC_READ: '1', GUIDELINE_LANG: 'ko', GUIDELINE_SEED: 'on',
    DATABASE_URL: 'postgres://guideline_app@localhost/guideline?host=/var/run/postgresql', PGPASSWORD: PASSWORD,
  });
  assert.deepEqual(Object.keys(server.networks), ['proxy']);
});

test('compose: POSTGRES_PASSWORD 가 없으면 값을 풀 때 멈춘다. 0.34 의 서버는 내려가지 않는다', { skip: !hasCompose }, t => {
  const r = config(t, { ...OK, POSTGRES_PASSWORD: '' });
  assert.notEqual(r.code, 0);
  assert.match(r.err, /POSTGRES_PASSWORD is required/);
});

test('compose: 비밀번호는 하나를 함께 쓰고, 서버는 슈퍼유저가 아니며, 검사는 up 에 끼지 않는다', { skip: !hasCompose }, t => {
  const { all } = config(t, OK);
  const { postgres, migrate, grant, server } = all.services;
  assert.deepEqual(Object.keys(all.services).sort(), ['grant', 'migrate', 'postgres', 'server']);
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
  assert.deepEqual(pre(t, { PROXY_NETWORK: 'edge' }, DOCS_OVERRIDE), { problems: [], notes: [] });
  // compose 는 override 의 environment 를 보지 못한다. 0.34.0 의 배포를 멈춘 것이 이것이다.
  const env = lines => `services:\n  server:\n    environment:\n${lines.map(l => `      ${l}\n`).join('')}`;
  assert.deepEqual(pre(t, {}, env(['TRUST_PROXY: "1"'])).problems, ['TRUST_PROXY was renamed to GUIDELINE_TRUST_PROXY. Rename it and start again']);
  assert.deepEqual(pre(t, { GUIDELINE_TRUST_PROXY: '1' }, env(['TRUST_PROXY: "1"'])).problems, []);
  assert.deepEqual(pre(t, {}, env(['PUBLIC_URL: g.example.com'])).problems, ['PUBLIC_URL must be an address starting with http:// or https://']);
  assert.match(pre(t, {}, 'services:\n  server:\n    volumes: !override\n      - /data/g:/data\n').problems.join(), /does not share \/var\/run\/postgresql/);
  assert.match(pre(t, {}, 'services:\n  server:\n    volumes:\n      - /other:/data\n').problems.join(), /use different data folders/);
  const file = pre(t, {}, env(['GUIDELINE_ADMIN_TOKEN: !reset null', 'GUIDELINE_ADMIN_TOKEN_FILE: /run/secrets/x']));
  assert.deepEqual(file.problems, []);
  assert.match(file.notes.join(), /GUIDELINE_ADMIN_TOKEN_FILE was not checked/);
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
  assert.deepEqual(fs.readdirSync(dir), ['guideline.db']);
  assert.deepEqual(await db.sql("SELECT to_regclass('public.revisions') AS t"), [{ t: null }]);
  fs.writeFileSync(legacy, 'broken');
  assert.match((await run()).text, /damaged or is not a guideline DB/);
  fs.rmSync(legacy);
  fs.writeFileSync(path.join(dir, 'postgres.json'), '{}');
  assert.match((await run()).text, /this database is empty/);
  assert.equal((await run({}, 'not json')).code, 2);
});
