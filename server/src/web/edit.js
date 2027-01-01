import { HttpError, readForm, readBody, redirect, sendJson, LIMITS } from '../http.js';
import { ConflictError, WriteError } from '../pg/repo/store.ts';
import { catalogSummary } from '../../../cli/src/summary.js';
import { overlayTree } from '../../../cli/src/tree.js';
import { isTextPath, writeProblems } from '../../../cli/src/store-paths.js';
import { unifiedDiff } from '../../../cli/src/diff.js';
import { authorOf } from '../api.js';
import { checkOrigin, requireAdminWeb } from './auth.js';
import { hrefFor, parentOf } from './layout.js';
import { tabOf, crumbsFor, hereHref, catalogAt } from './frame.js';
import { blockOf, LIST_HREF, PROTECTED_DOCS } from './blocks.js';
import { TEMPLATES, templatesFor } from './templates.js';
import { commit } from './save.js';
import { frameProps, sendUi } from './ui.js';
import { parentKey } from '../../../cli/src/blocks.js';
import { t } from '../../../cli/src/i18n.js';

// 브라우저는 textarea 의 줄바꿈을 CRLF 로 보낸다. 웹 저장이 파일 전체를 CRLF 로 바꾸지 않게 LF 로 맞춘다.
const lf = s => s.replace(/\r\n/g, '\n');
const nfc = s => s.normalize('NFC');
const metaOf = ctx => ({ author: authorOf(ctx), source: 'web' });

/**
 * 바뀐 내용을 얹었을 때의 경로·내용 문제와 목록 경고. warnings 는 이 파일의 블록에 걸린 것, others 는 이 변경으로 다른 블록에 새로 생기는 것이다.
 * 전부터 있던 다른 블록의 경고는 이 파일을 고쳐도 없어지지 않으므로 넣지 않는다.
 */
function preview(head, p, content) {
  const problems = writeProblems({ [p]: Buffer.from(content) }, head.hashes.keys());
  const before = catalogAt(head).summary;
  const after = catalogSummary(overlayTree(head.tree, { [p]: content }));
  // 고치다가 블록이 목록에서 빠지거나 새로 생길 수 있어 두 요약을 모두 본다.
  const blocks = q => [before, after].map(s => blockOf(q, s)).filter(Boolean).map(b => `${b.kind}/${b.name}`);
  const own = new Set(blocks(p));
  const known = before.warnings.map(w => `${w.path}\n${w.message}`);
  const warnings = [];
  const others = [];
  for (const w of after.warnings) {
    if (w.path === p || blocks(w.path).some(b => own.has(b))) {
      warnings.push(w);
      continue;
    }
    // 글자까지 같은 경고가 여럿일 수 있어 하나씩 지워 가며 센다.
    const i = known.indexOf(`${w.path}\n${w.message}`);
    if (i < 0) others.push(w);
    else known.splice(i, 1);
  }
  return { problems, warnings, others };
}

/**
 * 편집·새 파일 화면을 보낸다. templates 는 새 파일의 틀 링크다.
 * @param {{ title: string, tab: string | null, crumbs?: object[], templates?: object[], action: string, path: string, content: string, base: string, message?: string, cancel: string, isNew?: boolean,
 *   needMessage?: boolean, problems?: { path: string, message: string }[], warnings?: { path: string, message: string }[] | null, others?: { path: string, message: string }[], conflict?: string | null }} o
 */
function sendEdit(ctx, status, { title, tab, crumbs = [], templates = [], ...o }) {
  const note = x => ({ path: x.path ?? '', message: x.message });
  sendUi(ctx, status, {
    screen: 'edit', title,
    props: {
      frame: frameProps(ctx, tab), title, crumbs, templates, action: o.action, content: o.content, base: o.base, message: o.message ?? '', cancel: o.cancel, path: o.isNew ? o.path : null,
      problems: (o.problems ?? []).map(note), needMessage: Boolean(o.needMessage), warnings: o.warnings ? o.warnings.map(note) : null, others: (o.others ?? []).map(note), conflict: o.conflict ?? null,
    },
  });
}

function textOnly(p) {
  if (!isTextPath(p)) throw new HttpError(400, t('web.edit.textOnly'));
}

async function postEdit(ctx) {
  checkOrigin(ctx);
  const p = nfc(ctx.params.path);
  textOnly(p);
  const form = await readForm(ctx.req, LIMITS.form);
  const content = lf(form.get('content') ?? '');
  const message = (form.get('message') ?? '').trim();
  const baseField = form.get('base') ?? 'none';
  const again = (status, extra) => sendEdit(ctx, status, {
    title: t('web.edit.title', { path: p }),
    tab: tabOf(p, catalogAt(ctx.head).summary),
    crumbs: crumbsFor(p, catalogAt(ctx.head)),
    action: hrefFor('/edit/', p), path: p, content, base: baseField, message, cancel: hereHref(ctx.head, p), ...extra,
  });
  if (form.get('action') === 'preview') {
    again(200, preview(ctx.head, p, content));
    return;
  }
  if (!message) {
    again(400, { needMessage: true });
    return;
  }
  try {
    await commit(ctx, { ...metaOf(ctx), changes: { [p]: content }, base: { [p]: baseField === 'none' ? null : baseField }, message });
  } catch (e) {
    if (e instanceof ConflictError) {
      const current = ctx.head.read(p)?.toString('utf8') ?? '';
      again(409, { conflict: unifiedDiff(current, content, { aLabel: t('web.edit.now'), bLabel: t('web.edit.mine') }), base: ctx.head.hash(p) ?? 'none' });
      return;
    }
    if (e instanceof WriteError) {
      again(400, { problems: e.problems });
      return;
    }
    throw e;
  }
  redirect(ctx.res, hereHref(ctx.head, p));
}

function newPage(ctx) {
  const dir = nfc(ctx.url.searchParams.get('dir') ?? '').replace(/^\/+|\/+$/g, '');
  const names = templatesFor(dir);
  const asked = ctx.url.searchParams.get('template');
  const key = names.includes(asked) ? asked : 'empty';
  const tpl = TEMPLATES[key];
  const p = tpl.file ? (dir ? `${dir}/${tpl.file}` : tpl.file) : (dir ? `${dir}/` : '');
  sendEdit(ctx, 200, {
    title: t('web.newFile'),
    tab: tabOf(dir, catalogAt(ctx.head).summary),
    crumbs: crumbsFor(dir, catalogAt(ctx.head)),
    templates: names.map(k => ({ label: TEMPLATES[k].label, href: `/new?dir=${encodeURIComponent(dir)}&template=${k}`, on: k === key })),
    action: '/new', path: p, content: tpl.content, base: 'none', cancel: hereHref(ctx.head, dir), isNew: true,
  });
}

async function postNew(ctx) {
  checkOrigin(ctx);
  const form = await readForm(ctx.req, LIMITS.form);
  const p = nfc((form.get('path') ?? '').trim());
  const content = lf(form.get('content') ?? '');
  const message = (form.get('message') ?? '').trim();
  const again = (status, extra) => sendEdit(ctx, status, {
    title: t('web.newFile'),
    tab: tabOf(parentOf(p), catalogAt(ctx.head).summary),
    action: '/new', path: p, content, base: 'none', message, cancel: hereHref(ctx.head, parentOf(p)), isNew: true, ...extra,
  });
  if (form.get('action') === 'preview') {
    again(200, preview(ctx.head, p, content));
    return;
  }
  if (!message) {
    again(400, { needMessage: true });
    return;
  }
  try {
    await commit(ctx, { ...metaOf(ctx), changes: { [p]: content }, base: { [p]: null }, message });
  } catch (e) {
    if (e instanceof ConflictError) {
      again(409, { problems: [{ path: p, message: t('web.pathExists') }] });
      return;
    }
    if (e instanceof WriteError) {
      again(400, { problems: e.problems });
      return;
    }
    throw e;
  }
  redirect(ctx.res, hereHref(ctx.head, p));
}

/** 경로가 파일이면 [그 경로], 디렉터리면 그 아래 파일들. */
function filesUnder(hashes, p) {
  if (hashes.has(p)) return [p];
  return [...hashes.keys()].filter(q => q.startsWith(`${p}/`));
}

async function postDelete(ctx) {
  checkOrigin(ctx);
  const p = nfc(ctx.params.path).replace(/\/+$/, '');
  const form = await readForm(ctx.req);
  const message = (form.get('message') ?? '').trim();
  if (!message) throw new HttpError(400, t('web.needMessage'));
  const hashes = ctx.head.hashes;
  const targets = p ? filesUnder(hashes, p) : [];
  if (!targets.length) throw new HttpError(404, t('web.noPath'));
  if (targets.some(q => PROTECTED_DOCS.includes(q))) throw new HttpError(400, t('web.docs.protected'));
  const block = blockOf(p, catalogAt(ctx.head).summary);
  await commit(ctx, {
    ...metaOf(ctx), message,
    changes: Object.fromEntries(targets.map(q => [q, null])),
    base: Object.fromEntries(targets.map(q => [q, hashes.get(q)])),
  });
  // 블록 전체를 지웠으면 그 탭 목록으로(하위 스택이면 남은 부모 상세로), 아니면 남은 상위(블록 상세나 설정)로.
  const whole = block && block.rel === '';
  const up = whole && block.kind === 'stack' ? parentKey(`rules/${block.name}`) : null;
  redirect(ctx.res, up ? hereHref(ctx.head, up) : whole ? LIST_HREF[block.kind] : hereHref(ctx.head, parentOf(p)));
}

async function postRename(ctx) {
  checkOrigin(ctx);
  const form = await readForm(ctx.req);
  const from = nfc((form.get('from') ?? '').trim()).replace(/\/+$/, '');
  const to = nfc((form.get('to') ?? '').trim()).replace(/\/+$/, '');
  const message = (form.get('message') ?? '').trim();
  if (!message) throw new HttpError(400, t('web.needMessage'));
  if (!from || !to || from === to) throw new HttpError(400, t('web.rename.same'));
  if (to.startsWith(`${from}/`)) throw new HttpError(400, t('web.rename.intoSelf'));
  if (PROTECTED_DOCS.includes(from) || PROTECTED_DOCS.some(d => d.startsWith(`${from}/`))) throw new HttpError(400, t('web.docs.protected'));
  const hashes = ctx.head.hashes;
  const moved = filesUnder(hashes, from).map(q => [q, to + q.slice(from.length)]);
  if (!moved.length) throw new HttpError(404, t('web.noPath'));
  if (filesUnder(hashes, to).length) throw new HttpError(409, t('web.rename.taken', { path: to }));
  const changes = {};
  const base = {};
  for (const [a, b] of moved) {
    changes[a] = null;
    changes[b] = ctx.head.read(a);
    base[a] = hashes.get(a);
    base[b] = null;
  }
  await commit(ctx, { ...metaOf(ctx), message, changes, base });
  redirect(ctx.res, hereHref(ctx.head, to));
}

/** 브라우저 JS 가 부른다. 응답은 언제나 JSON 이다. */
async function putUpload(ctx) {
  const json = (status, body) => sendJson(ctx.res, status, body);
  if (ctx.auth?.kind !== 'admin') {
    json(401, { error: t('web.loginNeeded') });
    return;
  }
  try {
    checkOrigin(ctx);
    const p = nfc(ctx.params.path);
    const header = ctx.req.headers['x-base-hash'];
    const base = !header || header === 'none' ? null : String(header);
    let message = '';
    try {
      message = decodeURIComponent(String(ctx.req.headers['x-message'] ?? '')).trim();
    } catch {
      message = '';
    }
    if (!message) {
      json(400, { error: t('web.needMessage') });
      return;
    }
    const content = await readBody(ctx.req, LIMITS.form);
    const revision = await commit(ctx, { ...metaOf(ctx), message, changes: { [p]: content }, base: { [p]: base } });
    json(200, { revision });
  } catch (e) {
    if (e instanceof ConflictError) json(409, { error: t('web.upload.conflict') });
    else if (e instanceof WriteError) json(400, { error: e.message });
    else if (e instanceof HttpError) json(e.status, { error: e.message });
    else throw e;
  }
}

/** 편집, 새 파일, 삭제, 이름 바꾸기, 올리기를 등록한다. */
export function registerEdit(router) {
  router.add('GET', '/edit/*path', ctx => {
    if (!requireAdminWeb(ctx)) return;
    const p = nfc(ctx.params.path);
    textOnly(p);
    const content = ctx.head.read(p);
    if (content === null) throw new HttpError(404, t('web.edit.noFile'));
    sendEdit(ctx, 200, {
      title: t('web.edit.title', { path: p }),
      tab: tabOf(p, catalogAt(ctx.head).summary),
      crumbs: crumbsFor(p, catalogAt(ctx.head)),
      action: hrefFor('/edit/', p), path: p, content: content.toString('utf8'), base: ctx.head.hash(p), cancel: hereHref(ctx.head, p),
    });
  });
  router.add('POST', '/edit/*path', async ctx => {
    if (requireAdminWeb(ctx)) await postEdit(ctx);
  });
  router.add('GET', '/new', ctx => {
    if (requireAdminWeb(ctx)) newPage(ctx);
  });
  router.add('POST', '/new', async ctx => {
    if (requireAdminWeb(ctx)) await postNew(ctx);
  });
  router.add('POST', '/delete/*path', async ctx => {
    if (requireAdminWeb(ctx)) await postDelete(ctx);
  });
  router.add('POST', '/rename', async ctx => {
    if (requireAdminWeb(ctx)) await postRename(ctx);
  });
  router.add('PUT', '/upload/*path', putUpload);
}
