import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WriteError } from '../src/pg/repo/store.ts';
import { ProposalError } from '../src/pg/repo/proposals.ts';
import { sha256 } from '../src/pg/values.ts';
import { testOrg, clock, META } from './helpers.js';

async function setup(t) {
  const { store, proposals, tokens } = await testOrg(t, { now: clock() });
  await store.commit({ ...META, source: 'web', changes: { 'rules/base/00-a.md': 'a\nb\nc\nd\ne\n', 'skills/s/x.png': Buffer.from([0, 1, 2]) } });
  return { store, proposals, tokens };
}
const h = s => sha256(Buffer.from(s));
const input = (changes, extra = {}) => ({ title: '제목', tokenId: null, author: 'admin', changes, ...extra });

test('create 는 제안을 저장하고 get·list·pendingCount 가 돌려준다', async t => {
  const { proposals } = await setup(t);
  const id = await proposals.create(input([{ path: 'rules/base/00-a.md', content: Buffer.from('a\nB\nc\nd\ne\n'), base: h('a\nb\nc\nd\ne\n') }], { project: 'p' }));
  const p = await proposals.get(id);
  assert.equal(p.status, 'pending');
  assert.equal(p.project, 'p');
  assert.equal(p.changes[0].content.toString(), 'a\nB\nc\nd\ne\n');
  assert.equal(await proposals.pendingCount(), 1);
  assert.deepEqual((await proposals.list({})).map(x => [x.id, x.changeCount]), [[id, 1]]);
  assert.equal(await proposals.get(999), null);
});

test('create 는 틀린 입력을 400 으로 거부한다', async t => {
  const { proposals } = await setup(t);
  const same = [{ path: 'rules/base/00-a.md', content: Buffer.from('a\nb\nc\nd\ne\n'), base: h('a\nb\nc\nd\ne\n') }];
  const err = (fn, re) => assert.rejects(fn, e => e instanceof ProposalError && e.status === 400 && re.test(e.message));
  await err(() => proposals.create(input(same)), /변경 사항이 없습니다\. 현재 원본과 모두 같습니다\./);
  await err(() => proposals.create(input([])), /변경 사항이 없습니다\./);
  await err(() => proposals.create(input(same, { title: '' })), /제목/);
  await err(() => proposals.create(input([{ path: '../x.md', content: Buffer.from('x'), base: null }])), /\.\./);
  await err(() => proposals.create(input([{ path: 'rules/a.md', content: Buffer.from([0xff]), base: null }])), /UTF-8/);
  await err(() => proposals.create(input([
    { path: 'rules/b.md', content: Buffer.from('x'), base: null },
    { path: 'rules/b.md', content: Buffer.from('y'), base: null },
  ])), /두 번/);
});

test('accept: 기준이 그대로면 제안대로, 원본이 바뀌었으면 합쳐서 리비전 하나', async t => {
  const { store, proposals } = await setup(t);
  const id = await proposals.create(input([
    { path: 'rules/base/00-a.md', content: Buffer.from('a\nb\nc\nD\ne\n'), base: h('a\nb\nc\nd\ne\n') },
    { path: 'rules/base/01-new.md', content: Buffer.from('new\n'), base: null },
  ], { author: 'cli-x' }));
  await store.commit({ ...META, changes: { 'rules/base/00-a.md': 'A\nb\nc\nd\ne\n' } });
  assert.equal((await proposals.plan((await proposals.get(id)).changes)).files[0].result, 'merged');
  const rev = await proposals.accept(id);
  assert.equal((await store.fileAt('rules/base/00-a.md', rev)).toString(), 'A\nb\nc\nD\ne\n');
  assert.equal((await store.fileAt('rules/base/01-new.md', rev)).toString(), 'new\n');
  const info = await store.revision(rev);
  assert.equal(info.source, 'proposal');
  assert.equal(info.author, 'cli-x');
  assert.equal(info.message, `제안 #${id}: 제목`);
  const p = await proposals.get(id);
  assert.equal(p.status, 'accepted');
  assert.equal(p.revisionId, rev);
  await assert.rejects(() => proposals.accept(id), e => e.status === 409 && /이미 처리한 제안입니다\./.test(e.message));
});

test('충돌이 하나라도 있으면 수락하지 않고 409 와 충돌 목록을 낸다', async t => {
  const { store, proposals } = await setup(t);
  const id = await proposals.create(input([
    { path: 'rules/base/00-a.md', content: Buffer.from('a\nb\nT\nd\ne\n'), base: h('a\nb\nc\nd\ne\n') },
    { path: 'rules/base/02-ok.md', content: Buffer.from('ok\n'), base: null },
  ]));
  await store.commit({ ...META, changes: { 'rules/base/00-a.md': 'a\nb\nO\nd\ne\n' } });
  const head = await store.headRevision();
  await assert.rejects(() => proposals.accept(id), e => e.status === 409 && e.extra.conflicts[0].path === 'rules/base/00-a.md');
  assert.equal(await store.headRevision(), head);
  assert.equal((await proposals.get(id)).status, 'pending');
  const f = (await proposals.plan((await proposals.get(id)).changes)).files[0];
  assert.equal(f.result, 'conflict');
  assert.match(f.conflictText, /<<<<<<< 원본/);
});

test('plan 의 충돌 경우: 바이너리, 삭제 대 수정, 새 파일인데 이미 있음, 원본에서 지워짐', async t => {
  const { store, proposals } = await setup(t);
  await store.commit({ ...META, changes: { 'skills/s/x.png': Buffer.from([9]), 'rules/base/03-has.md': 'has\n' } });
  const { conflicts } = await proposals.plan([
    { path: 'skills/s/x.png', content: Buffer.from([7]), base: sha256(Buffer.from([0, 1, 2])) },
    { path: 'rules/base/00-a.md', content: null, base: h('old\n') },
    { path: 'rules/base/03-has.md', content: Buffer.from('mine\n'), base: null },
  ]);
  assert.deepEqual(conflicts.map(c => c.path), ['skills/s/x.png', 'rules/base/00-a.md', 'rules/base/03-has.md']);
  await store.commit({ ...META, changes: { 'rules/base/03-has.md': null } });
  assert.equal((await proposals.plan([{ path: 'rules/base/03-has.md', content: Buffer.from('x\n'), base: h('has\n') }])).conflicts.length, 1);
});

test('이미 원본과 같은 변경만 남으면 리비전 없이 수락된다', async t => {
  const { store, proposals } = await setup(t);
  const id = await proposals.create(input([{ path: 'rules/base/00-a.md', content: Buffer.from('z\n'), base: h('a\nb\nc\nd\ne\n') }]));
  await store.commit({ ...META, changes: { 'rules/base/00-a.md': 'z\n' } });
  assert.equal(await proposals.accept(id), null);
  assert.equal((await proposals.get(id)).status, 'accepted');
});

test('수락과 저장이 겹치면 앞의 것을 보고 합친다. 합칠 수 없으면 409 이고 제안은 대기로 남는다', async t => {
  const { store, proposals } = await setup(t);
  const base = h('a\nb\nc\nd\ne\n');
  const id = await proposals.create(input([{ path: 'rules/base/00-a.md', content: Buffer.from('q\n'), base }]));
  const [saved, accepted] = await Promise.allSettled([store.commit({ ...META, changes: { 'rules/base/00-a.md': 'race\n' }, base: { 'rules/base/00-a.md': base } }), proposals.accept(id)]);
  assert.deepEqual([saved.status, accepted.status].sort(), ['fulfilled', 'rejected'], '하나만 된다');
  assert.equal(await store.headRevision(), 2);
  assert.equal((await proposals.get(id)).status, saved.status === 'fulfilled' ? 'pending' : 'accepted');
});

test('reject·setChange·dropChange 는 대기 중에만 된다', async t => {
  const { store, proposals } = await setup(t);
  const id = await proposals.create(input([
    { path: 'rules/base/00-a.md', content: Buffer.from('x\n'), base: h('a\nb\nc\nd\ne\n') },
    { path: 'rules/base/05-y.md', content: Buffer.from('y\n'), base: null },
  ]));
  await store.commit({ ...META, changes: { 'rules/base/00-a.md': 'moved\n' } });
  await proposals.setChange(id, 'rules/base/00-a.md', Buffer.from('fixed\n'));
  const c = (await proposals.get(id)).changes.find(x => x.path === 'rules/base/00-a.md');
  assert.equal(c.content.toString(), 'fixed\n');
  assert.equal(c.base, h('moved\n'));
  await proposals.dropChange(id, 'rules/base/05-y.md');
  assert.equal((await proposals.get(id)).changes.length, 1);
  await assert.rejects(() => proposals.dropChange(id, 'rules/base/00-a.md'), e => e.status === 400);
  await assert.rejects(() => proposals.setChange(id, 'rules/none.md', Buffer.from('x')), e => e.status === 404);
  await proposals.reject(id, '안 맞음');
  assert.equal((await proposals.get(id)).status, 'rejected');
  assert.equal((await proposals.get(id)).note, '안 맞음');
  await assert.rejects(() => proposals.setChange(id, 'rules/base/00-a.md', Buffer.from('z')), e => e.status === 409);
});

test('submit(apply) 는 충돌이면 저장하지 않고, 아니면 바로 수락한다', async t => {
  const { store, proposals } = await setup(t);
  await store.commit({ ...META, changes: { 'rules/base/00-a.md': 'O\n' } });
  await assert.rejects(() => proposals.submit(input([{ path: 'rules/base/00-a.md', content: Buffer.from('T\n'), base: h('a\nb\nc\nd\ne\n') }]), { apply: true }),
    e => e.status === 409);
  assert.equal((await proposals.list({})).length, 0);
  const r = await proposals.submit(input([{ path: 'rules/base/06-z.md', content: Buffer.from('z\n'), base: null }]), { apply: true });
  assert.equal(r.status, 'accepted');
  assert.equal((await store.fileAt('rules/base/06-z.md', r.revision)).toString(), 'z\n');
  const plain = await proposals.submit(input([{ path: 'rules/base/07-w.md', content: Buffer.from('w\n'), base: null }]), { apply: false });
  assert.deepEqual([plain.status, plain.revision], ['pending', null]);
});

test('list 는 상태와 토큰으로 거른다', async t => {
  const { proposals, tokens } = await setup(t);
  const { id: tokenId } = await tokens.issue({ name: 'a', scope: 'propose' });
  const a = await proposals.create(input([{ path: 'rules/x1.md', content: Buffer.from('1'), base: null }], { tokenId }));
  const b = await proposals.create(input([{ path: 'rules/x2.md', content: Buffer.from('2'), base: null }]));
  await proposals.reject(b, '');
  assert.deepEqual((await proposals.list({ tokenId })).map(x => x.id), [a]);
  assert.deepEqual((await proposals.list({ status: 'rejected' })).map(x => x.id), [b]);
  assert.deepEqual((await proposals.list({})).map(x => x.id), [b, a]);
});

test('submit(apply) 가 쓰기 검사에 걸리면 400 이고 제안을 남기지 않는다', async t => {
  const { proposals } = await setup(t);
  await assert.rejects(() => proposals.submit(input([{ path: 'rules/base/00-a.md/x.md', content: Buffer.from('x\n'), base: null }]), { apply: true }),
    WriteError);
  assert.equal((await proposals.list({})).length, 0);
});
