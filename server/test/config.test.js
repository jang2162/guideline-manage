import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, loadConfig, ConfigError } from '../src/config.ts';

const TOKEN = 'x'.repeat(32);
const SECRET = 's'.repeat(32);
const KEYS = `k1:${Buffer.alloc(32).toString('base64')}`;
const URL_ = 'postgres://guideline_app@localhost/guideline';
const ok = { AUTH_SECRET: SECRET, SECRET_ENCRYPTION_KEYS: KEYS, PUBLIC_URL: 'https://guideline.example.com', DATABASE_URL: URL_ };

test('loadConfig 는 기본값을 채운다', () => {
  const c = loadConfig(ok);
  assert.equal(c.previousAdminToken, undefined, '새 서버에는 없어도 된다');
  assert.deepEqual([c.auth.AUTH_SECRET, c.encryptionKeys, c.auth.TRUST_PROXY], [SECRET, KEYS, undefined]);
  assert.equal(c.publicUrl.origin, 'https://guideline.example.com');
  assert.equal(c.dataDir, '/data');
  assert.equal(c.port, 3000);
  assert.equal(c.backupKeep, 14);
  assert.equal(c.publicRead, null, '정하지 않은 것과 정한 것을 가른다');
  for (const [v, want] of [['0', false], ['false', false], ['1', true], ['true', true], ['', null]]) assert.equal(loadConfig({ ...ok, GUIDELINE_PUBLIC_READ: v }).publicRead, want, v);
  const d = loadConfig({ ...ok, GUIDELINE_DATA_DIR: '/tmp/g', PORT: '8080', GUIDELINE_BACKUP_KEEP: '30', TRUST_PROXY: 'uniquelocal, 10.0.0.1' });
  assert.deepEqual([d.dataDir, d.port, d.backupKeep, d.auth.TRUST_PROXY], ['/tmp/g', 8080, 30, 'uniquelocal,10.0.0.1']);
});

test('loadConfig 는 잘못된 값마다 이유를 담은 ConfigError', () => {
  const cases = [
    [{ ...ok, AUTH_SECRET: undefined }, 'AUTH_SECRET is not set'],
    [{ ...ok, AUTH_SECRET: 'short' }, 'AUTH_SECRET must be at least 32 characters. Create one with: openssl rand -base64 32'],
    [{ ...ok, SECRET_ENCRYPTION_KEYS: '' }, 'SECRET_ENCRYPTION_KEYS is not set'],
    [{ ...ok, SECRET_ENCRYPTION_KEYS: SECRET }, 'SECRET_ENCRYPTION_KEYS must look like k1:<base64 of 32 bytes>. Create one with: echo "k1:$(openssl rand -base64 32)"'],
    // 0.33 까지의 TRUST_PROXY 는 0 이나 1 이었다.
    [{ ...ok, TRUST_PROXY: '1' }, 'TRUST_PROXY must be proxy addresses or ranges separated by commas, such as 172.18.0.0/16, or a name such as uniquelocal'],
    [{ ...ok, DATABASE_URL: '' }, 'DATABASE_URL is not set'],
    [{ ...ok, DATABASE_POOL_MAX: '0' }, 'DATABASE_POOL_MAX must be an integer of 1 or more'],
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
    'AUTH_SECRET is not set', 'GUIDELINE_BACKUP_KEEP must be an integer of 1 or more',
    'LOG_LEVEL must be one of fatal, error, warn, info, debug, trace', 'PUBLIC_URL must be an address starting with http:// or https://',
    'SECRET_ENCRYPTION_KEYS is not set',
  ]);
});

test('0.33 까지의 이름이 하나라도 있으면 새 이름을 말하고 멈춘다. 새 이름에 다른 값을 함께 적어도, 여럿이어도 같다', () => {
  const old = { ADMIN_TOKEN: `${TOKEN}-old`, PUBLIC_READ: '0', BACKUP_KEEP: '30', DATA_DIR: '/data' };
  for (const [k, v] of Object.entries(old)) assert.deepEqual(check({ ...ok, [k]: v }).problems, [`${k} was renamed to GUIDELINE_${k}. Rename it and start again`]);
  const all = check({ ...ok, ...old });
  assert.equal(all.config, null);
  assert.deepEqual(all.problems, Object.keys(old).map(k => `${k} was renamed to GUIDELINE_${k}. Rename it and start again`));
  assert.deepEqual(check({ ...ok, PUBLIC_READ: '' }).problems, [], '빈 값은 없는 것이다');
});

test('0.33 까지의 이름이 남아 있어도 새 이름에 같은 값이 있으면 뜬다. 값은 새 이름에서 읽는다', () => {
  const both = (name, was, now) => check({ ...ok, [name]: was, [`GUIDELINE_${name}`]: now });
  assert.equal(both('PUBLIC_READ', 'true', '1').config.publicRead, true);
  assert.equal(both('PUBLIC_READ', '0', '0').config.publicRead, false);
  assert.equal(both('ADMIN_TOKEN', TOKEN, TOKEN).config.previousAdminToken, TOKEN);
  // 닫아 둔 서버의 옛 값이 새 이름의 기본값에 가려지면 안 된다.
  assert.equal(both('PUBLIC_READ', '0', '1').config, null);
  assert.equal(both('PUBLIC_READ', '0', undefined).config, null);
  assert.equal(both('PUBLIC_READ', '1', undefined).config, null, '기본값과 같아도 새 이름이 없으면 멈춘다');
});

test('비밀값은 파일로도 받고, 점검 결과에서 가린다. 모르는 이름과 없어진 이름은 알린다', t => {
  const file = path.join(os.tmpdir(), `guideline-admin-${process.pid}`);
  fs.writeFileSync(file, `${TOKEN}\n`);
  t.after(() => fs.rmSync(file, { force: true }));
  const env = { ...ok, GUIDELINE_ADMIN_TOKEN_FILE: file };
  assert.equal(loadConfig(env).previousAdminToken, TOKEN);
  assert.equal(loadConfig({ ...ok, AUTH_SECRET: undefined, AUTH_SECRET_FILE: file }).auth.AUTH_SECRET, TOKEN);
  for (const secret of ['GUIDELINE_ADMIN_TOKEN', 'AUTH_SECRET', 'SECRET_ENCRYPTION_KEYS']) assert.equal(check(env).shown[secret], '****', secret);
  assert.equal(check(env).shown.DATABASE_URL, '****');
  assert.deepEqual(check({ ...env, GUIDELINE_ADMIN_TOKEN: TOKEN }).problems, ['GUIDELINE_ADMIN_TOKEN and GUIDELINE_ADMIN_TOKEN_FILE cannot both be set']);
  assert.deepEqual(check({ ...env, GUIDELINE_ADMIN_TOKEN_FILE: '/nope' }).problems, ['cannot read the file in GUIDELINE_ADMIN_TOKEN_FILE']);
  assert.deepEqual(check({ ...ok, GUIDELINE_PUBLIC_RAED: '0', GUIDELINE_SERVER: 'http://x' }).warnings, ['GUIDELINE_PUBLIC_RAED is not a setting of this server']);
  const retired = check({ ...ok, GUIDELINE_TRUST_PROXY: '1' });
  assert.ok(retired.config, '남아 있어도 뜬다');
  assert.match(retired.warnings.join(), /^GUIDELINE_TRUST_PROXY is no longer used\. Set TRUST_PROXY .* Keep this one while you may go back to 0\.35$/);
});

test('조직 기능이 없는 이 버전은 cloud 로 뜨지 않는다', () => {
  assert.deepEqual(check({ ...ok, DEPLOYMENT_MODE: 'cloud' }).problems, ['DEPLOYMENT_MODE must be selfhost']);
});
