// 목록 화면의 블록 추가: 스택·스킬·서브에이전트·MCP 를 바로 목록에 뜨는 최소 파일까지 한 리비전으로 만든다.
// 하위 스택은 부모 상세의 링크(/add?kind=stack&parent=<경로>)로 들어와 rules/<부모>/<이름>/ 에 만든다.
// 카탈로그 규칙은 그대로다. README 만 있는 스택이나 server.json 없는 MCP 는 목록에서 빠지므로 첫 지침 파일·server.json 틀을 함께 만든다.
import { HttpError, readForm, redirect } from '../http.js';
import { WriteError } from '../store.js';
import { checkOrigin, requireAdminWeb } from './auth.js';
import { html } from './layout.js';
import { sendView, catalogAt } from './frame.js';
import { blockHref, blockDir, namesOf, TAB } from './blocks.js';
import { TEMPLATES } from './templates.js';
import { frameProps, sendUi } from './ui.js';
import { t, template } from '../../../cli/src/i18n.js';
import { setFrontmatterValue, categoriesValue } from '../../../cli/src/frontmatter.js';

const KINDS = ['stack', 'skill', 'agent', 'mcp'];
export const NAME = /^[a-z][a-z0-9-]{0,63}$/;
export const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** frontmatter 의 name 줄과 첫 # 제목의 <…> 자리표시를 이름으로 채운다. */
function fillName(text, name) {
  return text.replace(/^name: .*$/m, `name: ${name}`).replace(/^(# [^\n]*?)<[^>\n]+>/m, `$1${name}`);
}

/** 표시 이름과 분류를 frontmatter 에 넣는다. frontmatter 가 없으면 만든다. */
function withMeta(text, { label = '', categories = [], requires = [] }) {
  let out = categories.length ? setFrontmatterValue(text, 'categories', categoriesValue(categories), { raw: true }) : text;
  if (requires.length) out = setFrontmatterValue(out, 'requires', categoriesValue(requires), { raw: true });
  return label ? setFrontmatterValue(out, 'label', label) : out;
}

/**
 * 블록 하나를 이루는 처음 파일들.
 * @returns {Record<string, string>} 저장 경로 → 내용
 */
export function blockStarter(kind, name, meta) {
  if (kind === 'stack') {
    // 하위 스택(`부모/이름`)의 제목은 마지막 조각.
    return {
      [`rules/${name}/README.md`]: withMeta(fillName(template('new-file/readme.md'), name.slice(name.lastIndexOf('/') + 1)), meta),
      [`rules/${name}/00-general.md`]: TEMPLATES.always.content,
    };
  }
  if (kind === 'skill') return { [`skills/${name}/SKILL.md`]: withMeta(fillName(template('new-file/skill.md'), name), meta) };
  if (kind === 'agent') return { [`agents/${name}.md`]: withMeta(fillName(template('new-file/agent.md'), name), meta) };
  return {
    [`mcp/${name}/README.md`]: withMeta(fillName(template('new-file/mcp.md'), name), meta),
    [`mcp/${name}/server.json`]: template('new-file/server.json'),
  };
}

/** 하위 스택을 더할 부모. 스택이 아니거나 비면 ''. 카탈로그에 없는 부모는 404. */
function addParent(ctx, kind, raw) {
  const parent = kind === 'stack' ? (raw ?? '').normalize('NFC').trim() : '';
  if (parent && !namesOf(catalogAt(ctx.store).summary, 'stack').includes(parent)) throw new HttpError(404, t('web.noStack'));
  return parent;
}

function addForm(ctx, kind, { status = 200, error = null, values = {}, parent = '' } = {}) {
  const title = parent ? t('web.add.childTitle', { parent }) : t('web.add.title', { kind: t(`web.add.kind.${kind}`) });
  const crumbs = parent ? [{ label: t('web.tab.stacks'), href: '/' }, { label: parent, href: blockHref('stack', parent) }] : [];
  if (ctx.ui) {
    const v = k => values[k] ?? '';
    sendUi(ctx, status, {
      screen: 'add', title,
      props: { frame: frameProps(ctx, TAB[kind]), title, crumbs, kind, parent, error, values: { name: v('name'), domain: v('domain'), label: v('label'), categories: v('categories'), requires: v('requires') } },
    });
    return;
  }
  sendView(ctx, status, {
    title, crumbs,
    tab: TAB[kind],
    body: html`${error ? html`<p class="error">${error}</p>` : ''}
<form method="post" action="/add" class="stack">
<input type="hidden" name="kind" value="${kind}">
${parent ? html`<input type="hidden" name="parent" value="${parent}"><p class="meta">${t('web.add.parent', { parent })}</p>` : ''}
<label>${t('web.add.name')} <input name="name" value="${values.name ?? ''}" required pattern="[a-z][a-z0-9\\-]{0,63}"></label>
${kind === 'stack' ? html`<label>${t('web.add.domain')} <input name="domain" value="${values.domain ?? ''}" placeholder="gitlab.example.com"></label>` : ''}
<label>${t('web.add.label')} <input name="label" value="${values.label ?? ''}"></label>
<label>${t('web.add.categories')} <input name="categories" value="${values.categories ?? ''}"></label>
<label>${t('web.add.requires')} <input name="requires" value="${values.requires ?? ''}"></label>
<button>${t('web.add.submit')}</button>
</form>`,
  });
}

/** /add 화면과 처리를 등록한다. 관리자만. */
export function registerAdd(router) {
  router.add('GET', '/add', ctx => {
    if (!requireAdminWeb(ctx)) return;
    const kind = ctx.url.searchParams.get('kind') ?? '';
    if (!KINDS.includes(kind)) throw new HttpError(404, t('web.noBlock'));
    addForm(ctx, kind, { parent: addParent(ctx, kind, ctx.url.searchParams.get('parent')) });
  });
  router.add('POST', '/add', async ctx => {
    if (!requireAdminWeb(ctx)) return;
    checkOrigin(ctx);
    const form = await readForm(ctx.req);
    const kind = form.get('kind') ?? '';
    if (!KINDS.includes(kind)) throw new HttpError(404, t('web.noBlock'));
    const parent = addParent(ctx, kind, form.get('parent'));
    const values = { name: (form.get('name') ?? '').trim(), domain: (form.get('domain') ?? '').trim(), categories: (form.get('categories') ?? '').trim(), label: (form.get('label') ?? '').trim(), requires: (form.get('requires') ?? '').trim() };
    const fail = error => addForm(ctx, kind, { status: 400, error, values, parent });
    if (!NAME.test(values.name)) return fail(t('web.add.badName'));
    if (kind === 'stack' && values.domain && !DOMAIN.test(values.domain)) return fail(t('web.add.badDomain'));
    // 이름 검사는 마지막 조각에. 하위 스택은 부모 경로 아래에 둔다.
    const piece = kind === 'stack' && values.domain ? `${values.name}__${values.domain}` : values.name;
    const name = parent ? `${parent}/${piece}` : piece;
    const categories = values.categories.split(',').map(c => c.trim()).filter(Boolean);
    const requires = [...new Set(values.requires.split(',').map(c => c.trim()).filter(Boolean))];
    const files = blockStarter(kind, name, { label: values.label, categories, requires });
    const prefix = kind === 'agent' ? null : `${blockDir(kind, name)}/`;
    const taken = [...ctx.store.headHashes().keys()].some(p => (prefix ? p.startsWith(prefix) : p in files));
    if (taken) return fail(t('web.add.exists'));
    try {
      ctx.store.commit({
        author: 'admin', source: 'web', message: t('web.add.message', { name }),
        changes: files, base: Object.fromEntries(Object.keys(files).map(p => [p, null])),
      });
    } catch (e) {
      if (e instanceof WriteError) return fail(e.problems.map(x => x.message).join('\n'));
      throw e;
    }
    redirect(ctx.res, blockHref(kind, name));
  });
}
