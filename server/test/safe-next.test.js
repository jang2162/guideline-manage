import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeNext } from '../src/web/auth.js';
import { startApp, postForm, ADMIN } from './helpers.js';
import { read } from './page.js';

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

test('로그인한 뒤에는 이 서버의 화면으로만 보내고, 로그인 화면의 폼에도 확인한 값만 싣는다', async t => {
  const s = await startApp(t);
  for (const next of [...REFUSED, ...ACCEPTED.map(x => x[0])]) {
    const label = JSON.stringify(next).slice(0, 80);
    const want = ACCEPTED.find(x => x[0] === next)?.[1] ?? '/';
    const r = await postForm(s, '/login', { token: ADMIN, next });
    assert.equal(r.status, 303, label);
    assert.equal(r.headers.location, want, label);
    assert.equal(new URL(r.headers.location, HERE).origin, HERE, label);
    // 아주 긴 주소는 node 가 요청부터 거절한다.
    if (next.length > 10_000) continue;
    const page = await s.req(`/login?next=${encodeURIComponent(next)}`);
    assert.equal(read(page.text).find(n => n.tag === 'input' && n.attrs.name === 'next').value, want, label);
  }
  const wrong = await postForm(s, '/login', { token: 'nope', next: '/.//other.test' });
  assert.equal(read(wrong.text).find(n => n.tag === 'input' && n.attrs.name === 'next').value, '/');
});
