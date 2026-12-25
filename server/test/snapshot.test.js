import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeRichDocsRepo, filesOf } from '../../cli/test/helpers.js';
import { catalogSummary } from '../../cli/src/summary.js';
import { readText } from '../../cli/src/tree.js';
import { testOrg, META } from './helpers.js';
import { Snapshot, SnapshotCache } from '../src/snapshot.ts';

test('가져온 저장소를 스냅숏으로 읽은 목록은 디스크에서 읽은 list --json 과 같다', async t => {
  const root = makeRichDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { store } = await testOrg(t);
  await store.commit({ ...META, source: 'import', changes: filesOf(root) });
  const fromDb = catalogSummary((await store.snapshot()).tree);
  assert.deepEqual(fromDb, catalogSummary(root));
  assert.ok(fromDb.stacks.length >= 3);
});

test('스냅숏은 지난 리비전을 읽는다', async t => {
  const { store } = await testOrg(t);
  await store.commit({ ...META, changes: { 'rules/a/00-x.md': '---\nload: always\n---\n\n# x\n', 'rules/b/00-y.md': 'y' } });
  await store.commit({ ...META, changes: { 'rules/a/00-x.md': null } });
  assert.deepEqual((await store.snapshot(1)).tree.list('rules').map(e => e.name), ['a', 'b']);
  assert.deepEqual((await store.snapshot()).tree.list('rules').map(e => e.name), ['b']);
  assert.equal(readText((await store.snapshot(1)).tree, 'rules/a/00-x.md'), '---\nload: always\n---\n\n# x\n');
  assert.equal((await store.snapshot()).tree.read('rules/a/00-x.md'), null);
});

test('스냅숏 캐시는 조직이 다르면 같은 번호라도 나누고, 크기의 상한을 넘으면 오래 쓰지 않은 것부터 버린다', () => {
  const made = (rev, text) => new Snapshot(rev, [{ path: 'rules/a/00-x.md', hash: 'h', content: Buffer.from(text) }]);
  const cache = new SnapshotCache(3000);
  cache.set('org-a', made(1, 'A'));
  cache.set('org-b', made(1, 'B'));
  assert.equal(cache.get('org-a', 1).read('rules/a/00-x.md').toString(), 'A');
  assert.equal(cache.get('org-b', 1).read('rules/a/00-x.md').toString(), 'B');
  assert.equal(cache.get('org-a', 2), undefined);
  cache.set('org-a', made(2, 'x'.repeat(1500)));
  cache.get('org-a', 1);
  cache.set('org-a', made(3, 'x'.repeat(1000)));
  assert.equal(cache.get('org-b', 1), undefined);
  assert.equal(cache.get('org-a', 2), undefined);
  assert.ok(cache.get('org-a', 1) && cache.get('org-a', 3));
  cache.set('org-a', made(4, 'x'.repeat(5000)));
  assert.equal(cache.get('org-a', 4), undefined, '상한보다 큰 것은 기억하지 않는다');
  assert.ok(cache.bytes <= 3000);
});
