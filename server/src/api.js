import { HttpError, sendJson, sendBody } from './http.js';
import { isOrgPath, sendPage } from './shape.ts';
import { SCHEMA_VERSION } from './sqlite-file/schema.js';
import { catalogSummary } from '../../cli/src/summary.js';
import { isTextPath } from '../../cli/src/store-paths.js';
import { unifiedDiff } from '../../cli/src/diff.js';
import { packageVersion } from '../../cli/src/paths.js';
import { t } from '../../cli/src/i18n.js';

const ADMIN = 'admin';
/** 서버가 스스로 넣은 씨앗의 이름(seed.js). */
const SYSTEM = 'system';

/** 토큰(또는 관리자 세션)이 없으면 401. */
export function requireToken(ctx) {
  if (!ctx.auth) throw new HttpError(401, t(ctx.expiredToken ? 'api.tokenExpired' : 'api.tokenNeeded'), { 'WWW-Authenticate': 'Bearer' });
}

/**
 * 지침 읽기. 공개한 서버면 누구나, 아니면 토큰(또는 관리자 세션)이 있어야 한다.
 * 공개여도 틀린·폐기한 토큰을 보내면 401 이다(조용히 익명으로 받지 않아서 CLI 가 토큰을 확인할 수 있다).
 */
export function requireRead(ctx) {
  if (ctx.badToken || !ctx.publicRead) requireToken(ctx);
}

/** 원본을 바로 바꾸고 제안을 수락·거절할 수 있는가: 로그인한 관리자, 0.35 까지의 관리자 토큰, admin 범위 발급 토큰. */
export const canManage = auth => auth?.kind === 'admin' || (auth?.kind === 'token' && auth.scope === 'admin');

/** canManage 가 아니면 401·403. */
export function requireManage(ctx) {
  requireToken(ctx);
  if (!canManage(ctx.auth)) throw new HttpError(403, t('api.adminOnly'));
}

/**
 * 보는 쪽에 맞춘 리비전. 로그인하지 않았으면 누가 저장했는지(토큰의 이름과 번호, 계정의 이름)를 뺀다. 공개한 서버의 로그인 이름을 남이 모으지 못하게 한다.
 * @template {{ author: string, tokenId?: number | null }} R
 * @param {{ auth: object | null }} ctx
 * @param {R} row
 */
export function visibleRevision(ctx, row) {
  if (ctx.auth) return row;
  const { tokenId, ...rest } = row;
  return { ...rest, author: (tokenId ?? null) !== null ? 'token' : row.author === SYSTEM ? SYSTEM : ADMIN };
}

/** 리비전과 제안에 적는 이름. 로그인한 계정의 이름이고, 0.35 까지의 관리자 토큰이면 그때처럼 `admin` 이다. */
export const authorOf = ctx => ctx.auth?.user?.username ?? ctx.auth?.name ?? ADMIN;

/** 관리자가 아니면 401·403. */
export function requireAdmin(ctx) {
  requireToken(ctx);
  if (ctx.auth.kind !== 'admin') throw new HttpError(403, t('api.adminOnly'));
}

/**
 * ?rev= 를 읽는다. 없으면 최신(저장소가 비었으면 0).
 * @param {string | null | undefined} value
 * @param {number} head
 */
export function parseRev(value, head) {
  if (value === null || value === undefined || value === '') return head;
  if (!/^\d+$/.test(value)) throw new HttpError(404, t('api.noRevision'));
  const rev = Number(value);
  if (rev < 1 || rev > head) throw new HttpError(404, t('api.noRevision'));
  return rev;
}

/** 파일 응답의 Content-Type. */
export function contentType(p) {
  const lower = p.toLowerCase();
  if (lower.endsWith('.md')) return 'text/markdown; charset=utf-8';
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
  if (isTextPath(p)) return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

function intParam(value, { def, min, max, name }) {
  if (value === null || value === '') return def;
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
    throw new HttpError(400, t('api.badInt', { name, min, max }));
  }
  return Number(value);
}

/** 두 스냅숏 사이에서 바뀐 파일 하나의 줄 차이. 텍스트가 아니면 null. */
function changeDiff(from, to, change) {
  if (!isTextPath(change.path)) return null;
  const before = from.read(change.path)?.toString('utf8') ?? '';
  const after = to.read(change.path)?.toString('utf8') ?? '';
  return unifiedDiff(before, after, { aLabel: `r${from.rev}`, bLabel: `r${to.rev}` });
}

/** /api/v1 를 등록한다. */
export function registerApi({ home, orgRoute }) {
  /** ?rev= 의 스냅숏. */
  const asked = ctx => ctx.org.snapshot(parseRev(ctx.url.searchParams.get('rev'), ctx.head.rev));

  home.add('GET', '/api/v1/health', ctx => sendJson(ctx.res, 200, {
    ok: true, version: packageVersion(), schema: SCHEMA_VERSION, api: 2, revision: ctx.head.rev, publicRead: ctx.publicRead, orgPaths: true,
  }));

  // 보낸 토큰이 무엇인가. CLI 가 범위를 보고 propose 를 바로 반영할지 정한다. 공개 서버여도 토큰이 있어야 한다.
  home.add('GET', '/api/v1/whoami', ctx => {
    requireToken(ctx);
    const a = ctx.auth;
    sendJson(ctx.res, 200, a.kind === 'admin' ? { kind: 'admin', name: a.user?.username ?? null, scope: 'admin' } : { kind: 'token', name: a.name, scope: a.scope });
  });

  orgRoute('GET', 'catalog', async ctx => {
    requireRead(ctx);
    const s = await asked(ctx);
    sendJson(ctx.res, 200, { revision: s.rev, ...catalogSummary(s.tree) });
  });

  orgRoute('GET', 'tree', async ctx => {
    requireRead(ctx);
    const s = await asked(ctx);
    const prefix = ctx.url.searchParams.get('prefix') ?? '';
    sendJson(ctx.res, 200, { revision: s.rev, files: s.list().filter(f => f.path.startsWith(prefix)) });
  });

  orgRoute('GET', 'files/*path', async ctx => {
    requireRead(ctx);
    const s = await asked(ctx);
    const p = ctx.params.path.normalize('NFC');
    const content = s.read(p);
    if (content === null) throw new HttpError(404, t('api.noFile'));
    sendBody(ctx.res, 200, content, contentType(p), { 'X-Guideline-Revision': String(s.rev), ETag: `"${s.hash(p)}"` });
  });

  orgRoute('GET', 'revisions', async ctx => {
    requireRead(ctx);
    const revisions = async page => (await ctx.org.store.revisions(page)).map(r => visibleRevision(ctx, r));
    if (isOrgPath(ctx.url)) return sendPage(ctx, revisions);
    const sp = ctx.url.searchParams;
    const limit = intParam(sp.get('limit'), { def: 50, min: 1, max: 200, name: 'limit' });
    const before = intParam(sp.get('before'), { def: undefined, min: 1, max: Number.MAX_SAFE_INTEGER, name: 'before' });
    sendJson(ctx.res, 200, { revisions: await revisions({ before, limit }) });
  });

  orgRoute('GET', 'revisions/:id', async ctx => {
    requireRead(ctx);
    const id = /^\d+$/.test(ctx.params.id) ? Number(ctx.params.id) : 0;
    const info = await ctx.org.store.revision(id);
    if (!info) throw new HttpError(404, t('api.noRevision'));
    const withDiff = ctx.url.searchParams.get('diff') === '1';
    let changes = await ctx.org.store.changes(id);
    if (withDiff) {
      const from = await ctx.org.snapshot(id - 1);
      const to = await ctx.org.snapshot(id);
      changes = changes.map(c => ({ ...c, diff: changeDiff(from, to, c) }));
    }
    sendJson(ctx.res, 200, { ...visibleRevision(ctx, info), changes });
  });
}
