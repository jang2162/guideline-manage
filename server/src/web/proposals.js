import { HttpError, readForm, redirect } from '../http.js';
import { checkOrigin, requireAdminWeb } from './auth.js';
import { pageOf, PAGE_SIZE } from './layout.js';
import { catalogAt } from './frame.js';
import { groupChanges, changeGroups, diffCounts, pickCurrent } from './change-tree.js';
import { frameProps, sendUi } from './ui.js';
import { unifiedDiff } from '../../../cli/src/diff.js';
import { sha256 } from '../pg/values.ts';
import { readableText, proposalDiff } from '../pg/repo/proposals.ts';
import { overlayTree } from '../../../cli/src/tree.js';
import { t } from '../../../cli/src/i18n.js';
import { markOurs, markTheirs } from '../../../cli/src/merge3.js';

const STATUS_LABEL = {
  get pending() { return t('web.proposal.pending'); },
  get accepted() { return t('web.proposal.accepted'); },
  get rejected() { return t('web.proposal.rejected'); },
};
const KIND_LABEL = {
  get add() { return t('change.add'); },
  get modify() { return t('change.modify'); },
  get delete() { return t('change.delete'); },
};
const lf = s => s.replace(/\r\n/g, '\n');
const ui = (ctx, screen, title, props) => sendUi(ctx, 200, { screen, title, props: { frame: frameProps(ctx, null, 'proposals'), ...props } });
const kindOf = c => (c.content === null ? 'delete' : c.base === null ? 'add' : 'modify');

async function proposalOf(ctx) {
  const p = /^\d+$/.test(ctx.params.id) ? await ctx.org.proposals.get(Number(ctx.params.id)) : null;
  if (!p) throw new HttpError(404, t('proposal.notFound'));
  return p;
}

async function listPage(ctx) {
  const status = ctx.url.searchParams.get('status') ?? 'pending';
  const page = pageOf(ctx.url);
  const fetched = await ctx.org.proposals.list({ status: status === 'all' ? null : status in STATUS_LABEL ? status : 'pending', limit: PAGE_SIZE + 1, offset: (page - 1) * PAGE_SIZE });
  const rows = fetched.slice(0, PAGE_SIZE);
  const filter = (key, label) => ({ label, href: `/proposals?status=${key}`, on: key === status });
  ui(ctx, 'proposals', t('web.nav.proposals'), {
    filters: [...Object.keys(STATUS_LABEL).map(k => filter(k, STATUS_LABEL[k])), filter('all', t('web.proposal.all'))],
    rows: rows.map(r => ({ id: r.id, title: r.title, project: r.project ?? '', author: r.author, status: STATUS_LABEL[r.status], at: r.createdAt, files: r.changeCount })),
    pager: { page, hasNext: fetched.length > PAGE_SIZE, base: `/proposals?status=${encodeURIComponent(status)}&page=` },
  });
}

/** 고른 파일 하나: 기준 대비 제안 차이, 원본이 바뀌었으면 합친 결과나 충돌. */
async function changeData(ctx, p, c, f, diff) {
  let revertsTo = null;
  if (c.content !== null) {
    const h = sha256(c.content);
    const was = await ctx.org.store.lastRevisionWithHash(c.path, h);
    if (was !== null && ctx.head.hashes.get(c.path) !== h) revertsTo = was;
  }
  let merged = null;
  if (f?.headChanged && f.result === 'merged') {
    const head = readableText(ctx.head.read(c.path) ?? Buffer.alloc(0)) ?? '';
    merged = unifiedDiff(head, f.content.toString('utf8'), { aLabel: t('web.proposal.currentSource'), bLabel: t('web.proposal.mergedLabel') });
  }
  return {
    path: c.path, kind: KIND_LABEL[kindOf(c)], diff,
    binary: t('web.proposal.binary', { what: c.content === null ? t('web.change.delete') : t('web.bytes', { n: c.content.length }) }),
    revertsTo, merged, conflict: f?.result === 'conflict' ? t('web.proposal.conflict', { reason: f.reason }) : null, same: f?.result === 'same',
    edit: c.content !== null && readableText(c.content) !== null ? `/proposals/${p.id}/edit?path=${encodeURIComponent(c.path)}` : null,
  };
}

/** 제안 상세: 위에 전체 수락·거절, 왼쪽에 파일 트리, 가운데에 고른 파일 하나와 그 파일의 편집·빼기. */
async function detailPage(ctx, p) {
  const pl = p.status === 'pending' ? await ctx.org.proposals.plan(p.changes) : null;
  const byPath = new Map((pl?.files ?? []).map(f => [f.path, f]));
  const blocked = pl ? pl.conflicts.length > 0 : true;
  const bases = await ctx.org.store.contentsByHash(p.changes.map(c => c.base).filter(Boolean));
  // 기준 대비 차이 텍스트. 바이너리면 null.
  const diffs = new Map(p.changes.map(c => [c.path, proposalDiff(bases, c, { aLabel: t('web.proposal.base'), bLabel: t('diff.proposal') })]));
  const counts = new Map([...diffs].map(([path, d]) => [path, d === null ? null : diffCounts(d)]));
  const conflicts = new Set((pl?.files ?? []).filter(f => f.result === 'conflict').map(f => f.path));
  const total = [...counts.values()].reduce((a, n) => ({ add: a.add + (n?.add ?? 0), del: a.del + (n?.del ?? 0) }), { add: 0, del: 0 });
  // 제안이 더하는 스택·하위 스택도 묶을 수 있게 head 에 변경을 얹은 트리를 넘긴다.
  const after = overlayTree(ctx.head.tree, Object.fromEntries(p.changes.map(c => [c.path, c.content])));
  const groups = groupChanges(p.changes.map(c => c.path), catalogAt(ctx.head).summary, [after]);
  const current = pickCurrent(groups, (ctx.url.searchParams.get('file') ?? '').normalize('NFC'), conflicts);
  const found = p.changes.find(x => x.path === current);
  const c = found ? await changeData(ctx, p, found, byPath.get(found.path), diffs.get(found.path)) : null;
  const title = t('web.proposal.titleNo', { id: p.id });
  const h1 = t('web.proposal.titleFull', { id: p.id, title: p.title });
  const crumbs = [{ label: t('web.nav.proposals'), href: '/proposals' }];
  const hrefOf = q => `/proposals/${p.id}?file=${encodeURIComponent(q)}`;
  const meta = [STATUS_LABEL[p.status], p.author, p.project].filter(Boolean).join(' · ');
  ui(ctx, 'proposal', title, {
    id: p.id, title: h1, crumbs, meta, at: p.createdAt, revision: p.revisionId ?? null, summary: t('web.change.summary', { n: p.changes.length, add: total.add, del: total.del }), description: p.description ?? '',
    rejectedNote: p.status === 'rejected' && p.note ? t('web.proposal.rejectedNote', { note: p.note }) : null, outdated: Boolean(pl?.conflicts.length), pending: p.status === 'pending', canAccept: !blocked,
    groups: changeGroups(groups, current, hrefOf, counts, conflicts), change: c,
  });
}

async function editPage(ctx, p, path) {
  const c = p.changes.find(x => x.path === path);
  if (!c || c.content === null) throw new HttpError(404, t('web.proposal.notEditable'));
  const [f] = (await ctx.org.proposals.plan([c])).files;
  const text = f.result === 'merged' ? f.content.toString('utf8') : f.result === 'conflict' && f.conflictText ? f.conflictText : readableText(c.content);
  if (text === null) throw new HttpError(400, t('web.proposal.binaryNoEdit'));
  const title = t('web.proposal.editTitle', { id: p.id });
  const h1 = t('web.proposal.editPath', { path });
  const crumbs = [{ label: t('web.nav.proposals'), href: '/proposals' }, { label: `#${p.id}`, href: `/proposals/${p.id}` }];
  const hint = t('web.proposal.editHint', { ours: markOurs(), theirs: markTheirs() });
  ui(ctx, 'proposalEdit', title, { id: p.id, title: h1, crumbs, path, content: text, hint });
}

/** /proposals 화면을 등록한다. 모두 관리자 세션. */
export function registerProposals(router) {
  router.add('GET', '/proposals', async ctx => {
    if (requireAdminWeb(ctx)) await listPage(ctx);
  });
  router.add('GET', '/proposals/:id', async ctx => {
    if (requireAdminWeb(ctx)) await detailPage(ctx, await proposalOf(ctx));
  });
  router.add('GET', '/proposals/:id/edit', async ctx => {
    if (requireAdminWeb(ctx)) await editPage(ctx, await proposalOf(ctx), (ctx.url.searchParams.get('path') ?? '').normalize('NFC'));
  });
  router.add('POST', '/proposals/:id/accept', async ctx => {
    if (!requireAdminWeb(ctx)) return;
    checkOrigin(ctx);
    await readForm(ctx.req);
    const p = await proposalOf(ctx);
    await ctx.org.proposals.accept(p.id);
    redirect(ctx.res, `/proposals/${p.id}`);
  });
  router.add('POST', '/proposals/:id/reject', async ctx => {
    if (!requireAdminWeb(ctx)) return;
    checkOrigin(ctx);
    const form = await readForm(ctx.req);
    const p = await proposalOf(ctx);
    await ctx.org.proposals.reject(p.id, (form.get('note') ?? '').trim());
    redirect(ctx.res, `/proposals/${p.id}`);
  });
  router.add('POST', '/proposals/:id/edit', async ctx => {
    if (!requireAdminWeb(ctx)) return;
    checkOrigin(ctx);
    const form = await readForm(ctx.req, 4 * 1024 * 1024);
    const p = await proposalOf(ctx);
    const path = (form.get('path') ?? '').normalize('NFC');
    await ctx.org.proposals.setChange(p.id, path, Buffer.from(lf(form.get('content') ?? '')));
    redirect(ctx.res, `/proposals/${p.id}?file=${encodeURIComponent(path)}`);
  });
  router.add('POST', '/proposals/:id/drop', async ctx => {
    if (!requireAdminWeb(ctx)) return;
    checkOrigin(ctx);
    const form = await readForm(ctx.req);
    const p = await proposalOf(ctx);
    await ctx.org.proposals.dropChange(p.id, (form.get('path') ?? '').normalize('NFC'));
    redirect(ctx.res, `/proposals/${p.id}`);
  });
}
