import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, loadConfig, ConfigError } from '../src/config.ts';

const TOKEN = 'x'.repeat(32);
const URL_ = 'postgres://guideline_app@localhost/guideline';
const ok = { GUIDELINE_ADMIN_TOKEN: TOKEN, PUBLIC_URL: 'https://guideline.example.com', DATABASE_URL: URL_ };

test('loadConfig 는 기본값을 채운다', () => {
  const c = loadConfig(ok);
  assert.equal(c.adminToken, TOKEN);
  assert.equal(c.publicUrl.origin, 'https://guideline.example.com');
  assert.equal(c.dataDir, '/data');
  assert.equal(c.port, 3000);
  assert.equal(c.backupKeep, 14);
  assert.equal(c.trustProxy, false);
  assert.equal(c.publicRead, true, '기본은 공개');
  assert.equal(loadConfig({ ...ok, GUIDELINE_PUBLIC_READ: '0' }).publicRead, false);
  const d = loadConfig({ ...ok, GUIDELINE_DATA_DIR: '/tmp/g', PORT: '8080', GUIDELINE_BACKUP_KEEP: '30', GUIDELINE_TRUST_PROXY: '1' });
  assert.deepEqual([d.dataDir, d.port, d.backupKeep, d.trustProxy], ['/tmp/g', 8080, 30, true]);
});

test('loadConfig 는 잘못된 값마다 이유를 담은 ConfigError', () => {
  const cases = [
    [{ ...ok, GUIDELINE_ADMIN_TOKEN: undefined }, 'GUIDELINE_ADMIN_TOKEN is not set'],
    [{ ...ok, DATABASE_URL: '' }, 'DATABASE_URL is not set'],
    [{ ...ok, DATABASE_POOL_MAX: '0' }, 'DATABASE_POOL_MAX must be an integer of 1 or more'],
    [{ ...ok, GUIDELINE_ADMIN_TOKEN: 'short' }, 'GUIDELINE_ADMIN_TOKEN must be at least 32 characters'],
    [{ ...ok, PUBLIC_URL: '' }, 'PUBLIC_URL is not set'],
    [{ ...ok, PUBLIC_URL: 'guideline.example.com' }, 'PUBLIC_URL must be an address starting with http:// or https://'],
    [{ ...ok, PUBLIC_URL: 'ftp://x' }, 'PUBLIC_URL must be an address starting with http:// or https://'],
    [{ ...ok, PORT: 'abc' }, 'PORT must be an integer from 1 to 65535'],
    [{ ...ok, PORT: '70000' }, 'PORT must be an integer from 1 to 65535'],
    [{ ...ok, GUIDELINE_BACKUP_KEEP: '0' }, 'GUIDELINE_BACKUP_KEEP must be an integer of 1 or more'],
    [{ ...ok, GUIDELINE_PUBLIC_READ: 'yes' }, 'GUIDELINE_PUBLIC_READ must be 0 or 1'],
  ];
  for (const [env, message] of cases) {
    assert.throws(() => loadConfig(env), e => e instanceof ConfigError && e.message === message, message);
  }
});

test('틀린 값이 여럿이면 한 번에 모두 말한다. 설정 오류는 언제나 영어다', () => {
  assert.deepEqual(check({ DATABASE_URL: URL_, PUBLIC_URL: 'x', LOG_LEVEL: 'loud', GUIDELINE_BACKUP_KEEP: '1.5' }).problems.sort(), [
    'GUIDELINE_ADMIN_TOKEN is not set', 'GUIDELINE_BACKUP_KEEP must be an integer of 1 or more',
    'LOG_LEVEL must be one of fatal, error, warn, info, debug, trace', 'PUBLIC_URL must be an address starting with http:// or https://',
  ]);
});

test('0.33 까지의 이름이 하나라도 있으면 새 이름을 말하고 멈춘다. 새 이름에 다른 값을 함께 적어도, 여럿이어도 같다', () => {
  const old = { ADMIN_TOKEN: `${TOKEN}-old`, PUBLIC_READ: '0', TRUST_PROXY: '1', BACKUP_KEEP: '30', DATA_DIR: '/data' };
  for (const [k, v] of Object.entries(old)) assert.deepEqual(check({ ...ok, [k]: v }).problems, [`${k} was renamed to GUIDELINE_${k}. Rename it and start again`]);
  const all = check({ ...old, PUBLIC_URL: ok.PUBLIC_URL, DATABASE_URL: URL_ });
  assert.equal(all.config, null);
  assert.deepEqual(all.problems, Object.keys(old).map(k => `${k} was renamed to GUIDELINE_${k}. Rename it and start again`));
  assert.deepEqual(check({ ...ok, PUBLIC_READ: '' }).problems, [], '빈 값은 없는 것이다');
});

test('0.33 까지의 이름이 남아 있어도 새 이름에 같은 값이 있으면 뜬다. 값은 새 이름에서 읽는다', () => {
  const both = (name, was, now) => check({ ...ok, [name]: was, [`GUIDELINE_${name}`]: now });
  assert.equal(both('TRUST_PROXY', '1', '1').config.trustProxy, true);
  assert.equal(both('TRUST_PROXY', 'true', '1').config.trustProxy, true);
  assert.equal(both('PUBLIC_READ', '0', '0').config.publicRead, false);
  assert.equal(both('ADMIN_TOKEN', TOKEN, TOKEN).config.adminToken, TOKEN);
  // 닫아 둔 서버의 옛 값이 새 이름의 기본값에 가려지면 안 된다.
  assert.equal(both('PUBLIC_READ', '0', '1').config, null);
  assert.equal(both('PUBLIC_READ', '0', undefined).config, null);
  assert.equal(both('PUBLIC_READ', '1', undefined).config, null, '기본값과 같아도 새 이름이 없으면 멈춘다');
});

test('관리자 토큰은 파일로도 받고, 점검 결과에서 가린다. 모르는 GUIDELINE_ 이름은 알린다', t => {
  const file = path.join(os.tmpdir(), `guideline-admin-${process.pid}`);
  fs.writeFileSync(file, `${TOKEN}\n`);
  t.after(() => fs.rmSync(file, { force: true }));
  const env = { PUBLIC_URL: ok.PUBLIC_URL, DATABASE_URL: URL_, GUIDELINE_ADMIN_TOKEN_FILE: file };
  assert.equal(loadConfig(env).adminToken, TOKEN);
  assert.equal(check(env).shown.GUIDELINE_ADMIN_TOKEN, '****');
  assert.equal(check(env).shown.DATABASE_URL, '****');
  assert.deepEqual(check({ ...env, GUIDELINE_ADMIN_TOKEN: TOKEN }).problems, ['GUIDELINE_ADMIN_TOKEN and GUIDELINE_ADMIN_TOKEN_FILE cannot both be set']);
  assert.deepEqual(check({ ...env, GUIDELINE_ADMIN_TOKEN_FILE: '/nope' }).problems, ['cannot read the file in GUIDELINE_ADMIN_TOKEN_FILE']);
  assert.deepEqual(check({ ...ok, GUIDELINE_PUBLIC_RAED: '0', GUIDELINE_SERVER: 'http://x' }).warnings, ['GUIDELINE_PUBLIC_RAED is not a setting of this server']);
});

test('조직 기능이 없는 이 버전은 cloud 로 뜨지 않는다', () => {
  assert.deepEqual(check({ ...ok, DEPLOYMENT_MODE: 'cloud' }).problems, ['DEPLOYMENT_MODE must be selfhost']);
});
