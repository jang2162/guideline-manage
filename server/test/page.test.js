import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read } from './page.js';

test('역할과 이름으로 찾고, 숨긴 것과 스크립트는 빼고 읽는다', () => {
  const p = read(`<!doctype html><html><head><title>제목</title></head><body>
<nav aria-label="종류"><a href="/" aria-current="page">스택 <small>3</small></a><a href="/x"><img alt="로고"></a></nav>
<main><h1>가 &lt;b&gt;</h1><p hidden>숨김</p><script>글</script><label>이름 <input name="n" value="&quot;v&quot;"></label>
<label for="m">메시지</label><input id="m" name="m"><textarea name="c" aria-label="내용">\n\n# x\n</textarea><button disabled>저장</button></main></body></html>`);
  assert.equal(p.get('heading').name, '가 <b>');
  assert.equal(p.get('navigation', '종류').get('link', '스택 3').current, true);
  assert.equal(p.get('link', '로고').href, '/x');
  assert.equal(p.get('textbox', '이름').value, '"v"');
  assert.equal(p.get('textbox', '메시지'), p.field('m'));
  assert.equal(p.get('textbox', '내용').value, '\n# x\n');
  assert.equal(p.get('button', '저장').disabled, true);
  assert.ok(!p.text.includes('숨김') && !p.text.includes('글'));
  assert.throws(() => p.get('button', '없음'), /있는 것: "저장"/);
});

test('차이 줄은 기호와 글이 떨어져 있어도 찾는다', () => {
  assert.ok(read('<pre><span>-a.b</span><span>+c</span></pre>').hasDiffLine('-a.b'));
  assert.ok(read('<div><span>+</span><span>c d</span></div>').hasDiffLine('+c  d'));
  assert.ok(!read('<pre><span>+cd</span></pre>').hasDiffLine('+c'));
});
