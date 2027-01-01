import { HttpError, readForm, redirect } from '../http.js';
import { authorOf, visibleRevision } from '../api.js';
import { isTextPath } from '../../../cli/src/store-paths.js';
import { unifiedDiff } from '../../../cli/src/diff.js';
import { checkOrigin, requireAdminWeb, requireReadWeb, isAdmin } from './auth.js';
import { hrefFor, pageOf, PAGE_SIZE } from './layout.js';
import { hereHref, catalogAt } from './frame.js';
import { groupChanges, changeGroups, diffCounts, pickCurrent } from './change-tree.js';
import { frameProps, sendUi } from './ui.js';
import { t } from '../../../cli/src/i18n.js';

const SOURCE = {
  get import() { return t('web.source.import'); },
  get web() { return t('web.source.web'); },
  get revert() { return t('web.source.revert'); },
  get proposal() { return t('web.source.proposal'); },
  get seed() { return t('web.source.seed'); },
};
const KIND = {
  get add() { return t('change.add'); },
  get modify() { return t('web.change.modify'); },
  get delete() { return t('web.change.delete'); },
};

const text = buf => (buf === null ? '' : buf.toString('utf8'));
const size = buf => (buf === null ? t('web.none') : t('web.bytes', { n: buf.length }));

const sendHistory = (ctx, screen, title, props) => sendUi(ctx, 200, { screen, title, props: { frame: frameProps(ctx, null, 'history'), ...props } });

/** 이력 표의 데이터. note 는 전체 이력이면 파일 수, 파일 이력이면 지운 리비전의 표시다. */
const revisionProps = (ctx, rows, note) => rows.map(r => visibleRevision(ctx, r)).map(r => ({ id: r.id, at: r.createdAt, author: r.author, source: SOURCE[r.source] ?? r.source, message: r.message, note: note(r) }));

function parseId(value) {
  return /^\d+$/.test(value ?? '') ? Number(value) : 0;
}

/** 한 쪽의 행과 다음 쪽이 있는지. 한 행을 더 가져와 본다. */
async function onePage(fetch, page) {
  const rows = await fetch({ limit: PAGE_SIZE + 1, offset: (page - 1) * PAGE_SIZE });
  return { rows: rows.slice(0, PAGE_SIZE), hasNext: rows.length > PAGE_SIZE };
}

async function historyPage(ctx) {
  const page = pageOf(ctx.url);
  const { rows, hasNext } = await onePage(o => ctx.org.store.revisions(o), page);
  sendHistory(ctx, 'history', t('web.nav.history'), { title: t('web.nav.history'), rows: revisionProps(ctx, rows, r => String(r.files)), pager: { page, hasNext, base: '/history?page=' }, file: null });
}

async function fileHistoryPage(ctx) {
  const p = ctx.params.path.normalize('NFC');
  const page = pageOf(ctx.url);
  const { rows, hasNext } = await onePage(o => ctx.org.store.fileHistory(p, o), page);
  if (!rows.length && page === 1) throw new HttpError(404, t('web.noHistory'));
  const title = t('web.historyOf', { path: p });
  // 현재와 내용이 같은 버전은 복원해도 바뀌는 것이 없다.
  const now = ctx.head.hash(p) ?? null;
  sendHistory(ctx, 'history', title, {
    title, rows: revisionProps(ctx, rows, r => (r.hash === null ? t('web.change.delete') : '')), pager: { page, hasNext, base: `${hrefFor('/history/', p)}?page=` },
    file: { path: p, view: hereHref(ctx.head, p), restorable: isAdmin(ctx) ? rows.filter(r => r.hash !== now).map(r => r.id) : [] },
  });
}

/** 두 스냅숏 사이에서 파일 하나의 차이 텍스트(바이너리면 null). */
function changeDiff(before, after, path) {
  if (!isTextPath(path)) return null;
  return unifiedDiff(text(before.read(path)), text(after.read(path)), { aLabel: `r${before.rev}`, bLabel: `r${after.rev}` });
}

/** 리비전 상세: 왼쪽에 바뀐 파일 트리, 가운데에 고른 파일 하나. */
async function revisionPage(ctx) {
  const id = parseId(ctx.params.id);
  const found = await ctx.org.store.revision(id);
  if (!found) throw new HttpError(404, t('api.noRevision'));
  const info = visibleRevision(ctx, found);
  const changes = await ctx.org.store.changes(id);
  const before = await ctx.org.snapshot(id - 1);
  const after = await ctx.org.snapshot(id);
  const diffs = new Map(changes.map(c => [c.path, changeDiff(before, after, c.path)]));
  const counts = new Map([...diffs].map(([p, d]) => [p, d === null ? null : diffCounts(d)]));
  const total = [...counts.values()].reduce((a, c) => ({ add: a.add + (c?.add ?? 0), del: a.del + (c?.del ?? 0) }), { add: 0, del: 0 });
  // 이 리비전이 지우거나 더한 스택도 묶을 수 있게 이 리비전과 직전 리비전의 트리를 넘긴다.
  const groups = groupChanges(changes.map(c => c.path), catalogAt(ctx.head).summary, [after.tree, before.tree]);
  const current = pickCurrent(groups, (ctx.url.searchParams.get('file') ?? '').normalize('NFC'));
  const c = changes.find(x => x.path === current);
  const fileHref = p => `/r/${id}?file=${encodeURIComponent(p)}`;
  const href = c ? hereHref(ctx.head, c.path) : '/';
  sendHistory(ctx, 'revision', `r${id}`, {
    id, message: info.message, canRevert: isAdmin(ctx), groups: changeGroups(groups, current, fileHref, counts),
    at: info.createdAt, meta: `${info.author} · ${SOURCE[info.source] ?? info.source} · ${t('web.change.summary', { n: changes.length, add: total.add, del: total.del })}`,
    change: c ? {
      kind: KIND[c.kind], path: c.path, href: href === '/' ? null : href, history: hrefFor('/history/', c.path), diff: diffs.get(c.path),
      binary: diffs.get(c.path) === null ? t('web.binaryChange', { from: size(before.read(c.path)), to: size(after.read(c.path)) }) : '',
    } : null,
  });
}

async function postRevert(ctx) {
  checkOrigin(ctx);
  const form = await readForm(ctx.req);
  const kind = form.get('kind');
  if (kind !== 'file' && kind !== 'revision') throw new HttpError(400, t('web.badRevertTarget'));
  const rev = parseId(form.get('rev'));
  if (!await ctx.org.store.revision(rev)) throw new HttpError(404, t('api.noRevision'));
  const confirmed = form.get('confirmed') === '1';
  const message = (form.get('message') ?? '').trim() || undefined;
  const confirm = (title, props) => sendHistory(ctx, 'revert', title, { title, deletes: null, diff: null, binary: null, plan: [], later: [], form: null, ...props });
  const nothing = () => confirm(t('web.revert'), {});

  if (kind === 'file') {
    const p = (form.get('path') ?? '').normalize('NFC');
    if (!p) throw new HttpError(400, t('web.noPathGiven'));
    if (confirmed) {
      const id = await ctx.org.store.revertFile(p, rev, { author: authorOf(ctx), message });
      if (id === null) nothing();
      else redirect(ctx.res, `/r/${id}`);
      return;
    }
    const target = (await ctx.org.snapshot(rev)).read(p);
    const current = ctx.head.read(p);
    const title = t('store.revertFile', { path: p, rev });
    const isText = isTextPath(p);
    confirm(title, {
      deletes: target === null ? t('web.revertDeletes', { rev }) : null, form: { hidden: { kind, path: p, rev }, message: title, restore: true },
      diff: isText ? unifiedDiff(text(current), text(target), { aLabel: t('web.edit.now'), bLabel: `r${rev}` }) : null,
      binary: isText ? null : t('web.binaryChange', { from: size(current), to: size(target) }),
    });
    return;
  }

  if (confirmed) {
    const id = await ctx.org.store.revertRevision(rev, { author: authorOf(ctx), message });
    if (id === null) nothing();
    else redirect(ctx.res, `/r/${id}`);
    return;
  }
  const plan = await ctx.org.store.revertPlan(rev);
  const title = t('store.revertRevision', { rev });
  confirm(title, {
    plan: Object.entries(plan.changes).map(([p, c]) => ({ path: p, to: c === null ? t('web.revertPlanDelete') : t('web.revertPlanTo', { rev: rev - 1 }) })),
    later: plan.laterTouched, form: { hidden: { kind, rev }, message: title },
  });
}

/** 이력, 리비전, 되돌리기를 등록한다. 보기는 requireReadWeb, 되돌리기는 관리자만. */
export function registerHistory(router) {
  router.add('GET', '/history', async ctx => {
    if (requireReadWeb(ctx)) await historyPage(ctx);
  });
  router.add('GET', '/history/*path', async ctx => {
    if (requireReadWeb(ctx)) await fileHistoryPage(ctx);
  });
  router.add('GET', '/r/:id', async ctx => {
    if (requireReadWeb(ctx)) await revisionPage(ctx);
  });
  router.add('POST', '/revert', async ctx => {
    if (requireAdminWeb(ctx)) await postRevert(ctx);
  });
}
