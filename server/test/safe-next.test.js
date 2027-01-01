import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeNext } from '../src/web/auth.js';
import { startApp, login, getAs, pageData, testConfig } from './helpers.js';
import { testDb } from './pg.js';

const HERE = 'http://guideline.test';

/** 받지 않고 홈으로 보내는 값. */
const REFUSED = [
  // 다른 주소
  'https://other.test/x', 'http://guideline.test:8080/x', 'https://guideline.test/x', 'http://guideline.test.other.test/', 'http://guideline.test@other.test/', '//other.test', '///other.test', '//user:pw@other.test/x',
  // 역슬래시
  '/\\other.test', '\\\\other.test', '\\/other.test', '/\\/other.test',
  // 제어 문자. URL 해석은 탭과 줄바꿈을 지우고 앞뒤의 제어 문자와 빈칸을 뗀다
  '/\t/other.test', '/\n/other.test', '/\r\n/other.test', '\t//other.test', '\u0000//other.test', ' //other.test', '/\t\\other.test', 'ht\ntp://other.test/',
  // 경로를 정리하면 // 로 시작하게 되는 값
  '/.//other.test', '/x/..//other.test', '/%2e//other.test', '/./\\other.test', `${HERE}//other.test`,
  // 다른 scheme
  'javascript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,x', 'mailto:a@other.test', 'file:///etc/hosts', `blob:${HERE}/x`,
  // 해석할 수 없는 값, 아주 긴 값
  'http://', 'http://[', `/${'a'.repeat(100_000)}`, `/?q=${'가'.repeat(1000)}`,
];

/** 이 서버의 화면. [받은 값, 보낼 곳] */
const ACCEPTED = [
  ['/', '/'], ['/new?dir=rules', '/new?dir=rules'], ['/s/base/02-git.md?raw=1#top', '/s/base/02-git.md?raw=1#top'], ['/r/3?file=rules%2Fbase%2F00-a.md', '/r/3?file=rules%2Fbase%2F00-a.md'],
  ['/history?next=//other.test', '/history?next=//other.test'], ['/s/웹', '/s/%EC%9B%B9'], ['/a/../tokens', '/tokens'], ['/tok\r\nens', '/tokens'],
  [`${HERE}/tokens?a=1`, '/tokens?a=1'], ['http://user:pw@guideline.test/tokens', '/tokens'], ['', '/'],
];

test('safeNext 는 이 서버의 주소만 경로로 돌려주고 나머지는 홈으로 보낸다', () => {
  const origin = new URL(HERE);
  for (const next of REFUSED) assert.equal(safeNext(next, origin), '/', JSON.stringify(next).slice(0, 80));
  for (const [next, to] of ACCEPTED) assert.equal(safeNext(next, origin), to, JSON.stringify(next));
  for (const next of [null, undefined, 1, true, {}, ['/tokens'], { toString: () => '/tokens' }]) assert.equal(safeNext(next, origin), '/', String(typeof next));
});

test('로그인 화면과 첫 설정 화면은 확인한 주소만 받고, 이미 로그인했으면 거기로 바로 보낸다', async t => {
  const s = await startApp(t);
  const cookie = await login(s);
  const upgraded = await startApp(t, { db: await testDb(t, { account: false }), config: testConfig({ publicRead: null }) });
  await upgraded.sql('UPDATE core.instance SET adopted_at = now()');
  for (const next of [...REFUSED, ...ACCEPTED.map(x => x[0])]) {
    // 아주 긴 주소는 node 가 요청부터 거절한다.
    if (next.length > 10_000) continue;
    const label = JSON.stringify(next).slice(0, 80);
    const want = ACCEPTED.find(x => x[0] === next)?.[1] ?? '/';
    const at = `/login?next=${encodeURIComponent(next)}`;
    assert.equal(pageData((await s.req(at)).text).props.next, want, label);
    const r = await getAs(s, cookie, at);
    assert.deepEqual([r.status, r.headers.location], [303, want], label);
    assert.equal(new URL(r.headers.location, HERE).origin, HERE, label);
    // 계정이 없는 서버는 만들러 보낸다. 돌아올 곳은 그대로 이어진다.
    const setup = (await upgraded.req(at)).headers.location;
    assert.equal(setup, `/setup?next=${encodeURIComponent(want)}`, label);
    assert.equal(pageData((await upgraded.req(setup)).text).props.next, want, label);
  }
});
