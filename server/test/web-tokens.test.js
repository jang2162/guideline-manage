import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, login, getAs, postForm } from './helpers.js';
import { read } from './page.js';

test('발급 폼에 admin 범위와 경고가 있다', async t => {
  const s = await startApp(t);
  const cookie = await login(s);
  const page = await getAs(s, cookie, '/tokens');
  const scope = read(page.text).field('scope');
  assert.deepEqual(scope.all('option').map(o => o.value), ['propose', 'read', 'admin']);
  // 경고는 admin 을 고르면 보인다. 문구는 처음부터 페이지에 있다.
  assert.ok(page.text.includes('admin 토큰은 제안 검토 없이 원본을 바로 바꿀 수 있음'));
});

test('폐기한 토큰에만 삭제 버튼이 있고, 삭제하면 목록에서 사라진다', async t => {
  const s = await startApp(t);
  const cookie = await login(s);
  const { id } = s.tokens.issue({ name: 'old-laptop', scope: 'read' });
  assert.equal(read((await getAs(s, cookie, '/tokens')).text).forms(`/tokens/${id}/delete`).length, 0);
  s.tokens.revoke(id);
  const listed = await getAs(s, cookie, '/tokens');
  assert.equal(read(listed.text).forms(`/tokens/${id}/delete`).length, 1);
  assert.ok(listed.text.includes('old-laptop 토큰을 삭제할까요?'));
  const r = await postForm(s, `/tokens/${id}/delete`, {}, { cookie });
  assert.equal(r.status, 303);
  assert.equal(r.headers.location, '/tokens');
  assert.ok(!(await getAs(s, cookie, '/tokens')).text.includes('old-laptop'));
});

test('다른 출처의 삭제 요청은 403, 세션 없으면 로그인으로', async t => {
  const s = await startApp(t);
  const cookie = await login(s);
  const { id } = s.tokens.issue({ name: 'x', scope: 'read' });
  s.tokens.revoke(id);
  assert.equal((await postForm(s, `/tokens/${id}/delete`, {}, { cookie, origin: 'http://evil.test' })).status, 403);
  const anon = await postForm(s, `/tokens/${id}/delete`, {});
  assert.equal(anon.status, 303);
  assert.match(anon.headers.location, /^\/login\?next=/);
  assert.ok(read((await getAs(s, cookie, '/tokens')).text).all('cell', 'x').length + read((await getAs(s, cookie, '/tokens')).text).all('rowheader', 'x').length);
});
