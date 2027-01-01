// 옛 주소(/api/v1/<리소스>)의 답이 0.33.1 과 같은지 본다. npm 에 공개한 CLI 0.24~0.33 과 주소를 직접 부르는 스크립트가 이 답에 기댄다.
// responses.json 은 0.33.1 의 코드로 적은 것이다. 일부러 바꾼 것이 아니면 다시 적지 않는다: UPDATE_CONTRACT=1 node --import ./scripts/test-env.js --test server/test/contract.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from '../../cli/test/helpers.js';
import { runCli } from '../src/cli.ts';
import { untarGz } from '../../cli/src/tar-read.js';
import { startApp, testConfig, ADMIN } from './helpers.js';
import { testDb } from './pg.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/0.33.1');
const FILE = path.join(DIR, 'responses.json');
const T = JSON.parse(fs.readFileSync(path.join(DIR, 'tokens.json'), 'utf8'));
const FORM = { formVersion: 2, revision: 1, project: { name: 'p', path: '/x/p', isNew: false, gitRepo: true, dirty: false }, items: [], overrides: [] };
const HEADERS = ['content-type', 'content-length', 'etag', 'x-guideline-revision', 'cache-control', 'www-authenticate', 'allow', 'retry-after', 'content-disposition'];
const ZERO = '0'.repeat(64);

/** [이름, 메서드와 주소, { auth, body, headers }]. 앞의 것이 만든 것을 뒤의 것이 본다. */
const CALLS = [
  ['health', 'GET /api/v1/health'],
  ['whoami 토큰 없음', 'GET /api/v1/whoami'],
  ['whoami 폐기한 토큰', 'GET /api/v1/whoami', { auth: T.gone }],
  ['whoami 읽기', 'GET /api/v1/whoami', { auth: T.reader }],
  ['whoami 관리자', 'GET /api/v1/whoami', { auth: ADMIN }],
  ['catalog', 'GET /api/v1/catalog'],
  ['catalog 옛 리비전', 'GET /api/v1/catalog?rev=2'],
  ['tree', 'GET /api/v1/tree'],
  ['tree 옛 리비전과 앞부분', 'GET /api/v1/tree?rev=4&prefix=rules/'],
  ['tree 없는 리비전', 'GET /api/v1/tree?rev=99'],
  ['tree 틀린 토큰', 'GET /api/v1/tree', { auth: 'glt_nope' }],
  ['tree HEAD', 'HEAD /api/v1/tree'],
  ['tree 다른 메서드', 'PUT /api/v1/tree'],
  ['file', 'GET /api/v1/files/rules/%ED%95%9C%EA%B8%80/00-%EA%B0%80.md'],
  ['file 바이너리', 'GET /api/v1/files/skills/demo/logo.bin'],
  ['file 빈 파일', 'GET /api/v1/files/skills/demo/empty.txt'],
  ['file 옛 리비전', 'GET /api/v1/files/rules/base/01-ref.md?rev=3'],
  ['file 지운 때', 'GET /api/v1/files/rules/base-x/Z.md?rev=4'],
  ['file 없음', 'GET /api/v1/files/nope.md'],
  ['file 깨진 주소', 'GET /api/v1/files/%E0%A4%A'],
  ['archive', 'GET /api/v1/archive'],
  ['archive 옛 리비전', 'GET /api/v1/archive?rev=3'],
  ['revisions', 'GET /api/v1/revisions', { auth: T.reader }],
  ['revisions 나눔', 'GET /api/v1/revisions?limit=2&before=5', { auth: T.reader }],
  ['revisions 틀린 값', 'GET /api/v1/revisions?limit=0'],
  ['revision', 'GET /api/v1/revisions/7', { auth: T.reader }],
  ['revision 차이', 'GET /api/v1/revisions/2?diff=1', { auth: T.reader }],
  ['revision 없음', 'GET /api/v1/revisions/99'],
  ['proposals 토큰 없음', 'GET /api/v1/proposals'],
  ['proposals 자기 것', 'GET /api/v1/proposals', { auth: T.writer }],
  ['proposals 모두', 'GET /api/v1/proposals?status=pending', { auth: T.manager }],
  ['proposals 틀린 상태', 'GET /api/v1/proposals?status=x', { auth: T.manager }],
  ['proposal', 'GET /api/v1/proposals/3?diff=1&content=1', { auth: T.writer }],
  ['proposal 낡음', 'GET /api/v1/proposals/4', { auth: T.manager }],
  ['proposal 남의 것', 'GET /api/v1/proposals/3', { auth: T.reader }],
  ['제안 권한 없음', 'POST /api/v1/proposals', { auth: T.reader, body: { title: 'x', changes: [] } }],
  ['제안 틀린 본문', 'POST /api/v1/proposals', { auth: T.writer, body: { title: 'x', changes: [{ path: 'a' }] } }],
  ['제안 틀린 경로', 'POST /api/v1/proposals', { auth: T.writer, body: { title: 'x', changes: [{ path: '/a', text: 'x', base: null }] } }],
  ['제안 JSON 아님', 'POST /api/v1/proposals', { auth: T.writer, body: '{', headers: { 'Content-Type': 'application/json' } }],
  ['제안 형식 틀림', 'POST /api/v1/proposals', { auth: T.writer, body: 'x', headers: { 'Content-Type': 'text/plain' } }],
  ['제안', 'POST /api/v1/proposals', { auth: T.writer, body: { title: '새 제안', changes: [{ path: 'docs/a.md', text: '# a\n', base: null }] } }],
  ['반영 권한 없음', 'POST /api/v1/proposals', { auth: T.writer, body: { title: 'x', apply: true, changes: [{ path: 'docs/b.md', text: 'b', base: null }] } }],
  ['반영 충돌', 'POST /api/v1/proposals', { auth: ADMIN, body: { title: 'x', apply: true, changes: [{ path: 'docs/authoring.md', text: 'b', base: ZERO }] } }],
  ['반영', 'POST /api/v1/proposals', { auth: ADMIN, body: { title: '반영', apply: true, changes: [{ path: 'docs/b.md', text: '# b\n', base: null }] } }],
  ['수락 권한 없음', 'POST /api/v1/proposals/3/accept', { auth: T.writer }],
  ['수락 충돌', 'POST /api/v1/proposals/4/accept', { auth: T.manager }],
  ['수락', 'POST /api/v1/proposals/3/accept', { auth: T.manager }],
  ['수락 다시', 'POST /api/v1/proposals/3/accept', { auth: T.manager }],
  ['거절', 'POST /api/v1/proposals/5/reject', { auth: T.manager, body: { note: '아니요' } }],
  ['거절 됨', 'POST /api/v1/proposals/6/reject', { auth: T.manager, body: { note: '아니요' } }],
  ['거절 없음', 'POST /api/v1/proposals/99/reject', { auth: T.manager }],
  ['폼', 'POST /api/v1/forms', { auth: T.reader, body: FORM }],
  ['폼 옛 CLI', 'POST /api/v1/forms', { body: FORM, headers: { 'X-Guideline-Client': '0.11.0' } }],
  ['폼 옛 모양', 'POST /api/v1/forms', { body: { ...FORM, formVersion: undefined } }],
  ['폼 틀린 본문', 'POST /api/v1/forms', { body: {} }],
  ['폼 결과 없음', 'GET /api/v1/forms/nope/result'],
  ['폼 결과', `GET /api/v1/forms/${T.form}/result`, { auth: T.reader }],
  ['cli/token 틀린 코드', 'POST /api/v1/cli/token', { body: { code: 'x', verifier: 'y' } }],
  ['tokens/self 관리자', 'DELETE /api/v1/tokens/self', { auth: ADMIN }],
  ['tokens/self', 'DELETE /api/v1/tokens/self', { auth: T.reader }],
  ['없는 주소', 'GET /api/v1/nope'],
];

const start = async t => {
  const dir = tmpDir('guideline-contract-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.copyFileSync(path.join(DIR, 'guideline.db'), path.join(dir, 'guideline.db'));
  // 0.33.1 의 파일을 옮긴 뒤에도 같은 답이 나오는지 본다.
  const db = await testDb(t, { account: false });
  assert.equal(await runCli(['migrate'], { DATABASE_URL: db.ownerUrl, GUIDELINE_DATA_DIR: dir }, { out: () => {}, err: console.error }), 0);
  let at = Date.parse('2026-11-01T02:00:00.000Z');
  await db.sql("INSERT INTO previous_admin_token (hash, created_at, expires_at) VALUES (encode(sha256(convert_to($1, 'UTF8')), 'hex'), now(), '2999-01-01')", [ADMIN]);
  return startApp(t, { config: testConfig(), db, now: () => new Date((at += 1000)) });
};

/** 답에서 시험마다 달라지는 것(폼의 이름, 버전)만 가린다. */
function plain(name, r) {
  const headers = Object.fromEntries(HEADERS.filter(h => r.headers[h] !== undefined).map(h => [h, r.headers[h]]));
  if (String(r.headers['content-type']).startsWith('application/gzip')) {
    delete headers['content-length'];
    return { status: r.status, headers, files: Object.fromEntries([...untarGz(r.body)].map(([p, c]) => [p, c.toString('base64')])) };
  }
  if (!String(r.headers['content-type']).startsWith('application/json')) return { status: r.status, headers, base64: r.body.toString('base64') };
  const body = r.text ? r.json() : null;
  if (name === 'health') {
    delete headers['content-length'];
    body.version = '<버전>';
    // 0.34.0 이 더한 것. CLI 는 이것을 보고 조직 주소를 쓴다.
    assert.equal(body.orgPaths, true);
    delete body.orgPaths;
  }
  if (name === '폼') Object.assign(body, { id: '<ID>', url: body.url.replace(/forms\/.*$/, 'forms/<ID>?k=<K>') });
  return { status: r.status, headers, body };
}

test('옛 API 주소의 답이 0.33.1 과 같다', async t => {
  const s = await start(t);
  const got = {};
  for (const [name, line, { auth, body, headers = {} } = {}] of CALLS) {
    const [method, address] = line.split(' ');
    const text = body === undefined || typeof body === 'string' ? body : JSON.stringify(body);
    const type = body !== undefined && typeof body !== 'string' ? { 'Content-Type': 'application/json' } : {};
    got[name] = plain(name, await s.req(address, { method, auth, body: text, headers: { ...type, ...headers } }));
  }
  if (process.env.UPDATE_CONTRACT) fs.writeFileSync(FILE, `${JSON.stringify(got, null, 1)}\n`);
  const want = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  assert.deepEqual(Object.keys(got), Object.keys(want));
  for (const name of Object.keys(want)) assert.deepEqual(got[name], want[name], name);
  // cli/logins 는 0.36 에서 생겼다. 그 전의 CLI 는 부르지 않는다(cli-login.test.js 가 본다).
  const api = s.app.router.list().filter(r => r.includes(' /api/v1/') && !r.includes('/orgs/') && r !== 'POST /api/v1/cli/logins');
  const called = CALLS.map(([, line]) => line.replace(/\?.*$/, ''));
  for (const r of api) {
    const re = new RegExp(`^${r.replace(/\*\w+/g, '.+').replace(/:\w+/g, '[^/]+')}$`);
    assert.ok(called.some(c => re.test(c)), `부르지 않은 주소: ${r}`);
  }
});
