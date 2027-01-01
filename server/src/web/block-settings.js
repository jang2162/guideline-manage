// 블록 설정 페이지: 블록 하나의 표시 이름·분류, 파일 추가, 이름 바꾸기·삭제. 관리자만 연다.
// 이름 바꾸기는 frontmatter 의 name: 줄도 같이 고쳐, 웹으로 바꾼 블록이 목록에서 빠지지 않게 한다.
// 하위 스택은 이름의 마지막 조각만 바꾼다. 부모 옮기기는 웹에서 하지 않는다(guideline source + propose --from).
// 스택을 옮기거나 지우면 그 폴더 아래 자손 스택도 함께 옮겨지거나 지워진다.
import { HttpError, readForm, redirect } from '../http.js';
import { WriteError, ConflictError } from '../pg/repo/store.ts';
import { authorOf } from '../api.js';
import { checkOrigin, requireAdminWeb } from './auth.js';
import { catalogAt, labelOf, hereHref } from './frame.js';
import { KINDS, TAB, LIST_HREF, namesOf, blockDir, blockHref, metaFile, settingsHref, blockOfKey, keyOfBlock, descendantStacks } from './blocks.js';
import { NAME, DOMAIN } from './add.js';
import { frontmatter, setFrontmatterValue, categoriesValue, readQuoted } from '../../../cli/src/frontmatter.js';
import { parseCategories } from '../../../cli/src/categories.js';
import { splitStackName } from '../../../cli/src/stack-name.js';
import { isWithin, parentKey } from '../../../cli/src/blocks.js';
import { commit } from './save.js';
import { frameProps, sendUi } from './ui.js';
import { t } from '../../../cli/src/i18n.js';

const metaOf = ctx => ({ author: authorOf(ctx), source: 'web' });

/** 하위 스택 경로를 부모 경로와 마지막 조각으로 가른다. 최상위·스택 아닌 블록은 부모가 ''. */
function splitPath(name) {
  const i = name.lastIndexOf('/');
  return { parent: i === -1 ? '' : name.slice(0, i), piece: name.slice(i + 1) };
}

/** 블록의 저장 파일들(서브에이전트는 파일 하나). 스택은 자손 스택 파일까지. */
function filesOf(hashes, kind, name) {
  if (kind === 'agent') return hashes.has(metaFile(kind, name)) ? [metaFile(kind, name)] : [];
  const prefix = `${blockDir(kind, name)}/`;
  return [...hashes.keys()].filter(p => p.startsWith(prefix));
}

function blockOrThrow(ctx) {
  const kind = ctx.params.kind;
  const name = ctx.params.name.normalize('NFC');
  if (!KINDS.includes(kind)) throw new HttpError(404, t('web.noBlock'));
  if (!namesOf(catalogAt(ctx.head).summary, kind).includes(name)) throw new HttpError(404, t('web.noBlock'));
  return { kind, name };
}

function settingsPage(ctx, { kind, name }, { status = 200, error = null } = {}) {
  const metaPath = metaFile(kind, name);
  const fm = frontmatter(ctx.head.read(metaPath)?.toString('utf8') ?? '') ?? {};
  const label = fm.label ? (readQuoted(fm.label) ?? fm.label) : '';
  const cats = fm.categories ? (parseCategories(fm.categories).categories ?? []).join(', ') : '';
  const needs = fm.requires ? (parseCategories(fm.requires).categories ?? []).join(', ') : '';
  const when = kind === 'stack' && fm.when ? (readQuoted(fm.when.trim()) ?? fm.when.trim()) : '';
  const dir = blockDir(kind, name);
  // 도구·도메인은 마지막 조각에서 가른다. 부모가 도메인 스택이어도 이름 칸은 자기 조각만.
  const { tool, domain } = splitStackName(splitPath(name).piece);
  const summary = catalogAt(ctx.head).summary;
  const kids = kind === 'stack' ? descendantStacks(summary, name).length : 0;
  const deleteConfirm = kids
    ? t('web.blockSettings.confirmDeleteChildren', { path: dir, n: kids })
    : t('web.confirmDeleteDir', { path: kind === 'agent' ? metaFile(kind, name) : dir });
  const hashes = Object.fromEntries(filesOf(ctx.head.hashes, kind, name).filter(p => !p.slice(dir.length + 1).includes('/')).map(p => [p.slice(dir.length + 1), ctx.head.hash(p)]));
  const kindLabel = t(`web.add.kind.${kind}`);
  const title = t('web.blockSettings.title', { kind: kindLabel, name });
  const h1 = t('web.blockSettings.title', { kind: kindLabel, name: labelOf(summary, kind, name) ?? name });
  const crumbs = [{ label: kindLabel, href: LIST_HREF[kind] }, { label: name, href: blockHref(kind, name) }];
  const renameAsk = kids ? t('web.blockSettings.confirmRenameChildren', { name, n: kids }) : null;
  sendUi(ctx, status, {
    screen: 'settings', title,
    props: {
      frame: frameProps(ctx, TAB[kind]), title: h1, crumbs, error, isStack: kind === 'stack', values: { label, categories: cats, requires: needs, when },
      files: kind === 'agent' ? null : { dir, hashes, newFile: `/new?dir=${encodeURIComponent(dir)}` },
      rename: { name: kind === 'stack' ? tool : name, domain: domain ?? '', ask: renameAsk }, deleteAsk: deleteConfirm,
    },
  });
}

/** 표시 이름·분류를 frontmatter 파일에 쓴다. 파일이 없으면(README 없는 MCP 등) 만든다. */
async function saveMeta(ctx, { kind, name }, form, message) {
  const p = metaFile(kind, name);
  const before = ctx.head.read(p);
  const cats = (form.get('categories') ?? '').split(',').map(c => c.trim()).filter(Boolean);
  let text = before?.toString('utf8') ?? '';
  text = setFrontmatterValue(text, 'label', (form.get('label') ?? '').trim() || null);
  text = setFrontmatterValue(text, 'categories', cats.length ? categoriesValue([...new Set(cats)]) : null, { raw: true });
  const needs = [...new Set((form.get('requires') ?? '').split(',').map(c => c.trim()).filter(Boolean))];
  text = setFrontmatterValue(text, 'requires', needs.length ? categoriesValue(needs) : null, { raw: true });
  // 스택의 when 은 README frontmatter 한 줄. 줄바꿈은 빈칸 하나로 합친다.
  if (kind === 'stack' && form.has('when')) {
    const when = (form.get('when') ?? '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
    text = setFrontmatterValue(text, 'when', when || null);
  }
  if (before !== null && text === before.toString('utf8')) return settingsHref(kind, name);
  await commit(ctx, { ...metaOf(ctx), message, changes: { [p]: text }, base: { [p]: ctx.head.hashes.get(p) ?? null } });
  return settingsHref(kind, name);
}

/** 블록을 새 이름으로 옮긴다. 스킬 SKILL.md 와 서브에이전트 파일의 name: 줄도 새 이름으로. */
async function rename(ctx, { kind, name }, form, message) {
  const base = (form.get('name') ?? '').trim();
  const domain = kind === 'stack' ? (form.get('domain') ?? '').trim() : '';
  if (!NAME.test(base)) throw new HttpError(400, t('web.add.badName'));
  if (domain && !DOMAIN.test(domain)) throw new HttpError(400, t('web.add.badDomain'));
  const piece = domain ? `${base}__${domain}` : base;
  const { parent } = splitPath(name);
  const to = kind === 'stack' && parent ? `${parent}/${piece}` : piece;
  if (to === name) return settingsHref(kind, name);
  const hashes = ctx.head.hashes;
  if (filesOf(hashes, kind, to).length) throw new HttpError(409, t('web.add.exists'));
  const from = kind === 'agent' ? metaFile(kind, name) : `${blockDir(kind, name)}/`;
  const dest = kind === 'agent' ? metaFile(kind, to) : `${blockDir(kind, to)}/`;
  const changes = {};
  const baseHashes = {};
  for (const p of filesOf(hashes, kind, name)) {
    const q = dest + p.slice(from.length);
    let content = ctx.head.read(p);
    if ((kind === 'agent' || kind === 'skill') && q === metaFile(kind, to)) {
      const text = content.toString('utf8');
      if (frontmatter(text)?.name !== undefined) content = setFrontmatterValue(text, 'name', to);
    }
    changes[p] = null;
    changes[q] = content;
    baseHashes[p] = hashes.get(p);
    baseHashes[q] = null;
  }
  // 다른 블록의 requires 가 옛 키나 그 자손 키(rules/old/child)를 가리키면 같은 리비전에서 새 키로 고친다.
  // requires 를 가진 블록 자신이 옮겨진 자손이면 옮긴 자리의 파일을 고친다.
  const oldKey = keyOfBlock(kind, name);
  const newKey = keyOfBlock(kind, to);
  const moved = key => (isWithin(key, oldKey) ? newKey + key.slice(oldKey.length) : key);
  for (const [key, list] of Object.entries(catalogAt(ctx.head).summary.requires ?? {})) {
    if (!list.some(u => isWithin(u, oldKey))) continue;
    const b = blockOfKey(moved(key));
    const file = metaFile(b.kind, b.name);
    const before = Object.hasOwn(changes, file) ? changes[file] : ctx.head.read(file);
    if (before === null) continue;
    changes[file] = setFrontmatterValue(before.toString('utf8'), 'requires', categoriesValue(list.map(moved)), { raw: true });
    if (!Object.hasOwn(baseHashes, file)) baseHashes[file] = hashes.get(file) ?? null;
  }
  await commit(ctx, { ...metaOf(ctx), message, changes, base: baseHashes });
  return settingsHref(kind, to);
}

async function remove(ctx, { kind, name }, message) {
  const hashes = ctx.head.hashes;
  const files = filesOf(hashes, kind, name);
  await commit(ctx, {
    ...metaOf(ctx), message,
    changes: Object.fromEntries(files.map(p => [p, null])),
    base: Object.fromEntries(files.map(p => [p, hashes.get(p)])),
  });
  // 하위 스택을 지웠으면 남은 부모 화면으로. 자기 파일 없는 묶음 부모는 마지막 자식이 사라지면 스택이 아니게 되므로
  // 지금 저장소 기준으로 화면을 고른다(edit.js 의 삭제와 같다. 화면이 없으면 홈).
  const up = kind === 'stack' ? parentKey(keyOfBlock(kind, name)) : null;
  return up ? hereHref(ctx.head, up) : LIST_HREF[kind];
}

const ACTIONS = { meta: saveMeta, rename, delete: (ctx, b, form, message) => remove(ctx, b, message) };

/** /settings/<종류>/<이름>(하위 스택은 /settings/stack/<부모>/<이름>) 을 등록한다. 관리자만. */
export function registerBlockSettings(router) {
  // 하위 스택 이름은 경로라 나머지 전부(*name)로 받는다.
  router.add('GET', '/settings/:kind/*name', ctx => {
    if (requireAdminWeb(ctx)) settingsPage(ctx, blockOrThrow(ctx));
  });
  router.add('POST', '/settings/:kind/*name', async ctx => {
    if (!requireAdminWeb(ctx)) return;
    checkOrigin(ctx);
    const block = blockOrThrow(ctx);
    const form = await readForm(ctx.req);
    const action = ACTIONS[form.get('action') ?? ''];
    if (!action) throw new HttpError(400, t('web.blockSettings.badAction'));
    const message = (form.get('message') ?? '').trim();
    if (!message) throw new HttpError(400, t('web.needMessage'));
    try {
      redirect(ctx.res, await action(ctx, block, form, message));
    } catch (e) {
      if (e instanceof WriteError || e instanceof ConflictError) {
        settingsPage(ctx, block, { status: e instanceof ConflictError ? 409 : 400, error: e.message });
        return;
      }
      throw e;
    }
  });
}
