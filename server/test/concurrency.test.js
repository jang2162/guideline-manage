import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sha256 } from '../src/pg/values.ts';
import { startApp, testOrg, login, postForm, META, ADMIN } from './helpers.js';

const JSON_TYPE = { 'Content-Type': 'application/json' };
const times = (n, f) => Promise.all(Array.from({ length: n }, (_, i) => f(i)));
const apply = (s, changes, title = 'x') => s.req('/api/v1/orgs/default/proposals', { method: 'POST', auth: ADMIN, headers: JSON_TYPE, body: JSON.stringify({ title, apply: true, changes }) });
const FORM = JSON.stringify({ formVersion: 2, revision: 1, project: { name: 'p' }, items: [], overrides: [] });

test('같은 기준으로 저장 50개를 함께 보내면 하나만 되고 나머지는 409 다', async t => {
  const s = await startApp(t);
  await s.store.commit({ ...META, changes: { 'rules/a/a.md': '0\n' } });
  const base = sha256(Buffer.from('0\n'));
  const r = await times(50, i => apply(s, [{ path: 'rules/a/a.md', text: `${i + 1}\n`, base }]));
  assert.deepEqual(r.map(x => x.status).sort(), [201, ...Array(49).fill(409)]);
  assert.equal(await s.store.headRevision(), 2);
  assert.equal((await s.proposals.list()).length, 1, '거절된 것은 제안을 남기지 않는다');
});

test('서로 다른 파일의 저장은 함께 보내도 모두 되고, 번호에 빈 곳이 없다', async t => {
  const s = await startApp(t);
  const r = await times(50, i => apply(s, [{ path: `rules/a/${i}.md`, text: `${i}\n`, base: null }]));
  assert.deepEqual(r.map(x => x.status), Array(50).fill(201));
  assert.deepEqual(r.map(x => x.json().revision).sort((a, b) => a - b), Array.from({ length: 50 }, (_, i) => i + 1));
  assert.equal((await s.store.snapshot()).list().length, 50);
  assert.deepEqual((await s.store.revisions({ limit: 99 })).map(x => x.files), Array(50).fill(1));
});

test('한 제안을 함께 수락하고 거절하면 하나만 된다. 같은 이름의 토큰도 하나만 발급된다', async t => {
  const { proposals, tokens, store } = await testOrg(t);
  const { id } = await proposals.submit({ title: 'x', author: 'admin', changes: [{ path: 'rules/a/a.md', content: Buffer.from('x'), base: null }] });
  const r = await Promise.allSettled([...Array(5)].flatMap(() => [proposals.accept(id), proposals.reject(id)]));
  assert.equal(r.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(await store.headRevision(), (await proposals.get(id)).status === 'accepted' ? 1 : 0);
  const issued = await Promise.allSettled([...Array(10)].map(() => tokens.issue({ name: 'one', scope: 'read' })));
  assert.equal(issued.filter(x => x.status === 'fulfilled').length, 1);
});

test('폼의 수의 상한은 함께 만들어도 넘지 않는다', async t => {
  const limits = { shared: { pending: 3, bytes: 1e6 }, owned: { pending: 3, bytes: 1e6 }, selectionBytes: 1e5, graceMs: 1000 };
  const { forms, sql } = await testOrg(t, { formLimits: limits });
  const r = await Promise.allSettled([...Array(20)].map(() => forms.create({ tokenId: null, revision: 1, payload: {} })));
  assert.equal(r.filter(x => x.status === 'fulfilled').length, 3);
  assert.deepEqual(await sql('SELECT count(*)::int AS n FROM forms'), [{ n: 3 }]);
});

test('폼을 기다리는 요청이 DB 연결보다 많아도 다른 요청에 답하고, 폼이 끝나면 바로 안다', async t => {
  const s = await startApp(t);
  await s.store.commit({ ...META, changes: { 'rules/a/a.md': 'a\n' } });
  const { id } = (await s.req('/api/v1/orgs/default/forms', { method: 'POST', auth: ADMIN, headers: JSON_TYPE, body: FORM })).json();
  const waiting = times(40, () => s.req(`/api/v1/orgs/default/forms/${id}/result?wait=20`, { auth: ADMIN }));
  await new Promise(resolve => setTimeout(resolve, 500));
  const from = Date.now();
  assert.equal((await s.req('/api/v1/orgs/default/tree')).status, 200);
  assert.ok(Date.now() - from < 2000, `${Date.now() - from}ms`);
  await s.forms.finish(id, 'submitted', { ok: true });
  assert.ok((await waiting).every(r => r.json().status === 'submitted'));
  assert.ok(Date.now() - from < 5000, `${Date.now() - from}ms`);
});

test('PostgreSQL 이 받지 못하는 글자와 번호는 500 이 아니라 400 이나 404 다', async t => {
  const s = await startApp(t);
  t.mock.method(console, 'error', e => assert.fail(e));
  await s.store.commit({ ...META, changes: { 'rules/a/a.md': 'a\n' } });
  const send = (p, body) => s.req(`/api/v1/orgs/default/${p}`, { method: 'POST', auth: ADMIN, headers: JSON_TYPE, body: JSON.stringify(body) });
  const change = { path: 'rules/a/b.md', text: 'b\n', base: null };
  for (const extra of [{ title: 'a\0b' }, { title: 'a', description: 'a\0b' }, { title: 'a', project: 'a\0b' }, { title: 'a', apply: true, description: '\0' }, { title: 'a', changes: [{ ...change, path: 'rules/a/\0.md' }] }]) {
    assert.equal((await send('proposals', { changes: [change], ...extra })).status, 400, JSON.stringify(extra));
  }
  const { id } = (await send('proposals', { title: 'a', changes: [change] })).json();
  assert.equal((await send(`proposals/${id}/reject`, { note: 'a\0b' })).status, 400);
  // 본문의 NUL 은 글자가 아니라 바이트로 저장하므로 그대로 된다.
  assert.equal((await send('proposals', { title: 'nul', apply: true, changes: [{ path: 'skills/s/x.bin', text: 'a\0b', base: null }] })).status, 201);

  const cookie = await login(s);
  const big = ['99999999999', '2147483648', '9007199254740993', '1'.repeat(400)];
  for (const n of big) {
    for (const p of [`/api/v1/revisions/${n}`, `/api/v1/proposals/${n}`, `/api/v1/tree?rev=${n}`, `/r/${n}`, `/proposals/${n}`]) {
      assert.equal((await s.req(p, { headers: { Cookie: cookie } })).status, 404, p);
    }
    assert.ok((await s.req(`/tokens/${n}/revoke`, { method: 'POST', headers: { Cookie: cookie, Origin: 'http://guideline.test' } })).status < 500);
  }
  assert.ok((await s.req('/api/v1/revisions?before=9007199254740991')).json().revisions.length > 0);
  const cursor = Buffer.from('999999999999999').toString('base64url');
  assert.ok((await s.req(`/api/v1/orgs/default/revisions?cursor=${cursor}`)).json().data.length > 0);
  for (const p of ['/history/rules/a/%00.md', '/view/%00', '/api/v1/files/%00', '/forms/%00?k=%00', '/api/v1/forms/%00/result', '/history?page=999999999']) {
    const { status } = await s.req(p, { headers: { Cookie: cookie } });
    assert.ok(status < 500, `${p} ${status}`);
  }
  const web = await postForm(s, '/revert', { kind: 'file', path: 'rules/a/a.md', rev: '1', message: 'a\0b', confirmed: '1' }, { cookie });
  assert.ok(web.status < 500, String(web.status));
});
