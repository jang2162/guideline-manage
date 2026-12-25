import { HttpError, sendJson, readJson, readBody, LIMITS } from './http.js';
import { isOrgPath, sendPage } from './shape.ts';
import { requireToken, requireManage, canManage } from './api.js';
import { readableText, proposalDiff } from './pg/repo/proposals.ts';
import { t } from '../../cli/src/i18n.js';

const HASH = /^[0-9a-f]{64}$/;
const STATUSES = ['pending', 'accepted', 'rejected'];
const isObj = v => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 본문의 changes 를 { path, content, base } 로 바꾼다. */
function parseChanges(list) {
  if (!Array.isArray(list)) throw new HttpError(400, t('proposal.changesArray'));
  return list.map((c, i) => {
    if (!isObj(c) || typeof c.path !== 'string') throw new HttpError(400, t('proposal.noPath', { i }));
    const kinds = ['text', 'base64', 'delete'].filter(k => c[k] !== undefined);
    if (kinds.length !== 1) throw new HttpError(400, t('proposal.oneOf', { i }));
    if (!Object.hasOwn(c, 'base') || !(c.base === null || (typeof c.base === 'string' && HASH.test(c.base)))) {
      throw new HttpError(400, t('proposal.badBase', { i }));
    }
    let content;
    if (kinds[0] === 'delete') {
      if (c.delete !== true) throw new HttpError(400, t('proposal.badDelete', { i }));
      content = null;
    } else if (kinds[0] === 'text') {
      if (typeof c.text !== 'string') throw new HttpError(400, t('proposal.badText', { i }));
      content = Buffer.from(c.text, 'utf8');
    } else {
      if (typeof c.base64 !== 'string') throw new HttpError(400, t('proposal.badBase64', { i }));
      content = Buffer.from(c.base64, 'base64');
    }
    return { path: c.path, content, base: c.base };
  });
}

const optString = (body, k) => {
  if (body[k] === undefined || body[k] === null) return null;
  if (typeof body[k] !== 'string') throw new HttpError(400, t('proposal.notString', { name: k }));
  return body[k];
};

// API 의 차이 라벨은 언어에 묶이지 않게 고정한다(리비전 API 의 r<N> 처럼).
const DIFF_LABELS = { aLabel: 'base', bLabel: 'proposal' };

/** 올릴 때와 같은 형식의 내용: 텍스트면 text, 아니면 base64, 지움이면 delete. */
function contentOf(c) {
  if (c.content === null) return { delete: true };
  const text = readableText(c.content);
  return text === null ? { base64: c.content.toString('base64') } : { text };
}

/**
 * API 응답의 제안 하나. 대기 중이면 지금 원본에 얹어 본 Outdated 여부를 담는다.
 * diff 면 change 마다 기준 대비 차이(바이너리면 null)를, content 면 제안 내용을 붙인다.
 */
export async function proposalView(ctx, p, { diff = false, content = false } = {}) {
  const pl = p.status === 'pending' ? await ctx.org.proposals.plan(p.changes) : null;
  const bases = diff ? await ctx.org.store.contentsByHash(p.changes.map(c => c.base).filter(Boolean)) : null;
  return {
    id: p.id, title: p.title, description: p.description, project: p.project, author: p.author, status: p.status,
    createdAt: p.createdAt, decidedAt: p.decidedAt, note: p.note, revision: p.revisionId,
    outdated: pl ? pl.conflicts.length > 0 : false,
    conflicts: pl ? pl.conflicts : [],
    changes: p.changes.map(c => ({
      path: c.path, kind: c.content === null ? 'delete' : c.base === null ? 'add' : 'modify', base: c.base,
      ...(diff ? { diff: proposalDiff(bases, c, DIFF_LABELS) } : {}),
      ...(content ? contentOf(c) : {}),
    })),
    url: new URL(`/proposals/${p.id}`, ctx.config.publicUrl).href,
  };
}

/** /api/v1/proposals 를 등록한다. */
export function registerProposalsApi({ orgRoute }) {
  orgRoute('POST', 'proposals', async ctx => {
    requireToken(ctx);
    const manage = canManage(ctx.auth);
    const env = ctx.auth.kind === 'admin';
    if (!manage && ctx.auth.scope !== 'propose') throw new HttpError(403, t('proposal.denied'));
    const body = await readJson(ctx.req, LIMITS.proposal);
    if (!isObj(body)) throw new HttpError(400, t('proposal.bodyObject'));
    const apply = body.apply === true;
    if (apply && !manage) throw new HttpError(403, t('proposal.applyAdmin'));
    const r = await ctx.org.proposals.submit({
      title: body.title,
      description: optString(body, 'description') ?? '',
      project: optString(body, 'project'),
      tokenId: env ? null : ctx.auth.id,
      author: env ? 'admin' : ctx.auth.name,
      changes: parseChanges(body.changes),
    }, { apply });
    sendJson(ctx.res, 201, { ...r, url: new URL(`/proposals/${r.id}`, ctx.config.publicUrl).href });
  });

  orgRoute('GET', 'proposals', async ctx => {
    requireToken(ctx);
    const status = ctx.url.searchParams.get('status');
    if (status !== null && !STATUSES.includes(status)) throw new HttpError(400, t('proposal.badStatus', { list: STATUSES.join(', ') }));
    const tokenId = canManage(ctx.auth) ? null : ctx.auth.id;
    if (isOrgPath(ctx.url)) return sendPage(ctx, page => ctx.org.proposals.list({ status, tokenId, ...page }));
    sendJson(ctx.res, 200, { proposals: await ctx.org.proposals.list({ status, tokenId }) });
  });

  orgRoute('GET', 'proposals/:id', async ctx => {
    requireToken(ctx);
    const p = /^\d+$/.test(ctx.params.id) ? await ctx.org.proposals.get(Number(ctx.params.id)) : null;
    if (!p || (!canManage(ctx.auth) && p.tokenId !== ctx.auth.id)) throw new HttpError(404, t('proposal.notFound'));
    const sp = ctx.url.searchParams;
    sendJson(ctx.res, 200, await proposalView(ctx, p, { diff: sp.get('diff') === '1', content: sp.get('content') === '1' }));
  });

  const idOf = ctx => {
    if (!/^\d+$/.test(ctx.params.id)) throw new HttpError(404, t('proposal.notFound'));
    return Number(ctx.params.id);
  };

  orgRoute('POST', 'proposals/:id/accept', async ctx => {
    requireManage(ctx);
    const id = idOf(ctx);
    const revision = await ctx.org.proposals.accept(id);
    sendJson(ctx.res, 200, { id, status: 'accepted', revision });
  });

  // 본문은 없어도 된다. 있으면 { note } 인 JSON 이다.
  orgRoute('POST', 'proposals/:id/reject', async ctx => {
    requireManage(ctx);
    const id = idOf(ctx);
    const buf = await readBody(ctx.req);
    let body = {};
    if (buf.length) {
      try {
        body = JSON.parse(buf.toString('utf8'));
      } catch {
        throw new HttpError(400, t('http.badJson'));
      }
      if (!isObj(body)) throw new HttpError(400, t('proposal.bodyObject'));
    }
    await ctx.org.proposals.reject(id, optString(body, 'note') ?? '');
    sendJson(ctx.res, 200, { id, status: 'rejected' });
  });
}
