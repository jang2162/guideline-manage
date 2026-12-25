import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isComposingKey } from '../static/keys.js';

// Safari 는 한글 조합이 끝났다고 먼저 알린 뒤 조합을 끝낸 키를 보낸다. isComposing 은 거짓이고 keyCode 229 만 남는다.
const KEYS = [
  ['Safari', { isComposing: false, keyCode: 229 }, true],
  ['그 밖의 브라우저', { isComposing: true, keyCode: 229 }, true],
  ['보통의 키', { isComposing: false, keyCode: 13 }, false],
];

test('한글을 조합하는 중의 키인지 가른다', () => {
  for (const [name, event, want] of KEYS) assert.equal(isComposingKey(event), want, name);
});
