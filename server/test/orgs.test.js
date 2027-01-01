import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, testConfig, META, ADMIN } from './helpers.js';

const ORG = '/api/v1/orgs/default/';
const JSON_TYPE = { 'Content-Type': 'application/json' };
const FORM = JSON.stringify({ formVersion: 2, revision: 1, project: { name: 'p' }, items: [], overrides: [] });

async function filled(t, over = {}) {
  const s = await startApp(t, { config: testConfig(over) });
  await s.store.commit({ changes: { 'rules/a/a.md': '# a\n' }, base: 0, ...META });
  return s;
}

/** 등록된 조직 주소: [메서드, 뒷부분]. */
const orgRoutes = s => s.app.router.list().filter(r => r.includes('/orgs/')).map(r => r.split(' ')).map(([m, p]) => [m, p.replace('/api/v1/orgs/:orgSlug/', '')]);
const real = rest => rest.replace('*path', 'rules/a/a.md').replace(':id', '1');
/** 요청마다 다른 것을 뺀 답. */
const shape = r => ({ status: r.status, type: r.headers['content-type'], auth: r.headers['www-authenticate'], body: { ...r.json(), requestId: undefined } });

test('조직 주소 13개가 옛 주소와 짝이 맞는다', async t => {
  const s = await startApp(t);
  const list = s.app.router.list();
  const org = orgRoutes(s);
  assert.equal(org.length, 13);
  for (const [m, rest] of org) assert.ok(list.includes(`${m} /api/v1/${rest}`), rest);
  const alone = list.filter(r => r.includes(' /api/v1/') && !r.includes('/orgs/')).filter(r => !org.some(([m, rest]) => r === `${m} /api/v1/${rest}`));
  assert.deepEqual(alone.sort(), ['DELETE /api/v1/tokens/self', 'GET /api/v1/health', 'GET /api/v1/whoami', 'POST /api/v1/cli/logins', 'POST /api/v1/cli/token']);
});

for (const publicRead of [true, false]) {
  test(`모든 조직 주소의 접근: ${publicRead ? '공개' : '비공개'} 서버`, async t => {
    const s = await filled(t, { publicRead });
    const { token } = await s.tokens.issue({ name: 'manager', scope: 'admin' });
    for (const [method, rest] of orgRoutes(s)) {
      const at = (slug, auth) => s.req(`/api/v1/orgs/${slug}/${real(rest)}`, { method, auth, headers: method === 'POST' ? JSON_TYPE : {}, body: method === 'POST' ? '{}' : undefined });
      const name = `${method} ${rest}`;
      const none = shape(await at('nope'));
      assert.equal(none.status, 401, name);
      const open = publicRead && !rest.startsWith('proposals');
      const anonymous = await at('default');
      if (open) assert.notEqual(anonymous.status, 401, name);
      else assert.deepEqual(shape(anonymous), none, name);
      for (const slug of ['default', 'nope']) assert.deepEqual(shape(await at(slug, 'glt_wrong')), none, name);
      for (const auth of [token, ADMIN]) {
        const other = shape(await at('nope', auth));
        assert.equal(other.status, 404, name);
        assert.equal(other.body.code, 'not_found', name);
        assert.ok(![401, 403].includes((await at('default', auth)).status), name);
      }
    }
  });
}

test('조직을 정하지 않고 등록한 처리기는 데이터를 내지 않고 500 이다', async t => {
  const s = await filled(t);
  t.mock.method(console, 'error', () => {});
  s.app.router.add('GET', '/api/v1/forgotten', async ctx => { ctx.res.end(JSON.stringify((await ctx.org.head()).list())); });
  const r = await s.req('/api/v1/forgotten');
  assert.equal(r.status, 500);
  assert.ok(!r.text.includes('rules/a'));
});

test('하나를 읽는 답은 옛 주소와 같고, 옛 주소만 새 주소를 알린다', async t => {
  const s = await filled(t);
  for (const p of ['tree', 'catalog', 'files/rules/a/a.md', 'revisions/1?diff=1']) {
    const [now, old] = [await s.req(ORG + p), await s.req(`/api/v1/${p}`)];
    assert.equal(now.status, 200, p);
    assert.equal(now.text, old.text, p);
    assert.equal(now.headers.deprecation, undefined, p);
    assert.match(old.headers.deprecation, /^@\d+$/, p);
    assert.equal(old.headers.link, `<${ORG}${p.split('?')[0]}>; rel="successor-version"`, p);
  }
  assert.equal((await s.req(`${ORG}archive`)).headers['content-type'], 'application/gzip');
  assert.equal((await s.req('/api/v1/health')).json().orgPaths, true);
  assert.equal((await s.req('/api/v1/health')).headers.deprecation, undefined);
});

test('목록을 끝까지 따라가면 옛 목록과 같다', async t => {
  const s = await filled(t);
  for (let i = 2; i <= 7; i++) await s.store.commit({ changes: { 'rules/a/a.md': `# ${i}\n` }, base: i - 1, ...META });
  for (let i = 0; i < 5; i++) await s.req(`${ORG}proposals`, { method: 'POST', auth: ADMIN, headers: JSON_TYPE, body: JSON.stringify({ title: `p${i}`, changes: [{ path: `docs/${i}.md`, text: 'x', base: null }] }) });
  for (const [key, query] of [['revisions', ''], ['proposals', '&status=pending']]) {
    const all = [];
    let cursor = null;
    let pages = 0;
    do {
      const r = (await s.req(`${ORG}${key}?limit=2${query}${cursor ? `&cursor=${cursor}` : ''}`, { auth: ADMIN })).json();
      assert.deepEqual(Object.keys(r), ['data', 'nextCursor']);
      all.push(...r.data);
      cursor = r.nextCursor;
      pages++;
    } while (cursor);
    assert.deepEqual(all, (await s.req(`/api/v1/${key}`, { auth: ADMIN })).json()[key], key);
    assert.equal(pages, Math.ceil(all.length / 2), key);
  }
  for (const q of ['limit=0', 'limit=201', 'limit=x', 'cursor=!!', 'cursor=']) {
    const r = await s.req(`${ORG}revisions?${q}`);
    assert.equal(r.status, 400, q);
    assert.equal(r.json().code, 'validation_failed', q);
  }
});

test('조직 주소의 오류는 problem+json 이고, 같은 문구와 갈라질 이름을 싣는다', async t => {
  const s = await filled(t);
  const post = (p, body, headers = {}) => s.req(p, { method: 'POST', auth: ADMIN, headers: { ...JSON_TYPE, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const clash = { title: 'x', apply: true, changes: [{ path: 'rules/a/a.md', text: 'b', base: '0'.repeat(64) }] };
  const once = (await post(`${ORG}proposals`, { title: 'once', changes: [{ path: 'docs/a.md', text: 'x', base: null }] })).json();
  assert.equal((await post(`${ORG}proposals/${once.id}/reject`, '')).status, 200);
  const cases = [
    ['proposals', clash, {}, 409, 'conflict', 'proposal_conflict'],
    [`proposals/${once.id}/accept`, '', {}, 409, 'conflict', 'proposal_closed'],
    ['forms', FORM, { 'X-Guideline-Client': '0.11.0' }, 426, 'bad_request', 'cli_too_old'],
    ['forms', '{', {}, 400, 'validation_failed', undefined],
    ['forms', FORM, { 'Content-Type': 'text/plain' }, 415, 'bad_request', undefined],
  ];
  for (const [rest, body, headers, status, code, reason] of cases) {
    const r = await post(ORG + rest, body, headers);
    const old = (await post(`/api/v1/${rest}`, body, headers)).json();
    const p = r.json();
    assert.equal(r.status, status, rest);
    assert.match(r.headers['content-type'], /^application\/problem\+json/);
    assert.deepEqual([p.status, p.code, p.reason, p.userMessage], [status, code, reason, old.error], rest);
    assert.equal(p.requestId, r.headers['x-request-id']);
    assert.deepEqual(p.conflicts, old.conflicts);
    assert.deepEqual(p.problems, old.problems);
  }
  const missing = await s.req(`${ORG}nope`);
  assert.deepEqual([missing.status, missing.json().code], [404, 'not_found']);
  const method = await s.req(`${ORG}tree`, { method: 'PUT' });
  assert.deepEqual([method.status, method.headers.allow, method.json().code], [405, 'GET', 'bad_request']);
});

test('조직 주소로 폼을 만들고 결과를 받는다', async t => {
  const s = await filled(t);
  const r = await s.req(`${ORG}forms`, { method: 'POST', headers: JSON_TYPE, body: FORM });
  assert.equal(r.status, 201);
  const { id, url } = r.json();
  const link = new URL(url).searchParams.get('k');
  assert.deepEqual((await s.req(`${ORG}forms/${id}/result`, { headers: { 'X-Form-Link': link } })).json(), { status: 'pending' });
  const denied = await s.req(`${ORG}forms/${id}/result`);
  assert.equal(denied.status, 404);
  assert.equal((await s.req('/api/v1/orgs/default/forms/none/result')).json().userMessage, denied.json().userMessage);
});
