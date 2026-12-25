import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testOrg, clock, META } from './helpers.js';
import { ConflictError, WriteError } from '../src/pg/repo/store.ts';
import { sha256 } from '../src/pg/values.ts';

const text = buf => (buf === null ? null : buf.toString('utf8'));

test('commit 은 리비전을 만들고 파일을 시점별로 읽는다', async t => {
  const { store } = await testOrg(t, { now: clock() });
  assert.equal(await store.headRevision(), 0);
  const r1 = await store.commit({ ...META, changes: { 'rules/b/00-x.md': 'x1', 'rules/a/00-y.md': Buffer.from('y') } });
  assert.equal(r1, 1);
  const r2 = await store.commit({ ...META, changes: { 'rules/b/00-x.md': 'x2' } });
  assert.equal(r2, 2);
  assert.equal(await store.headRevision(), 2);
  assert.equal(text(await store.fileAt('rules/b/00-x.md')), 'x2');
  assert.equal(text(await store.fileAt('rules/b/00-x.md', 1)), 'x1');
  assert.equal(await store.fileAt('nope.md'), null);
  assert.deepEqual(await store.pathsAt(), [
    { path: 'rules/a/00-y.md', hash: sha256(Buffer.from('y')), size: 1 },
    { path: 'rules/b/00-x.md', hash: sha256(Buffer.from('x2')), size: 2 },
  ]);
  assert.equal(await store.hashAt('rules/b/00-x.md', 1), sha256(Buffer.from('x1')));
});

test('같은 내용과 없는 파일의 삭제는 빠지고, 남는 변경이 없으면 리비전을 만들지 않는다', async t => {
  const { store, sql } = await testOrg(t);
  await store.commit({ ...META, changes: { 'rules/a/00-x.md': 'x' } });
  assert.equal(await store.commit({ ...META, changes: { 'rules/a/00-x.md': 'x', 'rules/a/01-gone.md': null } }), null);
  assert.equal(await store.headRevision(), 1);
  const r = await store.commit({ ...META, changes: { 'rules/a/00-x.md': 'x', 'rules/a/02-new.md': 'n' } });
  assert.equal(r, 2);
  assert.equal((await sql('SELECT count(*)::int AS n FROM file_versions WHERE revision_id = 2'))[0].n, 1);
});

test('삭제한 파일은 지금은 없고 지난 리비전에서는 읽힌다', async t => {
  const { store } = await testOrg(t);
  await store.commit({ ...META, changes: { 'rules/a/00-x.md': 'x', 'rules/a/01-y.md': 'y' } });
  await store.commit({ ...META, changes: { 'rules/a/00-x.md': null } });
  assert.equal(await store.fileAt('rules/a/00-x.md'), null);
  assert.equal(await store.hashAt('rules/a/00-x.md'), null);
  assert.equal(text(await store.fileAt('rules/a/00-x.md', 1)), 'x');
  assert.deepEqual((await store.pathsAt(1)).map(f => f.path), ['rules/a/00-x.md', 'rules/a/01-y.md']);
  assert.deepEqual((await store.pathsAt(2)).map(f => f.path), ['rules/a/01-y.md']);
});

test('base 의 해시가 지금과 다르면 아무것도 쓰지 않고 ConflictError', async t => {
  const { store } = await testOrg(t);
  await store.commit({ ...META, changes: { 'rules/a/00-x.md': 'x' } });
  const old = sha256(Buffer.from('x'));
  await store.commit({ ...META, changes: { 'rules/a/00-x.md': 'x2' } });
  await assert.rejects(
    () => store.commit({ ...META, changes: { 'rules/a/00-x.md': 'x3', 'rules/a/01-y.md': 'y' }, base: { 'rules/a/00-x.md': old } }),
    e => e instanceof ConflictError && e.paths.length === 1 && e.paths[0] === 'rules/a/00-x.md',
  );
  await assert.rejects(() => store.commit({ ...META, changes: { 'rules/a/00-x.md': 'z' }, base: { 'rules/a/00-x.md': null } }), ConflictError);
  assert.equal(await store.headRevision(), 2);
  assert.equal(await store.fileAt('rules/a/01-y.md'), null);
  const r = await store.commit({ ...META, changes: { 'rules/a/00-x.md': 'x3' }, base: { 'rules/a/00-x.md': sha256(Buffer.from('x2')) } });
  assert.equal(r, 3);
});

test('경로·내용 규칙을 어기거나 메시지가 비면 WriteError', async t => {
  const { store } = await testOrg(t);
  await store.commit({ ...META, changes: { 'skills/a/SKILL.md': 's' } });
  await assert.rejects(() => store.commit({ ...META, changes: { 'docs/x.txt': 'x' } }), e => (
    e instanceof WriteError && e.problems[0].message === '경로는 rules/, skills/, agents/, mcp/ 또는 docs/<이름>.md로 시작해야 합니다.'
  ));
  await assert.rejects(() => store.commit({ ...META, changes: { 'skills/a': 'x' } }), WriteError);
  await assert.rejects(() => store.commit({ ...META, message: '  ', changes: { 'rules/a/00-x.md': 'x' } }), e => (
    e instanceof WriteError && e.problems[0].message === '메시지를 입력하세요.'
  ));
  assert.equal(await store.headRevision(), 1);
});

test('쓰기 중간에 실패하면 리비전도 파일도 남지 않는다', async t => {
  const { store, sql } = await testOrg(t);
  await sql("CREATE FUNCTION boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'boom'; END $$");
  await sql("CREATE TRIGGER boom BEFORE INSERT ON head FOR EACH ROW WHEN (NEW.path = 'rules/a/01-boom.md') EXECUTE FUNCTION boom()");
  await assert.rejects(() => store.commit({ ...META, changes: { 'rules/a/00-ok.md': 'ok', 'rules/a/01-boom.md': 'b' } }), /boom/);
  assert.equal(await store.headRevision(), 0);
  assert.equal((await sql('SELECT count(*)::int AS n FROM file_versions'))[0].n, 0);
  assert.equal((await sql('SELECT count(*)::int AS n FROM head'))[0].n, 0);
});

test('경로는 NFC 로 맞춰 저장하고, 맞춘 뒤 겹치면 WriteError', async t => {
  const { store } = await testOrg(t);
  const nfd = 'rules/한/00-a.md'.normalize('NFD');
  assert.notEqual(nfd, 'rules/한/00-a.md');
  await store.commit({ ...META, changes: { [nfd]: 'a' } });
  assert.equal(text(await store.fileAt('rules/한/00-a.md')), 'a');
  assert.deepEqual((await store.pathsAt()).map(f => f.path), ['rules/한/00-a.md']);
  await assert.rejects(() => store.commit({ ...META, changes: { [nfd]: 'b', 'rules/한/00-a.md': 'c' } }), e => (
    e instanceof WriteError && e.problems[0].message === '같은 경로가 두 번 있습니다.'
  ));
});
