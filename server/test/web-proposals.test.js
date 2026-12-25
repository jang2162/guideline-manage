import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, META, login, postForm, getAs } from './helpers.js';
import { sha256 } from '../src/pg/values.ts';
import { read } from './page.js';

const h = s => sha256(Buffer.from(s));

async function setup(t) {
  const s = await startApp(t);
  await s.store.commit({ ...META, changes: { 'rules/base/00-a.md': 'a\nb\nc\n' } });
  const cookie = await login(s);
  const id = await s.proposals.create({
    title: '<script>x</script>', author: 'p1', tokenId: null, project: 'my-app',
    changes: [
      { path: 'rules/base/00-a.md', content: Buffer.from('a\nB\nc\n'), base: h('a\nb\nc\n') },
      { path: 'rules/base/01-n.md', content: Buffer.from('n\n'), base: null },
    ],
  });
  return { s, cookie, id };
}

test('목록과 상단 「제안」 에 대기 개수가 보이고 제목은 이스케이프된다', async t => {
  const { s, cookie, id } = await setup(t);
  const r = await getAs(s, cookie, '/proposals');
  assert.equal(r.status, 200);
  assert.ok(!r.text.includes('<script>x</script>'));
  const page = read(r.text);
  assert.equal(page.get('banner').get('link', '제안 1').href, '/proposals');
  assert.equal(page.link(`/proposals/${id}`).name, '<script>x</script>');
  assert.equal(read((await getAs(s, cookie, '/proposals?status=accepted')).text).link(`/proposals/${id}`), null);
});

test('상세는 파일마다 기준 대비 차이를 보이고, 로그인 없으면 로그인으로 보낸다', async t => {
  const { s, cookie, id } = await setup(t);
  assert.equal((await s.req(`/proposals/${id}`)).status, 303);
  const r = await getAs(s, cookie, `/proposals/${id}`);
  const page = read(r.text);
  assert.ok(page.hasDiffLine('-b') && page.hasDiffLine('+B'));
  assert.ok(page.link(`/proposals/${id}?file=rules%2Fbase%2F01-n.md`));
  assert.equal(page.get('button', '수락').disabled, false);
});

test('수락하면 리비전이 생기고, 원본이 같은 곳을 바꿨으면 수락 버튼이 막히고 충돌이 보인다', async t => {
  const { s, cookie, id } = await setup(t);
  const id2 = await s.proposals.create({ title: 'b', author: 'p1', tokenId: null, changes: [{ path: 'rules/base/00-a.md', content: Buffer.from('a\nT\nc\n'), base: h('a\nb\nc\n') }] });
  const ok = await postForm(s, `/proposals/${id}/accept`, {}, { cookie });
  assert.equal(ok.status, 303);
  assert.equal((await s.proposals.get(id)).status, 'accepted');
  assert.equal((await s.store.fileAt('rules/base/00-a.md', await s.store.headRevision())).toString(), 'a\nB\nc\n');
  const r = await getAs(s, cookie, `/proposals/${id2}`);
  assert.equal(read(r.text).get('button', '수락').disabled, true);
  assert.match(read(r.text).text, /원본과 제안이 같은 곳을 수정했습니다\./);
  assert.equal((await postForm(s, `/proposals/${id2}/accept`, {}, { cookie })).status, 409);
});

test('고치기는 충돌 표지가 든 내용을 편집기에 넣고, 저장하면 기준이 지금 원본으로 바뀐다', async t => {
  const { s, cookie } = await setup(t);
  const id2 = await s.proposals.create({ title: 'b', author: 'p1', tokenId: null, changes: [{ path: 'rules/base/00-a.md', content: Buffer.from('a\nT\nc\n'), base: h('a\nb\nc\n') }] });
  await s.store.commit({ ...META, changes: { 'rules/base/00-a.md': 'a\nO\nc\n' } });
  const page = await getAs(s, cookie, `/proposals/${id2}/edit?path=${encodeURIComponent('rules/base/00-a.md')}`);
  assert.match(read(page.text).field('content').value, /<<<<<<< 원본/);
  const saved = await postForm(s, `/proposals/${id2}/edit`, { path: 'rules/base/00-a.md', content: 'a\r\nOT\r\nc\r\n' }, { cookie });
  assert.equal(saved.status, 303);
  const c = (await s.proposals.get(id2)).changes[0];
  assert.equal(c.content.toString(), 'a\nOT\nc\n');
  assert.equal(c.base, h('a\nO\nc\n'));
  assert.equal((await postForm(s, `/proposals/${id2}/accept`, {}, { cookie })).status, 303);
});

test('거절·파일 빼기, 그리고 다른 출처의 요청은 403', async t => {
  const { s, cookie, id } = await setup(t);
  assert.equal((await postForm(s, `/proposals/${id}/reject`, { note: 'x' }, { cookie, origin: 'http://evil.test' })).status, 403);
  assert.equal((await postForm(s, `/proposals/${id}/drop`, { path: 'rules/base/01-n.md' }, { cookie })).status, 303);
  assert.equal((await s.proposals.get(id)).changes.length, 1);
  assert.equal((await postForm(s, `/proposals/${id}/reject`, { note: '안 맞음' }, { cookie })).status, 303);
  assert.equal((await s.proposals.get(id)).status, 'rejected');
  assert.match(read((await getAs(s, cookie, `/proposals/${id}`)).text).text, /안 맞음/);
});

test('제안 내용이 그 파일의 옛 버전과 같으면 되돌림 경고를 보인다', async t => {
  const { s, cookie } = await setup(t);
  const old = await s.store.headRevision();
  await s.store.commit({ ...META, changes: { 'rules/base/00-a.md': 'a\nX\nc\n' } });
  const id = await s.proposals.create({ title: '되돌림', author: 'p1', tokenId: null, changes: [{ path: 'rules/base/00-a.md', content: Buffer.from('a\nb\nc\n'), base: h('a\nX\nc\n') }] });
  assert.match(read((await getAs(s, cookie, `/proposals/${id}`)).text).text, new RegExp(`r${old}의 이전 내용과 같습니다`));
  assert.doesNotMatch(read((await getAs(s, cookie, `/proposals/${id - 1}`)).text).text, /이전 내용과 같습니다/);
});

test('제안 목록은 30개씩, 상태 탭 링크는 1쪽으로', async t => {
  const s = await startApp(t);
  await s.store.commit({ ...META, changes: { 'rules/base/00-a.md': 'a\n' } });
  const cookie = await login(s);
  for (let i = 0; i < 35; i++) {
    await s.proposals.create({ title: `p${i}`, author: 'p1', tokenId: null, project: null, changes: [{ path: `rules/base/${String(i + 10)}-n.md`, content: Buffer.from('n\n'), base: null }] });
  }
  const rows = page => page.hrefs.filter(h => /^\/proposals\/\d+$/.test(h)).length;
  const first = read((await getAs(s, cookie, '/proposals?status=all')).text);
  assert.equal(rows(first), 30);
  assert.ok(first.link('/proposals?status=all&page=2'));
  assert.equal(rows(read((await getAs(s, cookie, '/proposals?status=all&page=2')).text)), 5);
  assert.ok(first.link('/proposals?status=pending'));
});

test('제안 상세는 파일 트리와 고른 파일 하나, 편집·빼기는 그 파일 아래, 수락·거절은 위에 하나', async t => {
  const { s, cookie, id } = await setup(t);
  const page = read((await getAs(s, cookie, `/proposals/${id}`)).text);
  assert.ok(page.link(`/proposals/${id}?file=rules%2Fbase%2F01-n.md`));
  assert.ok(page.hasDiffLine('+B'), '첫 파일 00-a.md 의 차이');
  assert.ok(!page.hasDiffLine('+n'), '둘째 파일 내용은 없다');
  assert.deepEqual(page.get('main').forms().map(f => f.attrs.action), ['accept', 'reject', 'drop'].map(a => `/proposals/${id}/${a}`), '수락은 파일 diff 보다 위');
  const second = read((await getAs(s, cookie, `/proposals/${id}?file=rules%2Fbase%2F01-n.md`)).text);
  assert.ok(second.hasDiffLine('+n') && !second.hasDiffLine('+B'));
  assert.equal(second.forms(`/proposals/${id}/drop`)[0].field('path').value, 'rules/base/01-n.md', '빼기 폼은 고른 파일');
});

test('제안 상세: 충돌 파일은 트리에 표시되고 처음 열면 그 파일, 머리말에 파일 수와 +N −M', async t => {
  const { s, cookie } = await setup(t);
  const id2 = await s.proposals.create({
    title: 'b', author: 'p1', tokenId: null,
    changes: [
      { path: 'rules/base/00-a.md', content: Buffer.from('a\nT\nc\n'), base: h('a\nb\nc\n') },
      { path: 'rules/base/02-z.md', content: Buffer.from('z\n'), base: null },
    ],
  });
  await s.store.commit({ ...META, changes: { 'rules/base/00-a.md': 'a\nO\nc\n' } });
  const page = read((await getAs(s, cookie, `/proposals/${id2}`)).text);
  const file = (from, name) => from.link(`/proposals/${id2}?file=rules%2Fbase%2F${name}`);
  assert.equal(file(page, '00-a.md').current, true);
  assert.equal(file(page, '02-z.md').current, false);
  assert.match(file(page, '00-a.md').text, /충돌/);
  assert.doesNotMatch(file(page, '02-z.md').text, /충돌/);
  assert.match(page.text, /파일 2개 · \+2 −1/);
  assert.equal(file(read((await getAs(s, cookie, `/proposals/${id2}?file=rules%2Fbase%2F02-z.md`)).text), '02-z.md').current, true);
});

test('편집 저장·빼기 뒤에는 고르던 파일(빼면 남은 첫 파일)로 돌아온다', async t => {
  const { s, cookie, id } = await setup(t);
  const saved = await postForm(s, `/proposals/${id}/edit`, { path: 'rules/base/01-n.md', content: 'n2\n' }, { cookie });
  assert.equal(saved.headers.location, `/proposals/${id}?file=rules%2Fbase%2F01-n.md`);
  const dropped = await postForm(s, `/proposals/${id}/drop`, { path: 'rules/base/01-n.md' }, { cookie });
  assert.equal(dropped.headers.location, `/proposals/${id}`);
});

test('제안 변경 트리는 제안이 더하는 스택·하위 스택을 그 스택으로 묶는다', async t => {
  const { s, cookie } = await setup(t);
  const id = await s.proposals.create({
    title: '새 스택', author: 'p1', tokenId: null, project: null,
    changes: [
      { path: 'rules/base/newkid/00-x.md', content: Buffer.from('---\nload: always\n---\n# x\n'), base: null },
      { path: 'rules/new/00-a.md', content: Buffer.from('---\nload: always\n---\n# a\n'), base: null },
      { path: 'rules/new/assets/x.png', content: Buffer.from('p'), base: null },
    ],
  });
  const titles = read((await getAs(s, cookie, `/proposals/${id}`)).text).findAll(n => n.attrs.title).map(n => n.attrs.title);
  assert.ok(titles.includes('base/newkid') && titles.includes('new'), titles.join());
  assert.ok(!titles.includes('new/assets'));
});
