import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, login, getAs, postForm, META } from './helpers.js';
import { catalogSummary } from '../../cli/src/summary.js';
import { read } from './page.js';

const summaryOf = async s => catalogSummary((await s.org.head()).tree);

async function setup(t) {
  const s = await startApp(t);
  await s.store.commit({ ...META, changes: { 'rules/base/00-a.md': '---\nload: always\n---\n# a\n' } });
  return { s, cookie: await login(s) };
}

test('관리자 목록에만 블록 추가 카드가 있다', async t => {
  const { s, cookie } = await setup(t);
  for (const [p, kind] of [['/', 'stack'], ['/skills', 'skill'], ['/agents', 'agent'], ['/mcp', 'mcp']]) assert.ok(read((await getAs(s, cookie, p)).text).link(`/add?kind=${kind}`), p);
  assert.ok(!(await s.req('/')).text.includes('/add?kind='));
  assert.ok(!read((await getAs(s, cookie, '/')).text).hrefs.some(h => h.startsWith('/new')));
});

test('추가 폼은 관리자만, 스택이면 도메인 칸이 있다', async t => {
  const { s, cookie } = await setup(t);
  assert.equal((await s.req('/add?kind=stack')).status, 303);
  const stack = read((await getAs(s, cookie, '/add?kind=stack')).text);
  assert.ok(stack.field('domain') && stack.field('categories'));
  assert.equal(read((await getAs(s, cookie, '/add?kind=skill')).text).field('domain'), null);
  assert.equal((await getAs(s, cookie, '/add?kind=nope')).status, 404);
});

test('스택 추가는 README 와 00-general.md 를 한 리비전으로 만들고 상세로 보낸다', async t => {
  const { s, cookie } = await setup(t);
  const head = await s.store.headRevision();
  const r = await postForm(s, '/add', { kind: 'stack', name: 'deploy-package', domain: 'gitlab.develma.com', categories: 'deploy, ci' }, { cookie });
  assert.equal(r.status, 303);
  assert.equal(r.headers.location, '/s/deploy-package__gitlab.develma.com');
  assert.equal(await s.store.headRevision(), head + 1);
  assert.ok((await summaryOf(s)).stacks.some(x => x.name === 'deploy-package__gitlab.develma.com'));
  const readme = (await s.store.fileAt('rules/deploy-package__gitlab.develma.com/README.md')).toString();
  assert.match(readme, /^---\ncategories: \[deploy, ci\]\n---\n/);
  assert.match(readme, /# deploy-package__gitlab\.develma\.com /);
  assert.match((await s.store.fileAt('rules/deploy-package__gitlab.develma.com/00-general.md')).toString(), /^---\nload: always\n---\n/);
  assert.deepEqual((await summaryOf(s)).warnings, []);
  assert.equal((await getAs(s, cookie, r.headers.location)).status, 200);
});

test('스킬·서브에이전트·MCP 추가 뒤 목록에 경고 없이 뜬다', async t => {
  const { s, cookie } = await setup(t);
  for (const [kind, name, href] of [['skill', 'review', '/skills/review'], ['agent', 'tester', '/agents/tester'], ['mcp', 'context7', '/mcp/context7']]) {
    const r = await postForm(s, '/add', { kind, name, categories: '' }, { cookie });
    assert.equal(r.status, 303, kind);
    assert.equal(r.headers.location, href);
  }
  const sum = await summaryOf(s);
  assert.deepEqual(sum.skills, ['review']);
  assert.deepEqual(sum.subagents, ['tester']);
  assert.deepEqual(sum.mcp.map(m => m.name), ['context7']);
  assert.deepEqual(sum.warnings, []);
  assert.deepEqual(sum.ignored, []);
  assert.match((await s.store.fileAt('skills/review/SKILL.md')).toString(), /^---\nname: review\n/);
  assert.match((await s.store.fileAt('agents/tester.md')).toString(), /^---\nname: tester\n/);
});

test('틀린 이름·도메인·이미 있는 이름은 400 이고 아무것도 쓰지 않는다', async t => {
  const { s, cookie } = await setup(t);
  const head = await s.store.headRevision();
  const bad = async (fields, text) => {
    const r = await postForm(s, '/add', fields, { cookie });
    assert.equal(r.status, 400, JSON.stringify(fields));
    assert.ok(read(r.text).text.includes(text), text);
    assert.equal(read(r.text).field('name').value, fields.name, '적은 값을 돌려준다');
  };
  await bad({ kind: 'stack', name: 'Bad Name' }, '이름은 영문 소문자로 시작하고');
  await bad({ kind: 'stack', name: 'x', domain: 'nodomain' }, '도메인 형식이 올바르지 않습니다. 예: gitlab.example.com');
  await bad({ kind: 'stack', name: 'base' }, '이미 사용 중인 이름입니다.');
  assert.equal(await s.store.headRevision(), head);
  assert.equal((await postForm(s, '/add', { kind: 'stack', name: 'x' }, { cookie, origin: 'http://evil.test' })).status, 403);
});

test('하위 스택을 추가하면 rules/<부모>/<이름>/ 에 뼈대를 만든다', async t => {
  const { s, cookie } = await setup(t);
  const form = read((await getAs(s, cookie, '/add?kind=stack&parent=base')).text);
  assert.equal(form.field('parent').value, 'base');
  assert.ok(form.text.includes('하위 스택 추가'));
  assert.equal((await getAs(s, cookie, '/add?kind=stack&parent=nope')).status, 404);
  const r = await postForm(s, '/add', { kind: 'stack', parent: 'base', name: 'neo', label: '네오' }, { cookie });
  assert.equal(r.status, 303);
  assert.equal(r.headers.location, '/s/base/neo');
  assert.match((await s.store.fileAt('rules/base/neo/README.md')).toString(), /# neo /);
  assert.match((await s.store.fileAt('rules/base/neo/00-general.md')).toString(), /^---\nload: always\n---\n/);
  const st = (await summaryOf(s)).stacks.find(x => x.name === 'base/neo');
  assert.equal(st.parent, 'base');
  assert.equal((await summaryOf(s)).labels['rules/base/neo'], '네오');
  assert.deepEqual((await summaryOf(s)).warnings, []);
  // 이름 검사는 마지막 조각에. 같은 부모 아래 같은 이름은 이미 있음, 없는 부모는 404.
  const head = await s.store.headRevision();
  assert.equal((await postForm(s, '/add', { kind: 'stack', parent: 'base', name: 'a/b' }, { cookie })).status, 400);
  const dup = await postForm(s, '/add', { kind: 'stack', parent: 'base', name: 'neo' }, { cookie });
  assert.equal(dup.status, 400);
  assert.ok(read(dup.text).text.includes('이미 사용 중인 이름입니다.'));
  assert.equal((await postForm(s, '/add', { kind: 'stack', parent: 'nope', name: 'x' }, { cookie })).status, 404);
  assert.equal(await s.store.headRevision(), head);
  // 도메인 스택도 하위 스택이 될 수 있다.
  const dom = await postForm(s, '/add', { kind: 'stack', parent: 'base', name: 'deploy', domain: 'gitlab.example.com' }, { cookie });
  assert.equal(dom.headers.location, '/s/base/deploy__gitlab.example.com');
});
