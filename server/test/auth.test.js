import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TokenError } from '../src/pg/repo/tokens.ts';
import { testOrg } from './helpers.js';
import { sessionKey, makeSession, checkSession, safeEqual, SESSION_TTL_MS } from '../src/session.js';
import { createLoginLimiter } from '../src/rate-limit.js';

async function tokensAt(t, start = '2026-10-07T00:00:00.000Z') {
  const time = { t: Date.parse(start) };
  const { sql, tokens } = await testOrg(t, { now: () => new Date(time.t) });
  return { sql, time, tokens };
}

test('발급한 토큰은 원문 없이 해시로 저장되고 verify 로 확인된다', async t => {
  const { sql, tokens } = await tokensAt(t);
  const { id, token } = await tokens.issue({ name: 'jang-macbook', scope: 'read' });
  assert.match(token, /^glt_[A-Za-z0-9_-]{43}$/);
  const stored = (await sql('SELECT hash FROM tokens WHERE id = $1', [id]))[0].hash;
  assert.notEqual(stored, token);
  assert.ok(!stored.includes(token));
  assert.deepEqual(await tokens.verify(token), { id, name: 'jang-macbook', scope: 'read' });
  assert.equal(await tokens.verify('glt_wrong'), null);
  assert.equal(await tokens.verify('nope'), null);
  assert.deepEqual((await tokens.list()).map(t => [t.name, t.scope, t.revokedAt]), [['jang-macbook', 'read', null]]);
  assert.equal('token' in (await tokens.list())[0], false);
});

test('폐기한 토큰은 verify 가 null 이고, 이름은 다시 쓸 수 없다', async t => {
  const { tokens } = await tokensAt(t);
  const { id, token } = await tokens.issue({ name: 'ci', scope: 'propose' });
  assert.equal(await tokens.revoke(id), true);
  assert.equal(await tokens.revoke(id), false);
  assert.equal(await tokens.verify(token), null);
  await assert.rejects(() => tokens.issue({ name: 'ci', scope: 'read' }), e => e instanceof TokenError && e.message === '이미 사용 중인 이름입니다: ci');
});

test('이름과 범위가 틀리면 TokenError', async t => {
  const { tokens } = await tokensAt(t);
  await assert.rejects(() => tokens.issue({ name: '한글', scope: 'read' }), e => e.message === '이름은 영문, 숫자, . _ -만 쓸 수 있으며 1~64자입니다.');
  await assert.rejects(() => tokens.issue({ name: '', scope: 'read' }), TokenError);
  await assert.rejects(() => tokens.issue({ name: 'a', scope: 'owner' }), e => e.message === '범위를 read, propose, admin 중에서 선택하세요.');
});

test('last_used_at 은 1분에 한 번까지만 바뀐다', async t => {
  const { tokens, time } = await tokensAt(t);
  const { token } = await tokens.issue({ name: 'a', scope: 'read' });
  await tokens.verify(token);
  const first = (await tokens.list())[0].lastUsedAt;
  assert.equal(first, '2026-10-07T00:00:00.000Z');
  time.t += 30_000;
  await tokens.verify(token);
  assert.equal((await tokens.list())[0].lastUsedAt, first);
  time.t += 30_000;
  await tokens.verify(token);
  assert.equal((await tokens.list())[0].lastUsedAt, '2026-10-07T00:01:00.000Z');
});

test('세션은 같은 키로만, 만료 전에만 통과하고, GUIDELINE_ADMIN_TOKEN 을 바꾸면 끊긴다', () => {
  const key = sessionKey('a'.repeat(32));
  const now = new Date('2026-10-07T00:00:00Z');
  const s = makeSession(key, now);
  assert.equal(checkSession(key, s, now), true);
  assert.equal(checkSession(key, s, new Date(now.getTime() + SESSION_TTL_MS - 1)), true);
  assert.equal(checkSession(key, s, new Date(now.getTime() + SESSION_TTL_MS)), false);
  assert.equal(checkSession(sessionKey('b'.repeat(32)), s, now), false);
  const [payload, sig] = s.split('.');
  const forged = Buffer.from(JSON.stringify({ exp: Date.now() + 1e12 })).toString('base64url');
  assert.equal(checkSession(key, `${forged}.${sig}`, now), false);
  assert.equal(checkSession(key, payload, now), false);
  assert.equal(checkSession(key, undefined, now), false);
});

test('safeEqual 은 길이가 달라도 던지지 않는다', () => {
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abcd'), false);
});

test('로그인 제한은 10분 안에 5번 틀리면 막고, 창이 지나면 풀고, 성공하면 지운다', () => {
  let t = 0;
  const limiter = createLoginLimiter({ now: () => t });
  for (let i = 0; i < 4; i++) limiter.fail('1.1.1.1');
  assert.equal(limiter.blockedFor('1.1.1.1'), 0);
  limiter.fail('1.1.1.1');
  assert.equal(limiter.blockedFor('1.1.1.1'), 10 * 60 * 1000);
  assert.equal(limiter.blockedFor('2.2.2.2'), 0);
  t = 10 * 60 * 1000;
  assert.equal(limiter.blockedFor('1.1.1.1'), 0);
  for (let i = 0; i < 4; i++) limiter.fail('3.3.3.3');
  limiter.reset('3.3.3.3');
  limiter.fail('3.3.3.3');
  assert.equal(limiter.blockedFor('3.3.3.3'), 0);
});
