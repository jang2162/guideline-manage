import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testOrg } from './helpers.js';

test('admin 범위 토큰을 발급하고 verify 는 scope admin 을 돌려준다', async t => {
  const { tokens } = await testOrg(t);
  const { token } = await tokens.issue({ name: 'a', scope: 'admin' });
  assert.equal((await tokens.verify(token)).scope, 'admin');
});

test('remove 는 폐기한 토큰만 목록에서 숨기고 이름을 다시 쓰게 한다', async t => {
  const { tokens } = await testOrg(t);
  const { id } = await tokens.issue({ name: 'a', scope: 'read' });
  await tokens.issue({ name: 'b', scope: 'read' });
  assert.equal(await tokens.remove(id), false);
  assert.ok((await tokens.list()).some(r => r.id === id));
  await tokens.revoke(id);
  assert.equal(await tokens.remove(id), true);
  assert.equal(await tokens.remove(id), false);
  assert.ok(!(await tokens.list()).some(r => r.id === id));
  const again = await tokens.issue({ name: 'a', scope: 'read' });
  assert.notEqual(again.id, id);
});

test('지운 토큰의 id 는 마지막 행이어도 다시 쓰지 않는다', async t => {
  const { tokens } = await testOrg(t);
  await tokens.issue({ name: 'a', scope: 'read' });
  const last = await tokens.issue({ name: 'b', scope: 'read' });
  await tokens.revoke(last.id);
  await tokens.remove(last.id);
  assert.ok((await tokens.issue({ name: 'c', scope: 'read' })).id > last.id);
});

test('숨긴 토큰이 리비전에 남아 있어도 remove 는 성공한다', async t => {
  const { sql, tokens } = await testOrg(t);
  const { id } = await tokens.issue({ name: 'a', scope: 'propose' });
  await sql("INSERT INTO revisions SELECT org_id, 1, now(), 'a', id, 'm', 'proposal' FROM tokens WHERE id = $1", [id]);
  await tokens.revoke(id);
  assert.equal(await tokens.remove(id), true);
});
