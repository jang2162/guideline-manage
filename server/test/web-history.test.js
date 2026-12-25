import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, postForm, login, getAs, ADMIN, META } from './helpers.js';
import { read } from './page.js';

/** r1: a=<b>a1</b>, b=b1 / r2: a=a2, png / r3: b 삭제 */
async function seeded(t) {
  const s = await startApp(t);
  await s.store.commit({ ...META, source: 'import', message: '가져옴', changes: { 'rules/x/00-a.md': '<b>a1</b>\n', 'rules/x/01-b.md': 'b1\n' } });
  await s.store.commit({ ...META, message: '둘째', changes: { 'rules/x/00-a.md': 'a2\n', 'skills/s/logo.png': Buffer.from([1, 2, 3]) } });
  await s.store.commit({ ...META, message: '셋째', changes: { 'rules/x/01-b.md': null } });
  return { s, cookie: await login(s) };
}

const rowsOf = page => page.all('row').filter(r => r.all('link', /^r\d+$/).length).length;
const at = async (s, cookie, p) => read((await getAs(s, cookie, p)).text);

test('이력은 최신순으로 30개씩, 아래에 이전·다음', async t => {
  const s = await startApp(t);
  for (let i = 0; i < 65; i++) await s.store.commit({ ...META, message: `m${i}`, changes: { 'rules/x/00-a.md': `v${i}` } });
  const cookie = await login(s);
  const first = await at(s, cookie, '/history');
  assert.equal(rowsOf(first), 30);
  assert.ok(first.link('/r/65') && !first.link('/r/35'));
  assert.ok(first.link('/history?page=2'));
  assert.equal(first.link('/history?page=0'), null);
  const third = await at(s, cookie, '/history?page=3');
  assert.equal(rowsOf(third), 5);
  assert.ok(third.link('/history?page=2'));
  assert.equal(third.link('/history?page=4'), null);
  for (const q of ['?page=0', '?page=-1', '?page=x', '?before=2', '?page=1e20', '?page=1e308']) {
    const r = await getAs(s, cookie, `/history${q}`);
    assert.equal(r.status, 200, q);
    assert.ok(read(r.text).link('/r/65'), q);
  }
  const far = await getAs(s, cookie, '/history?page=99');
  assert.equal(far.status, 200);
  assert.equal(rowsOf(read(far.text)), 0);
  assert.ok(read(far.text).link('/history?page=98'));
});

test('파일 하나의 이력도 30개씩 나누고, 복원 폼은 그 쪽에서 현재와 내용이 다른 행만', async t => {
  const s = await startApp(t);
  for (let i = 0; i < 35; i++) await s.store.commit({ ...META, message: `m${i}`, changes: { 'rules/x/00-a.md': `v${i}` } });
  const cookie = await login(s);
  const first = await at(s, cookie, '/history/rules/x/00-a.md');
  assert.equal(rowsOf(first), 30);
  assert.ok(first.link('/history/rules/x/00-a.md?page=2'));
  const forms = first.forms('/revert');
  assert.equal(forms.length, 29);
  assert.deepEqual(['kind', 'path', 'rev'].map(n => forms[0].field(n).value), ['file', 'rules/x/00-a.md', '34']);
  assert.equal(rowsOf(await at(s, cookie, '/history/rules/x/00-a.md?page=2')), 5);
});

test('파일 이력은 그 파일의 리비전과 삭제를 보인다', async t => {
  const { s, cookie } = await seeded(t);
  const page = await at(s, cookie, '/history/rules/x/01-b.md');
  assert.ok(page.link('/r/3') && page.link('/r/1'));
  assert.equal(page.link('/r/2'), null);
  assert.match(page.all('row').find(r => r.link('/r/3')).text, /삭제/);
});

test('리비전 화면은 고른 파일의 이스케이프한 줄 차이를, 바이너리는 크기를 보인다', async t => {
  const { s, cookie } = await seeded(t);
  const r = await getAs(s, cookie, '/r/2');
  assert.equal(r.status, 200);
  assert.ok(!r.text.includes('<b>a1</b>'));
  assert.ok(read(r.text).hasDiffLine('-<b>a1</b>'));
  assert.ok(read(r.text).hasDiffLine('+a2'));
  assert.ok((await at(s, cookie, '/r/2?file=skills%2Fs%2Flogo.png')).text.includes('바이너리 · 없음 → 3바이트'));
  assert.ok(r.text.includes('둘째'));
  assert.equal((await getAs(s, cookie, '/r/9')).status, 404);
  assert.equal((await getAs(s, cookie, '/r/abc')).status, 404);
});

test('파일 되돌리기는 확인 화면을 거쳐 새 리비전을 만든다', async t => {
  const { s, cookie } = await seeded(t);
  const confirm = await postForm(s, '/revert', { kind: 'file', path: 'rules/x/00-a.md', rev: '1' }, { cookie });
  assert.equal(confirm.status, 200);
  const page = read(confirm.text);
  assert.equal(page.forms('/revert')[0].field('confirmed').value, '1');
  assert.ok(page.hasDiffLine('+<b>a1</b>'));
  assert.equal(await s.store.headRevision(), 3);
  const done = await postForm(s, '/revert', { kind: 'file', path: 'rules/x/00-a.md', rev: '1', confirmed: '1', message: '' }, { cookie });
  assert.equal(done.status, 303);
  assert.equal(done.headers.location, '/r/4');
  assert.equal((await s.store.fileAt('rules/x/00-a.md')).toString(), '<b>a1</b>\n');
  assert.equal((await s.store.revision(4)).message, '복원: rules/x/00-a.md → r1');
  const same = await postForm(s, '/revert', { kind: 'file', path: 'rules/x/00-a.md', rev: '1', confirmed: '1' }, { cookie });
  assert.ok(same.text.includes('현재 내용과 같아 변경하지 않았습니다.'));
});

test('리비전 되돌리기는 뒤에 또 바뀐 파일을 알리고, 확인하면 되돌린다', async t => {
  const { s, cookie } = await seeded(t);
  await s.store.commit({ ...META, changes: { 'rules/x/00-a.md': 'a3\n' } });
  const confirm = await postForm(s, '/revert', { kind: 'revision', rev: '2' }, { cookie });
  assert.ok(confirm.text.includes('이 리비전 뒤에 변경된 파일입니다.'));
  assert.ok(confirm.text.includes('rules/x/00-a.md'));
  const done = await postForm(s, '/revert', { kind: 'revision', rev: '2', confirmed: '1', message: '둘째 취소' }, { cookie });
  assert.equal(done.headers.location, '/r/5');
  assert.equal((await s.store.fileAt('rules/x/00-a.md')).toString(), '<b>a1</b>\n');
  assert.equal(await s.store.fileAt('skills/s/logo.png'), null);
  assert.equal((await postForm(s, '/revert', { kind: 'revision', rev: '99' }, { cookie })).status, 404);
  assert.equal((await postForm(s, '/revert', { kind: 'other', rev: '2' }, { cookie })).status, 400);
});

test('토큰은 발급 직후 한 번만 보이고, API 에 쓰이고, 폐기하면 막힌다', async t => {
  const s = await startApp(t);
  const cookie = await login(s);
  const issued = await postForm(s, '/tokens', { name: 'jang-macbook', scope: 'read' }, { cookie });
  assert.equal(issued.status, 200);
  const token = /glt_[A-Za-z0-9_-]{43}/.exec(issued.text)[0];
  assert.ok(issued.text.includes('지금만 볼 수 있습니다.'));
  const list = await getAs(s, cookie, '/tokens');
  assert.ok(list.text.includes('jang-macbook'));
  assert.ok(!list.text.includes(token));
  assert.equal((await s.req('/api/v1/catalog', { auth: token })).status, 200);
  const id = (await s.tokens.list())[0].id;
  const revoked = await postForm(s, `/tokens/${id}/revoke`, {}, { cookie });
  assert.equal(revoked.status, 303);
  assert.equal(revoked.headers.location, '/tokens');
  assert.equal((await s.req('/api/v1/catalog', { auth: token })).status, 401, '공개 서버여도 폐기한 토큰은 401');
  assert.ok((await getAs(s, cookie, '/tokens')).text.includes('폐기'));
  const dup = await postForm(s, '/tokens', { name: 'jang-macbook', scope: 'read' }, { cookie });
  assert.equal(dup.status, 400);
  assert.ok(dup.text.includes('이미 사용 중인 이름입니다: jang-macbook'));
  assert.equal((await postForm(s, '/tokens', { name: 'x', scope: 'read' }, { cookie, origin: 'http://evil.test' })).status, 403);
  assert.ok(!(await getAs(s, cookie, '/tokens')).text.includes(ADMIN));
});

test('리비전 상세는 왼쪽에 바뀐 파일 트리, 가운데에 고른 파일 하나의 diff', async t => {
  const s = await startApp(t);
  await s.store.commit({ ...META, changes: { 'rules/base/README.md': '---\nlabel: 기본 규칙\n---\n# b\n', 'rules/base/00-a.md': '---\nload: always\n---\n# a\n' } });
  await s.store.commit({
    ...META, message: '여럿',
    changes: { 'rules/base/00-a.md': '---\nload: always\n---\n# a\nAAA\n', 'skills/s/SKILL.md': '---\nname: s\ndescription: d\n---\nSSS\n', 'rules/한글/01-a.md': 'KKK\n', 'rules/base/02-long.md': `${Array.from({ length: 200 }, (_, i) => `L${i}`).join('\n')}\n` },
  });
  const cookie = await login(s);
  const first = (await getAs(s, cookie, '/r/2')).text;
  assert.ok(read(first).link('/r/2?file=skills%2Fs%2FSKILL.md'));
  assert.ok(read(first).link('/r/2?file=rules%2F%ED%95%9C%EA%B8%80%2F01-a.md'));
  assert.ok(first.includes('AAA'), '첫 파일(스택 base 의 00-a.md)');
  assert.ok(!first.includes('SSS') && !first.includes('KKK'), '다른 파일 내용은 없다');
  assert.ok(first.includes('기본 규칙'), '위치 표시·트리에 표시 이름');
  assert.match(read(first).text, /파일 4개/);
  const skill = (await getAs(s, cookie, '/r/2?file=skills%2Fs%2FSKILL.md')).text;
  assert.ok(skill.includes('SSS') && !skill.includes('AAA'));
  assert.ok((await getAs(s, cookie, '/r/2?file=nope')).text.includes('AAA'), '없는 경로는 첫 파일');
  assert.ok((await getAs(s, cookie, `/r/2?file=${encodeURIComponent('rules/한글/01-a.md')}`)).text.includes('KKK'));
  // 접는 글은 부품이 정한다. 접는 단추가 있는지만 본다.
  assert.ok((await at(s, cookie, '/r/2?file=rules%2Fbase%2F02-long.md')).get('main').all('button', /\d+줄/).length);
});

test('지운 블록의 변경도 트리에 나온다', async t => {
  const s = await startApp(t);
  await s.store.commit({ ...META, changes: { 'rules/gone/00-a.md': 'x\n', 'rules/keep/00-a.md': 'k\n' } });
  await s.store.commit({ ...META, message: '지움', changes: { 'rules/gone/00-a.md': null } });
  const page = read((await s.req('/r/2')).text);
  assert.ok(page.text.includes('gone'));
  assert.ok(page.link('/r/2?file=rules%2Fgone%2F00-a.md'));
});

test('지운 스택의 자산 폴더와 하위 스택은 직전 리비전의 스택으로 묶는다', async t => {
  const s = await startApp(t);
  await s.store.commit({ ...META, changes: { 'rules/gone/00-a.md': 'x\n', 'rules/gone/assets/x.png': 'p', 'rules/gone/kid/00-k.md': 'k\n', 'rules/keep/00-a.md': 'k\n' } });
  await s.store.commit({ ...META, message: '지움', changes: { 'rules/gone/00-a.md': null, 'rules/gone/assets/x.png': null, 'rules/gone/kid/00-k.md': null } });
  const titles = read((await s.req('/r/2')).text).findAll(n => n.attrs.title).map(n => n.attrs.title);
  assert.ok(titles.includes('gone') && titles.includes('gone/kid'), titles.join());
  assert.ok(!titles.includes('gone/assets'));
});
