import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpDir } from '../../cli/test/helpers.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOKEN = 'x'.repeat(40);
const OK = { GUIDELINE_ADMIN_TOKEN: TOKEN, PUBLIC_URL: 'https://g.example.com', DATA_HOST_DIR: '/data/g' };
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
  return { code: r.status, err: r.stderr, server: r.status === 0 ? JSON.parse(r.stdout).services.server : null };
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

test('compose: 0.33 의 설정에서 관리자 토큰의 이름만 바꾸면 뜬다. 문서의 override 예시도 그대로 쓴다', { skip: !hasCompose }, t => {
  const { code, err, server } = config(t, { ...OK, GUIDELINE_LANG: 'ko', PROXY_NETWORK: 'edge' }, `services:
  server:
    ports: !reset []
    networks: !override
      - proxy
networks:
  proxy:
    external: true
    name: \${PROXY_NETWORK:?PROXY_NETWORK is required}
`);
  assert.equal(code, 0, err);
  assert.deepEqual(server.environment, {
    GUIDELINE_ADMIN_TOKEN: TOKEN, PUBLIC_URL: OK.PUBLIC_URL, GUIDELINE_BACKUP_KEEP: '14', GUIDELINE_TRUST_PROXY: '0', GUIDELINE_PUBLIC_READ: '1', GUIDELINE_LANG: 'ko', GUIDELINE_SEED: 'on',
  });
  assert.deepEqual(Object.keys(server.networks), ['proxy']);
});
