import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError, sendBody, redirect } from '../http.js';
import { tarGz } from '../tar.js';
import { contentType } from '../api.js';
import { fileCategories } from '../../../cli/src/catalog.js';
import { isTextPath } from '../../../cli/src/store-paths.js';
import { isAdmin, requireReadWeb, loginHref } from './auth.js';
import { html, raw, esc, hrefFor, blockLabel } from './layout.js';
import { catalogAt, blockList, blockSideItems, sendView, labelOf } from './frame.js';
import { renderMarkdown, splitFrontmatter } from './markdown.js';
import { t, template } from '../../../cli/src/i18n.js';
import { marker } from '../../../cli/src/markers.js';
import { viewHref, blockHref, blockOf, blockFiles, blockDir, namesOf, settingsHref, PROTECTED_DOCS, TAB, LIST_HREF, blockOfKey, keyOfBlock } from './blocks.js';
import { ancestorKeys } from '../../../cli/src/blocks.js';
import { prefersText } from './negotiate.js';
import { frameProps, sendUi } from './ui.js';

const STATIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../static');
const STATIC_FILES = {
  'app.css': { file: path.join(STATIC_DIR, 'app.css'), type: 'text/css; charset=utf-8' },
  'app.js': { file: path.join(STATIC_DIR, 'app.js'), type: 'text/javascript; charset=utf-8' },
  // app.js 가 불러오는 글자판의 판정.
  'keys.js': { file: path.join(STATIC_DIR, 'keys.js'), type: 'text/javascript; charset=utf-8' },
  'forms.js': { file: path.join(STATIC_DIR, 'forms.js'), type: 'text/javascript; charset=utf-8' },
  // 폼의 칸 보드(왼쪽 선택하지 않은 것 · 오른쪽 고정·기본).
  'board.js': { file: path.join(STATIC_DIR, 'board.js'), type: 'text/javascript; charset=utf-8' },
  'favicon.svg': { file: path.join(STATIC_DIR, 'favicon.svg'), type: 'image/svg+xml' },
  // SVG 파비콘을 못 읽는 브라우저용. favicon.svg 를 32px 로 그린 것이다.
  'favicon-32.png': { file: path.join(STATIC_DIR, 'favicon-32.png'), type: 'image/png' },
  // app-icon-square.svg 를 180px 로 그린 것이다(모서리는 OS 가 깎는다).
  'apple-touch-icon.png': { file: path.join(STATIC_DIR, 'apple-touch-icon.png'), type: 'image/png' },
  'logo-light.svg': { file: path.join(STATIC_DIR, 'logo-light.svg'), type: 'image/svg+xml' },
  'logo-dark.svg': { file: path.join(STATIC_DIR, 'logo-dark.svg'), type: 'image/svg+xml' },
  // 폼 화면이 서버와 같은 선택 규칙을 쓴다.
  'selection.js': { file: path.resolve(STATIC_DIR, '../../cli/src/selection.js'), type: 'text/javascript; charset=utf-8' },
  // selection.js 가 불러오는 블록 키 규칙.
  'blocks.js': { file: path.resolve(STATIC_DIR, '../../cli/src/blocks.js'), type: 'text/javascript; charset=utf-8' },
};

const chips = list => (list?.length ? list.map(c => html`<span class="tag">${c}</span>`) : '');
const loadChip = load => (load === null ? html`<span class="k warn">${t('web.warning')}</span>` : html`<span class="${load === 'always' ? 'k' : 'k ref'}">${load}</span>`);
const warnCount = (s, prefix) => s.warnings.filter(w => w.path.startsWith(prefix)).length;
/** 스택 자신의 경고. 자손 스택 안의 경고는 그 하위 스택의 것이라 뺀다. */
const ownWarnings = (s, name) => s.warnings.filter(w => {
  const b = blockOf(w.path, s);
  return b?.kind === 'stack' && b.name === name;
});
/** 바로 아래 하위 스택, 이름순. */
const childrenOf = (s, name) => s.stacks.filter(x => x.parent === name);

/** 마크다운 문서 블록. raw 에는 렌더러가 이스케이프를 끝낸 결과만 넣는다. 상대 링크는 블록 상세·설정 주소로 푼다. */
const docHtml = (ctx, text, p) => {
  const { summary } = catalogAt(ctx.store);
  const head = ctx.store.headHashes();
  return renderMarkdown(text, { path: p, hrefOf: q => viewHref(q, summary, x => head.has(x)) });
};
const docBlock = (ctx, text, p) => html`<div class="doc">
${raw(docHtml(ctx, text, p))}
</div>`;

/** 파일·디렉터리 화면 아래의 이름 바꾸기·삭제 폼. 처리는 edit.js 가 한다. */
export function manageForms(p, kind) {
  const confirm = kind === 'dir' ? t('web.confirmDeleteDir', { path: p }) : t('web.confirmDelete', { path: p });
  return html`<details class="manage"><summary>${kind === 'dir' ? t('web.manageBlock') : t('web.manage')}</summary>
<form method="post" action="/rename" class="stack">
<input type="hidden" name="from" value="${p}">
<label>${t('web.newPath')} <input name="to" value="${p}" required></label>
<label>${t('web.message')} <input name="message" required></label>
<button>${t('web.rename')}</button>
</form>
<form method="post" action="${hrefFor('/delete/', p)}" class="stack" data-confirm="${confirm}">
<label>${t('web.message')} <input name="message" required></label>
<button class="danger">${t('web.delete')}</button>
</form></details>`;
}

function stackCard(st, cat) {
  const s = cat.summary;
  const count = load => st.files.filter(f => f.load === load).length;
  const warns = ownWarnings(s, st.name).length;
  const kids = childrenOf(s, st.name).length;
  const { intro } = cat.stacks.get(st.name);
  return html`<a class="card" href="${blockHref('stack', st.name)}">
<span class="card-t"><b>${blockLabel(st.name, labelOf(s, 'stack', st.name))}</b><span class="n">${t('web.count', { n: st.files.length })}</span></span>
${intro ? html`<p class="card-d">${intro}</p>` : ''}
<span class="card-m">${count('always') ? html`<span class="k">always ${count('always')}</span>` : ''}${count('reference') ? html`<span class="k ref">reference ${count('reference')}</span>` : ''}${chips(s.categories[`rules/${st.name}`])}${st.setup ? html`<span class="badge setup">${t('web.setupDoc')}</span>` : ''}${kids ? html`<span class="badge">${t('web.childStacks.count', { n: kids })}</span>` : ''}${warns ? html`<span class="badge warn">${t('web.warnings', { n: warns })}</span>` : ''}</span>
</a>`;
}

/** 루트 응답에 다는 Link 헤더. HTML 의 <link rel="alternate"> 와 같은 것을 헤더로. */
const LLMS_LINK = '</llms.txt>; rel="alternate"; type="text/markdown"';

/** llms.txt 본문. /llms.txt 와 글을 원하는 루트 요청이 같이 쓴다. */
function sendLlms(ctx, headers = {}) {
  const text = template('llms.txt', { SERVER: ctx.config.publicUrl.origin });
  sendBody(ctx.res, 200, Buffer.from(text), 'text/plain; charset=utf-8', { 'Cache-Control': 'no-cache', ...headers });
}

/** 스택 목록에 보일 스택. 분류로 거르지 않으면 최상위만, 거르면 맞는 하위 스택도. */
function shownStacks(s, want) {
  return s.stacks.filter(st => (want ? (s.categories[`rules/${st.name}`] ?? []).includes(want)
    || st.files.some(f => fileCategories(s.categories, f.path).includes(want)) : !st.parent));
}

const addLink = (ctx, kind) => (isAdmin(ctx) ? { href: `/add?kind=${kind}`, label: t(`web.add.${kind}`) } : null);

/** 스택 목록(React). */
function sendHome(ctx, headers) {
  const head = ctx.store.headRevision();
  const props = { frame: frameProps(ctx, 'stacks'), title: t('web.tab.stacks'), add: addLink(ctx, 'stack'), stats: null, categories: [], category: null, cards: [], empty: t('web.empty') };
  if (head > 0) {
    const cat = catalogAt(ctx.store);
    const s = cat.summary;
    const count = (st, load) => st.files.filter(f => f.load === load).length;
    props.category = ctx.url.searchParams.get('cat') || null;
    props.categories = [...new Set(Object.values(s.categories).flat())].sort();
    props.empty = t('web.noStacksInCategory');
    props.stats = { stacks: s.stacks.length, files: s.stacks.reduce((n, st) => n + st.files.length, 0), skills: s.skills.length, mcp: s.mcp.length, head };
    props.cards = shownStacks(s, props.category).map(st => ({
      name: st.name, label: labelOf(s, 'stack', st.name), href: blockHref('stack', st.name), desc: cat.stacks.get(st.name).intro, meta: t('web.count', { n: st.files.length }),
      always: count(st, 'always'), reference: count(st, 'reference'), categories: s.categories[`rules/${st.name}`] ?? [],
      setup: Boolean(st.setup), children: childrenOf(s, st.name).length, warnings: ownWarnings(s, st.name).length,
    }));
  }
  sendUi(ctx, 200, { screen: 'blockList', title: t('web.side.list'), props, headers });
}

function homePage(ctx, headers = {}) {
  if (ctx.ui) {
    sendHome(ctx, headers);
    return;
  }
  const head = ctx.store.headRevision();
  if (head === 0) {
    sendView(ctx, 200, {
      title: t('web.side.list'),
      h1: t('web.tab.stacks'),
      tab: 'stacks',
      body: html`<p>${t('web.empty')}</p>${isAdmin(ctx) ? html`<div class="grid">${addCard('stack')}</div>` : ''}`,
    }, headers);
    return;
  }
  const cat = catalogAt(ctx.store);
  const s = cat.summary;
  const want = ctx.url.searchParams.get('cat');
  const all = [...new Set(Object.values(s.categories).flat())].sort();
  // 카드는 최상위 스택만 둔다. 하위 스택은 부모 상세의 「하위 스택」 목록에 있다. 분류로 거를 때는 맞는 하위 스택도 카드로 보인다.
  const stacks = shownStacks(s, want);
  const fileCount = s.stacks.reduce((n, st) => n + st.files.length, 0);
  const chip = (label, href, on) => html`<a class="${on ? 'chip on' : 'chip'}" href="${href}">${label}</a>`;
  sendView(ctx, 200, {
    title: t('web.side.list'),
    h1: t('web.tab.stacks'),
    tab: 'stacks',
    body: html`<p class="stats"><span><b>${s.stacks.length}</b> ${t('web.stats.stacks')}</span><span><b>${fileCount}</b> ${t('web.stats.files')}</span><span><b>${s.skills.length}</b> ${t('web.stats.skills')}</span><span><b>${s.mcp.length}</b> MCP</span><span>${t('web.stats.latest')} <a href="/r/${head}">r${head}</a></span></p>
${all.length ? html`<nav class="chips" aria-label="${t('web.categories')}">${chip(t('web.all'), '/', !want)}${all.map(c => html` ${chip(c, `/?cat=${encodeURIComponent(c)}`, c === want)}`)}</nav>` : ''}
${stacks.length || isAdmin(ctx) ? html`<div class="grid">
${stacks.map(st => stackCard(st, cat))}
${isAdmin(ctx) ? addCard('stack') : ''}
</div>` : ''}
${!stacks.length ? html`<p class="meta">${t('web.noStacksInCategory')}</p>` : ''}`,
  }, headers);
}

const KIND_OF_TAB = { skills: 'skill', agents: 'agent', mcp: 'mcp' };

/** 목록 마지막의 블록 추가 카드(관리자). */
const addCard = kind => html`<a class="card add" href="${`/add?kind=${kind}`}"><span class="card-t"><b>${t(`web.add.${kind}`)}</b></span></a>`;

const TAB_PAGES = {
  skills: {
    get title() { return t('web.tab.skills'); },
    list: cat => cat.skills.map(x => ({
      name: x.name,
      href: blockHref('skill', x.name),
      desc: x.description,
      meta: t('web.count', { n: x.entries.length }),
      cats: cat.summary.categories[`skills/${x.name}`],
      warn: warnCount(cat.summary, `skills/${x.name}/`),
    })),
  },
  agents: {
    get title() { return t('web.tab.agents'); },
    list: cat => cat.agents.map(x => ({
      name: x.name,
      href: blockHref('agent', x.name),
      desc: x.description,
      meta: '',
      cats: cat.summary.categories[`agents/${x.name}.md`],
      warn: warnCount(cat.summary, `agents/${x.name}.md`),
    })),
  },
  mcp: {
    title: 'MCP',
    list: cat => cat.mcp.map(x => ({
      name: x.name,
      href: blockHref('mcp', x.name),
      desc: x.intro,
      meta: x.build ? t('list.mcpBuild') : x.envVars.length ? t('list.mcpEnv', { vars: x.envVars.join(', ') }) : '',
      cats: cat.summary.categories[`mcp/${x.name}`],
      warn: warnCount(cat.summary, `mcp/${x.name}/`),
    })),
  },
};

function tabPage(ctx, tab) {
  const def = TAB_PAGES[tab];
  const cat = catalogAt(ctx.store);
  const items = def.list(cat);
  if (ctx.ui) {
    const kind = KIND_OF_TAB[tab];
    sendUi(ctx, 200, {
      screen: 'blockList', title: def.title,
      props: {
        frame: frameProps(ctx, tab), title: def.title, add: addLink(ctx, kind), stats: null, categories: [], category: null, empty: t('web.noneYet'),
        cards: items.map(({ cats, warn, ...x }) => ({ ...x, label: labelOf(cat.summary, kind, x.name), categories: cats ?? [], warnings: warn })),
      },
    });
    return;
  }
  sendView(ctx, 200, {
    title: def.title,
    tab,
    body: items.length || isAdmin(ctx) ? html`<div class="grid">
${items.map(x => html`<a class="card" href="${x.href}">
<span class="card-t"><b>${blockLabel(x.name, labelOf(cat.summary, KIND_OF_TAB[tab], x.name))}</b>${x.meta ? html`<span class="n">${x.meta}</span>` : ''}</span>
${x.desc ? html`<p class="card-d">${x.desc}</p>` : ''}
${x.cats?.length || x.warn ? html`<span class="card-m">${chips(x.cats)}${x.warn ? html`<span class="badge warn">${t('web.warnings', { n: x.warn })}</span>` : ''}</span>` : ''}
</a>`)}
${isAdmin(ctx) ? addCard(KIND_OF_TAB[tab]) : ''}
</div>` : html`<p class="meta">${t('web.noneYet')}</p>`,
  });
}

/** frontmatter 칸을 칩으로. load 는 강조, categories 는 값마다 분류 칩, 나머지는 「키 값」. */
function frontChips(fields) {
  return fields.map(f => {
    if (f.key === 'load') return f.values.map(v => html`<span class="${v === 'always' ? 'pill k' : 'pill k ref'}">${v}</span>`);
    if (f.key === 'categories') return chips(f.values);
    return html`<span class="pill"><b>${f.key}</b> ${f.values.join(', ')}</span>`;
  });
}

/** 처음 열 때 가운데에 보일 파일. 스택은 README, 없으면 첫 지침 파일. */
const DEFAULT_FILES = { stack: ['README.md'], skill: ['SKILL.md'], mcp: ['README.md', 'server.json'] };

/**
 * 가운데: 파일 하나(렌더링·원문·텍스트·바이너리)와 제목 줄 버튼.
 * @returns {{ actions: unknown, body: unknown }}
 */
export function fileView(ctx, p) {
  const content = ctx.store.fileAt(p);
  const last = ctx.store.fileHistory(p, { limit: 1 })[0];
  const text = isTextPath(p);
  const md = text && p.endsWith('.md');
  const showRaw = ctx.url.searchParams.get('raw') === '1';
  const source = text ? content.toString('utf8') : '';
  const fm = md && !showRaw ? splitFrontmatter(source) : null;
  const view = ctx.url.pathname;
  const admin = isAdmin(ctx);
  const toggle = showRaw
    ? html`<a class="button secondary" href="${view}">${t('web.rendered')}</a>`
    : html`<a class="button secondary" href="${`${view}?raw=1`}">${t('web.raw')}</a>`;
  return {
    actions: html`${admin && text ? html`<a class="button" href="${hrefFor('/edit/', p)}">${t('web.edit')}</a>` : ''}${md ? toggle : ''}<a class="button secondary" href="${hrefFor('/history/', p)}">${t('web.nav.history')}</a><a class="button secondary" href="${hrefFor('/raw/', p)}">${t('web.download')}</a>`,
    body: html`<p class="meta-row"><code class="path">${p}</code>${fm ? frontChips(fm.fields) : ''}<span class="meta">${t('web.lastChange')} <a href="/r/${last.id}">r${last.id}</a> · ${last.author} · ${last.message}</span></p>
${fm ? docBlock(ctx, fm.body, p)
    : text ? html`<pre class="file">${source}</pre>`
      : html`<p>${t('web.binary', { n: content.length })}</p>`}
${admin && !PROTECTED_DOCS.includes(p) ? manageForms(p, 'file') : ''}`,
  };
}

/**
 * 파일 화면의 데이터(React). 본문 HTML 은 slots 로 따로 준다.
 * @returns {{ file: object, slots: Record<string, string> }}
 */
export function fileProps(ctx, p) {
  const content = ctx.store.fileAt(p);
  const last = ctx.store.fileHistory(p, { limit: 1 })[0];
  const text = isTextPath(p);
  const md = text && p.endsWith('.md');
  const showRaw = ctx.url.searchParams.get('raw') === '1';
  const source = text ? content.toString('utf8') : '';
  const fm = md && !showRaw ? splitFrontmatter(source) : null;
  const view = ctx.url.pathname;
  const admin = isAdmin(ctx);
  return {
    file: {
      path: p, kind: fm ? 'md' : text ? 'text' : 'binary', bytes: content.length, fields: (fm?.fields ?? []).map(f => ({ key: f.key, values: f.values })),
      last: { id: last.id, author: last.author, message: last.message }, manage: admin && !PROTECTED_DOCS.includes(p),
      links: { edit: admin && text ? hrefFor('/edit/', p) : null, toggle: md ? { href: showRaw ? view : `${view}?raw=1`, toRaw: !showRaw } : null, history: hrefFor('/history/', p), raw: hrefFor('/raw/', p) },
    },
    // HTML 파서는 <pre> 바로 뒤의 줄바꿈 하나를 버린다. 첫 줄이 빈 파일이면 React 가 하나를 더 넣어 준다.
    slots: fm ? { file: docHtml(ctx, fm.body, p) } : text ? { file: esc(source) } : {},
  };
}

/** 스택 README 아래에 두는 것(when 은 위 frontmatter 칩에 있다): 자기 경고, 지침 파일 표, 세팅 문서, 다른 스택을 바꾸는 표, 하위 스택 목록. */
function stackExtras(ctx, cat, name) {
  const s = cat.summary;
  const head = ctx.store.headHashes();
  const st = s.stacks.find(x => x.name === name);
  const dir = `rules/${name}`;
  const warns = ownWarnings(s, name);
  const short = p => (p.startsWith(`${dir}/`) ? p.slice(dir.length + 1) : p.replace(/^rules\//, ''));
  // 파일마다 분류를 단 스택에서만 분류 칸을 둔다(스택 분류는 위 칩에 있다).
  const fileCats = st.files.some(f => s.categories[f.path]?.length);
  return html`${warns.length ? html`<div class="alert"><ul class="plain">${warns.map(w => {
    const href = viewHref(w.path.replace(/\/$/, ''), s, q => head.has(q));
    return html`<li>${href ? html`<a href="${href}">${short(w.path) || name}</a>` : short(w.path) || name} — ${w.message}</li>`;
  })}</ul></div>` : ''}
${st.files.length ? html`<h2>${t('web.files')}</h2>
<div class="table-wrap"><table class="list">
<thead><tr><th>${t('web.col.file')}</th><th>${t('web.col.load')}</th><th>${t('web.col.when')}</th>${fileCats ? html`<th>${t('web.categories')}</th>` : ''}</tr></thead>
<tbody>
${st.files.map(f => html`<tr><td class="name"><a href="${viewHref(f.path, s)}">${short(f.path)}</a></td><td>${loadChip(f.load)}</td><td>${f.when ?? ''}</td>${fileCats ? html`<td>${chips(s.categories[f.path])}</td>` : ''}</tr>
`)}</tbody>
</table></div>` : ''}
${st.setup ? html`<p>${t('web.setupDocLabel')} <a href="${blockHref('stack', name, 'SETUP.md')}">SETUP.md</a></p>` : ''}
${st.overrides.length ? html`<h2>${marker('overridesSection')}</h2>
<div class="table-wrap"><table class="list">
<thead><tr><th>${t('web.col.ownSection')}</th><th>${t('web.col.overridden')}</th></tr></thead>
<tbody>
${st.overrides.map(o => html`<tr><td><a href="${viewHref(o.from.path, s)}">${short(o.from.path)}</a> ${t('web.quoted', { title: o.from.title })}</td><td><a href="${viewHref(o.to.path, s)}">${short(o.to.path)}</a> ${t('web.quoted', { title: o.to.title })}</td></tr>
`)}</tbody>
</table></div>` : ''}
${childrenSection(ctx, cat, name)}`;
}

/** 스택 상세의 「하위 스택」 목록(이름, 표시 이름, when). 관리자에게는 하위 스택 추가 링크. 둘 다 없으면 비운다. */
function childrenSection(ctx, cat, name) {
  const s = cat.summary;
  const kids = childrenOf(s, name);
  const admin = isAdmin(ctx);
  if (!kids.length && !admin) return '';
  return html`<section class="children">
<h2>${t('web.childStacks.title')}</h2>
${kids.length ? html`<ul class="plain child-list">
${kids.map(k => html`<li><a href="${blockHref('stack', k.name)}">${blockLabel(k.name, labelOf(s, 'stack', k.name))}</a>${k.when ? html` <span class="meta">— ${k.when}</span>` : ''}</li>
`)}</ul>` : html`<p class="meta">${t('web.childStacks.none')}</p>`}
${admin ? html`<p><a class="button secondary" href="${`/add?kind=stack&parent=${encodeURIComponent(name)}`}">${t('web.add.child')}</a></p>` : ''}
</section>`;
}

/**
 * 블록 안 파일 경로들을 폴더 트리로. 폴더는 접히고, 지금 파일을 담은 폴더는 펼쳐 둔다.
 * 지침 파일은 이름 앞에 점 하나(채운 점 상시, 빈 점 참조). 이름은 한 줄로 줄이고 title 에 전체를 둔다.
 * @param {string[]} files 블록 안 경로(이름순)
 * @param {string} current
 * @param {(rel: string) => string} hrefOf
 * @param {Map<string, string | null>} loads 블록 안 경로 → load(경고면 null)
 */
function fileTree(files, current, hrefOf, loads) {
  const root = { dirs: new Map(), files: [] };
  for (const rel of files) {
    const parts = rel.split('/');
    let node = root;
    for (const dir of parts.slice(0, -1)) {
      if (!node.dirs.has(dir)) node.dirs.set(dir, { dirs: new Map(), files: [] });
      node = node.dirs.get(dir);
    }
    node.files.push(rel);
  }
  const dot = rel => {
    if (!loads.has(rel)) return '';
    const load = loads.get(rel);
    return html`<span class="${load === 'always' ? 'dot a' : load === 'reference' ? 'dot r' : 'dot w'}" aria-label="${load ?? t('web.warning')}"></span>`;
  };
  const render = (node, prefix) => html`<ul class="tree">
${[...node.dirs].map(([dir, child]) => {
    const path = `${prefix}${dir}/`;
    return html`<li><details${current.startsWith(path) ? html` open` : ''}><summary>${dir}</summary>${render(child, path)}</details></li>
`;
  })}${node.files.map(rel => {
    const name = rel.slice(rel.lastIndexOf('/') + 1);
    const on = rel === current;
    return html`<li><a${on ? html` class="on"` : ''} href="${hrefOf(rel)}" title="${name}"${on ? html` aria-current="page"` : ''}>${dot(rel)}<span class="nm">${name}</span></a></li>
`;
  })}</ul>`;
  return render(root, '');
}

/** 블록 목록 옆: 블록의 파일 트리. 관리자에게는 아래에 블록 설정 버튼 하나. */
function filesPanel(ctx, kind, name, files, current) {
  const cat = catalogAt(ctx.store);
  const dir = blockDir(kind, name);
  const loads = new Map((cat.summary.stacks.find(x => x.name === name && kind === 'stack')?.files ?? []).map(f => [f.path.slice(dir.length + 1), f.load]));
  return html`<h2>${t('web.files')}</h2>
${fileTree(files, current, rel => blockHref(kind, name, rel), loads)}
${loads.size ? html`<p class="legend">${t('web.tree.legend')}</p>` : ''}
${isAdmin(ctx) ? html`<div class="tools"><a class="button secondary" href="${settingsHref(kind, name)}">${t('web.tree.settings', { kind: t(`web.add.kind.${kind}`) })}</a></div>` : ''}`;
}

/** 스택 상세: 주소 하나(/s/<경로>)를 카탈로그 스택 이름의 최장 접두로 스택과 파일로 가른다. */
function stackPage(ctx) {
  const p = `rules/${(ctx.params.path ?? '').normalize('NFC').replace(/\/+$/, '')}`;
  const b = blockOf(p, catalogAt(ctx.store).summary);
  if (b?.kind !== 'stack') throw new HttpError(404, t('web.noStack'));
  blockView(ctx, 'stack', b.name, b.rel);
}

/** 스킬·MCP 상세: /<종류>/<이름>/<파일>. */
function blockPage(ctx, kind) {
  blockView(ctx, kind, ctx.params.name.normalize('NFC'), (ctx.params.path ?? '').normalize('NFC').replace(/\/+$/, ''));
}

/** 빵부스러기: 탭 목록, 하위 스택이면 조상 스택들(먼 것부터). */
function blockCrumbs(s, kind, name) {
  const crumbs = [{ label: TAB_LABEL[kind](), href: LIST_HREF[kind] }];
  if (kind !== 'stack') return crumbs;
  const ancestors = ancestorKeys(keyOfBlock(kind, name)).reverse().map(k => k.slice('rules/'.length));
  return [...crumbs, ...ancestors.map(a => ({ label: labelOf(s, 'stack', a) ?? a, href: blockHref('stack', a) }))];
}

/** 블록 상세(스택·스킬·MCP): 왼쪽 블록 목록, 그 옆 파일 트리, 오른쪽 고른 파일. 파일이 하나도 없는 묶음 스택은 하위 스택 목록만. */
function blockView(ctx, kind, name, rel) {
  const cat = catalogAt(ctx.store);
  const s = cat.summary;
  if (!namesOf(s, kind).includes(name)) throw new HttpError(404, kind === 'stack' ? t('web.noStack') : t('web.noBlock'));
  const files = blockFiles(ctx.store, kind, name);
  const dir = blockDir(kind, name);
  const common = {
    h1: blockLabel(name, labelOf(s, kind, name)),
    crumbs: blockCrumbs(s, kind, name),
    tab: TAB[kind],
  };
  if (kind === 'stack' && !rel && !files.length) {
    if (ctx.ui) {
      sendBlock(ctx, kind, name, { files, current: null, first: true, title: name });
      return;
    }
    sendView(ctx, 200, {
      ...common,
      title: name,
      detail: { left: blockList(cat, kind, name), right: filesPanel(ctx, kind, name, files, '') },
      body: html`${requiresLine(cat, kind, name)}${stackExtras(ctx, cat, name)}`,
    });
    return;
  }
  const firstRule = kind === 'stack' ? s.stacks.find(x => x.name === name).files[0]?.path.slice(dir.length + 1) : undefined;
  const current = rel || DEFAULT_FILES[kind].find(f => files.includes(f)) || firstRule || files[0];
  if (!files.includes(current)) throw new HttpError(404, t('api.noFile'));
  if (ctx.ui) {
    sendBlock(ctx, kind, name, { files, current, first: !rel, title: `${name} · ${current}` });
    return;
  }
  const p = `${dir}/${current}`;
  const view = fileView(ctx, p);
  sendView(ctx, 200, {
    ...common,
    title: `${name} · ${current}`,
    actions: html`${view.actions}<a class="button secondary" href="${hrefFor('/archive/', dir)}">${t('web.archive')}</a>`,
    detail: { left: blockList(cat, kind, name), right: filesPanel(ctx, kind, name, files, current) },
    // 하위 스택 목록은 README 화면에 묶지 않는다. README 없는 부모는 첫 화면이 첫 지침 파일이라 그래도 보여야 한다.
    body: html`${requiresLine(cat, kind, name)}${view.body}${kind === 'stack' && current === 'README.md' ? stackExtras(ctx, cat, name)
      : kind === 'stack' && !rel ? childrenSection(ctx, cat, name) : ''}`,
  });
}

/** 스택 README 아래에 두는 것의 데이터(React). stackExtras 와 같은 내용이다. */
function stackProps(ctx, s, name) {
  const head = ctx.store.headHashes();
  const st = s.stacks.find(x => x.name === name);
  const dir = `rules/${name}`;
  const short = p => (p.startsWith(`${dir}/`) ? p.slice(dir.length + 1) : p.replace(/^rules\//, ''));
  const section = x => ({ href: viewHref(x.path, s), path: short(x.path), title: x.title });
  return {
    warnings: ownWarnings(s, name).map(w => ({ href: viewHref(w.path.replace(/\/$/, ''), s, q => head.has(q)), path: short(w.path) || name, message: w.message })),
    files: st.files.map(f => ({ href: viewHref(f.path, s), path: short(f.path), load: f.load, when: f.when ?? '', categories: s.categories[f.path] ?? [] })),
    setup: st.setup ? blockHref('stack', name, 'SETUP.md') : null,
    overridesTitle: marker('overridesSection'),
    overrides: st.overrides.map(o => ({ from: section(o.from), to: section(o.to) })),
  };
}

/** 하위 스택 목록의 데이터. 보일 것이 없으면 null. */
function childrenProps(ctx, s, name) {
  const items = childrenOf(s, name).map(k => ({ name: k.name, label: labelOf(s, 'stack', k.name), href: blockHref('stack', k.name), when: k.when || null }));
  const add = isAdmin(ctx) ? `/add?kind=stack&parent=${encodeURIComponent(name)}` : null;
  return items.length || add ? { items, add } : null;
}

/**
 * 블록 상세(React). current 는 고른 파일의 블록 안 경로. 파일이 없는 묶음 스택이면 null.
 * first 는 파일을 고르지 않고 연 첫 화면인가.
 */
function sendBlock(ctx, kind, name, { files, current, first, title }) {
  const cat = catalogAt(ctx.store);
  const s = cat.summary;
  const dir = blockDir(kind, name);
  const settings = isAdmin(ctx) ? { href: settingsHref(kind, name), label: t('web.tree.settings', { kind: t(`web.add.kind.${kind}`) }) } : null;
  const loads = new Map((kind === 'stack' ? s.stacks.find(x => x.name === name).files : []).map(f => [f.path.slice(dir.length + 1), f.load]));
  const { file, slots } = current === null ? { file: null, slots: {} } : fileProps(ctx, kind === 'agent' ? `agents/${name}.md` : `${dir}/${current}`);
  const readme = kind === 'stack' && (current === null || current === 'README.md');
  sendUi(ctx, 200, {
    screen: 'block', title, slots,
    props: {
      frame: frameProps(ctx, TAB[kind]), block: { name, label: labelOf(s, kind, name) }, crumbs: blockCrumbs(s, kind, name),
      blocks: { find: t(`web.find.${TAB[kind]}`), items: blockSideItems(cat, kind, name) },
      files: kind === 'agent' ? null : {
        settings, files: files.map(rel => ({ rel, href: blockHref(kind, name, rel), title: rel.slice(rel.lastIndexOf('/') + 1), current: rel === current, ...(loads.has(rel) ? { load: loads.get(rel) } : {}) })),
      },
      requires: (s.requires?.[keyOfBlock(kind, name)] ?? []).map(key => {
        const b = blockOfKey(key);
        return b && namesOf(s, b.kind).includes(b.name) ? { name: b.name, label: labelOf(s, b.kind, b.name), href: blockHref(b.kind, b.name) } : { name: key, label: null, href: null };
      }),
      file, archive: kind === 'agent' || current === null ? null : hrefFor('/archive/', dir), settings: kind === 'agent' ? settings : null,
      stack: readme ? stackProps(ctx, s, name) : null,
      children: kind === 'stack' && (readme || first) ? childrenProps(ctx, s, name) : null,
    },
  });
}

/** 블록이 필요로 하는 블록 링크 한 줄. 원본에 없는 블록은 글자만. */
function requiresLine(cat, kind, name) {
  const list = cat.summary.requires?.[keyOfBlock(kind, name)] ?? [];
  if (!list.length) return '';
  const link = key => {
    const b = blockOfKey(key);
    return b && namesOf(cat.summary, b.kind).includes(b.name)
      ? html`<a href="${blockHref(b.kind, b.name)}">${blockLabel(b.name, labelOf(cat.summary, b.kind, b.name))}</a>` : html`<code>${key}</code>`;
  };
  return html`<p class="meta requires-line">${t('web.requires.line')} ${list.map((k, i) => html`${i ? ', ' : ''}${link(k)}`)}</p>`;
}

/** 서브에이전트 상세: 파일 하나라 파일 트리가 없다. */
function agentPage(ctx) {
  const name = ctx.params.name.normalize('NFC');
  const cat = catalogAt(ctx.store);
  if (!cat.summary.subagents.includes(name)) throw new HttpError(404, t('web.noBlock'));
  if (ctx.ui) {
    sendBlock(ctx, 'agent', name, { files: [], current: '', first: true, title: name });
    return;
  }
  const view = fileView(ctx, `agents/${name}.md`);
  sendView(ctx, 200, {
    title: name,
    h1: blockLabel(name, labelOf(cat.summary, 'agent', name)),
    crumbs: [{ label: TAB_LABEL.agent(), href: LIST_HREF.agent }],
    tab: TAB.agent,
    actions: html`${view.actions}${isAdmin(ctx) ? html`<a class="button secondary" href="${settingsHref('agent', name)}">${t('web.tree.settings', { kind: t('web.add.kind.agent') })}</a>` : ''}`,
    detail: { left: blockList(cat, 'agent', name), right: null },
    body: html`${requiresLine(cat, 'agent', name)}${view.body}`,
  });
}

const TAB_LABEL = {
  stack: () => t('web.tab.stacks'),
  skill: () => t('web.tab.skills'),
  agent: () => t('web.tab.agents'),
  mcp: () => 'MCP',
};

/** 목록, 블록 상세(스택·스킬·서브에이전트·MCP), 원본·블록 내려받기, 정적 파일을 등록한다. PUBLIC_READ 면 로그인 없이 연다. */
export function registerBrowse(router) {
  // 루트는 Accept 로 HTML 과 llms.txt 를 고른다. 주소만 받은 에이전트가 사용법을 찾게 한다.
  // llms.txt 는 비밀이 없어 PUBLIC_READ 와 상관없이 낸다.
  router.add('GET', '/', ctx => {
    const headers = { Link: LLMS_LINK, Vary: 'Accept' };
    if (prefersText(ctx.req.headers.accept)) {
      sendLlms(ctx, headers);
      return;
    }
    if (!ctx.config.publicRead && !isAdmin(ctx)) {
      redirect(ctx.res, loginHref(ctx), headers);
      return;
    }
    homePage(ctx, headers);
  });
  router.add('GET', '/s/*path', ctx => {
    if (requireReadWeb(ctx)) stackPage(ctx);
  });
  for (const tab of Object.keys(TAB_PAGES)) {
    router.add('GET', `/${tab}`, ctx => {
      if (requireReadWeb(ctx)) tabPage(ctx, tab);
    });
  }
  router.add('GET', '/skills/:name/*path', ctx => {
    if (requireReadWeb(ctx)) blockPage(ctx, 'skill');
  });
  router.add('GET', '/mcp/:name/*path', ctx => {
    if (requireReadWeb(ctx)) blockPage(ctx, 'mcp');
  });
  router.add('GET', '/agents/:name', ctx => {
    if (requireReadWeb(ctx)) agentPage(ctx);
  });
  router.add('GET', '/raw/*path', ctx => {
    if (!requireReadWeb(ctx)) return;
    const p = ctx.params.path.normalize('NFC');
    const content = ctx.store.fileAt(p);
    if (content === null) throw new HttpError(404, t('api.noFile'));
    const name = p.slice(p.lastIndexOf('/') + 1);
    sendBody(ctx.res, 200, content, contentType(p), { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}` });
  });
  // 블록 하나(스택·스킬·MCP 디렉터리)만 담은 tar.gz. 경로는 저장 경로 그대로다.
  router.add('GET', '/archive/*path', ctx => {
    if (!requireReadWeb(ctx)) return;
    const p = ctx.params.path.normalize('NFC').replace(/\/+$/, '');
    const b = blockOf(p, catalogAt(ctx.store).summary);
    if (!b || b.rel !== '' || b.kind === 'agent') throw new HttpError(404, t('web.noBlock'));
    const head = ctx.store.headRevision();
    const dir = blockDir(b.kind, b.name);
    if (p !== dir) throw new HttpError(404, t('web.noBlock'));
    const files = blockFiles(ctx.store, b.kind, b.name).map(rel => ({ path: `${dir}/${rel}`, content: ctx.store.fileAt(`${dir}/${rel}`, head) }));
    sendBody(ctx.res, 200, tarGz(files, { mtime: ctx.now() }), 'application/gzip', {
      // 하위 스택 이름의 / 는 파일 이름에 쓸 수 없어 - 로.
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${b.name.replaceAll('/', '-')}-r${head}.tar.gz`)}`,
    });
  });
  // llms.txt 를 사람이 읽는 화면. 원문과 같이 비밀이 없어 PUBLIC_READ 와 상관없이 연다.
  router.add('GET', '/usage', ctx => {
    const origin = ctx.config.publicUrl.origin;
    const text = template('llms.txt', { SERVER: origin });
    if (ctx.ui) {
      sendUi(ctx, 200, {
        screen: 'usage', title: t('web.usage.title'), props: { frame: frameProps(ctx, null, 'usage'), url: `${origin}/llms.txt` },
        slots: { doc: renderMarkdown(text, { path: 'llms.txt', hrefOf: () => '/usage' }) },
      });
      return;
    }
    sendView(ctx, 200, {
      title: t('web.usage.title'),
      on: 'usage',
      actions: html`<button type="button" class="button" data-copy="${`${origin}/llms.txt`}">${t('web.usage.copy')}</button><a class="button secondary" href="/llms.txt">${t('web.usage.raw')}</a>`,
      body: html`<div class="doc">
${raw(renderMarkdown(text, { path: 'llms.txt', hrefOf: () => '/usage' }))}
</div>`,
    });
  });
  // 에이전트·사람이 읽는 사용·세팅 안내. 비밀이 없어 로그인 없이 연다.
  router.add('GET', '/llms.txt', ctx => sendLlms(ctx));
  const sendStatic = (ctx, name) => {
    const f = STATIC_FILES[name];
    if (!f) throw new HttpError(404, t('api.noFile'));
    sendBody(ctx.res, 200, fs.readFileSync(f.file), f.type, { 'Cache-Control': 'no-cache' });
  };
  router.add('GET', '/static/:name', ctx => sendStatic(ctx, ctx.params.name));
  // link 를 못 거는 응답(/llms.txt, 파일 원문)에서 브라우저가 스스로 찾는 주소.
  router.add('GET', '/favicon.ico', ctx => sendStatic(ctx, 'favicon-32.png'));
}
