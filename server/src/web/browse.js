import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError, sendBody, redirect } from '../http.js';
import { tarGz } from '../tar.js';
import { contentType, visibleRevision } from '../api.js';
import { fileCategories } from '../../../cli/src/catalog.js';
import { isTextPath } from '../../../cli/src/store-paths.js';
import { isAdmin, requireReadWeb, loginHref } from './auth.js';
import { esc, hrefFor } from './layout.js';
import { catalogAt, blockSideItems, labelOf } from './frame.js';
import { renderMarkdown, splitFrontmatter } from './markdown.js';
import { t, template } from '../../../cli/src/i18n.js';
import { marker } from '../../../cli/src/markers.js';
import { viewHref, blockHref, blockOf, blockFiles, blockDir, namesOf, settingsHref, PROTECTED_DOCS, TAB, LIST_HREF, blockOfKey, keyOfBlock } from './blocks.js';
import { ancestorKeys } from '../../../cli/src/blocks.js';
import { prefersText } from './negotiate.js';
import { frameProps, sendUi } from './ui.js';

const STATIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../static');
const STATIC_FILES = {
  'favicon.svg': { file: path.join(STATIC_DIR, 'favicon.svg'), type: 'image/svg+xml' },
  // 여기부터 그림은 mintage 로 받은 것이다(CONTRIBUTING.md 의 Icons). SVG 파비콘을 못 읽는 브라우저가 PNG 와 ICO 를 쓴다.
  'favicon-96.png': { file: path.join(STATIC_DIR, 'favicon/favicon-96x96.png'), type: 'image/png' },
  'favicon.ico': { file: path.join(STATIC_DIR, 'favicon/favicon.ico'), type: 'image/x-icon' },
  'app-icon-192.png': { file: path.join(STATIC_DIR, 'app-icon-192.png'), type: 'image/png' },
  'app-icon-512.png': { file: path.join(STATIC_DIR, 'app-icon-512.png'), type: 'image/png' },
  'app.webmanifest': { file: path.join(STATIC_DIR, 'app.webmanifest'), type: 'application/manifest+json' },
  // 모서리는 OS 가 깎는다.
  'apple-touch-icon.png': { file: path.join(STATIC_DIR, 'apple-touch-icon.png'), type: 'image/png' },
  'logo-light.svg': { file: path.join(STATIC_DIR, 'logo-light.svg'), type: 'image/svg+xml' },
  'logo-dark.svg': { file: path.join(STATIC_DIR, 'logo-dark.svg'), type: 'image/svg+xml' },
};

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
  const { summary } = catalogAt(ctx.head);
  return renderMarkdown(text, { path: p, hrefOf: q => viewHref(q, summary, x => ctx.head.hashes.has(x)) });
};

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

/** 스택 목록. */
function sendHome(ctx, headers) {
  const head = ctx.head.rev;
  const props = { frame: frameProps(ctx, 'stacks'), title: t('web.tab.stacks'), add: addLink(ctx, 'stack'), categories: [], category: null, cards: [], empty: t('web.empty') };
  if (head > 0) {
    const cat = catalogAt(ctx.head);
    const s = cat.summary;
    const count = (st, load) => st.files.filter(f => f.load === load).length;
    props.category = ctx.url.searchParams.get('cat') || null;
    props.categories = [...new Set(Object.values(s.categories).flat())].sort();
    props.empty = t('web.noStacksInCategory');
    props.cards = shownStacks(s, props.category).map(st => ({
      name: st.name, label: labelOf(s, 'stack', st.name), href: blockHref('stack', st.name), desc: cat.stacks.get(st.name).intro, meta: '',
      always: count(st, 'always'), reference: count(st, 'reference'), categories: s.categories[`rules/${st.name}`] ?? [],
      setup: Boolean(st.setup), children: childrenOf(s, st.name).length, warnings: ownWarnings(s, st.name).length,
    }));
  }
  sendUi(ctx, 200, { screen: 'blockList', title: t('web.side.list'), props, headers });
}

const KIND_OF_TAB = { skills: 'skill', agents: 'agent', mcp: 'mcp' };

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
  const cat = catalogAt(ctx.head);
  const items = def.list(cat);
  const kind = KIND_OF_TAB[tab];
  sendUi(ctx, 200, {
    screen: 'blockList', title: def.title,
    props: {
      frame: frameProps(ctx, tab), title: def.title, add: addLink(ctx, kind), categories: [], category: null, empty: t(`web.empty.${tab}`),
      cards: items.map(({ cats, warn, ...x }) => ({ ...x, meta: tab === 'mcp' ? x.meta : '', label: labelOf(cat.summary, kind, x.name), categories: cats ?? [], warnings: warn })),
    },
  });
}

/** 처음 열 때 가운데에 보일 파일. 스택은 README, 없으면 첫 지침 파일. */
const DEFAULT_FILES = { stack: ['README.md'], skill: ['SKILL.md'], mcp: ['README.md', 'server.json'] };

/**
 * 파일 화면의 데이터. 본문 HTML 은 slots 로 따로 준다.
 * @returns {Promise<{ file: object, slots: Record<string, string> }>}
 */
export async function fileProps(ctx, p) {
  const content = ctx.head.read(p);
  const [last] = await ctx.org.store.fileHistory(p, { limit: 1 });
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
      last: { id: last.id, author: visibleRevision(ctx, last).author, message: last.message }, manage: admin && !PROTECTED_DOCS.includes(p),
      links: { edit: admin && text ? hrefFor('/edit/', p) : null, toggle: md ? { href: showRaw ? view : `${view}?raw=1`, toRaw: !showRaw } : null, history: hrefFor('/history/', p), raw: hrefFor('/raw/', p) },
    },
    // HTML 파서는 <pre> 바로 뒤의 줄바꿈 하나를 버린다. 첫 줄이 빈 파일이면 React 가 하나를 더 넣어 준다.
    slots: fm ? { file: docHtml(ctx, fm.body, p) } : text ? { file: esc(source) } : {},
  };
}

/** 스택 상세: 주소 하나(/s/<경로>)를 카탈로그 스택 이름의 최장 접두로 스택과 파일로 가른다. */
async function stackPage(ctx) {
  const p = `rules/${(ctx.params.path ?? '').normalize('NFC').replace(/\/+$/, '')}`;
  const b = blockOf(p, catalogAt(ctx.head).summary);
  if (b?.kind !== 'stack') throw new HttpError(404, t('web.noStack'));
  await blockView(ctx, 'stack', b.name, b.rel);
}

/** 스킬·MCP 상세: /<종류>/<이름>/<파일>. */
async function blockPage(ctx, kind) {
  await blockView(ctx, kind, ctx.params.name.normalize('NFC'), (ctx.params.path ?? '').normalize('NFC').replace(/\/+$/, ''));
}

/** 빵부스러기: 탭 목록, 하위 스택이면 조상 스택들(먼 것부터). */
function blockCrumbs(s, kind, name) {
  const crumbs = [{ label: TAB_LABEL[kind](), href: LIST_HREF[kind] }];
  if (kind !== 'stack') return crumbs;
  const ancestors = ancestorKeys(keyOfBlock(kind, name)).reverse().map(k => k.slice('rules/'.length));
  return [...crumbs, ...ancestors.map(a => ({ label: labelOf(s, 'stack', a) ?? a, href: blockHref('stack', a) }))];
}

/** 블록 상세(스택·스킬·MCP): 왼쪽 블록 목록, 그 옆 파일 트리, 오른쪽 고른 파일. 파일이 하나도 없는 묶음 스택은 하위 스택 목록만. */
async function blockView(ctx, kind, name, rel) {
  const cat = catalogAt(ctx.head);
  const s = cat.summary;
  if (!namesOf(s, kind).includes(name)) throw new HttpError(404, kind === 'stack' ? t('web.noStack') : t('web.noBlock'));
  const files = blockFiles(ctx.head, kind, name);
  const dir = blockDir(kind, name);
  if (kind === 'stack' && !rel && !files.length) {
    await sendBlock(ctx, kind, name, { files, current: null, first: true, title: name });
    return;
  }
  const firstRule = kind === 'stack' ? s.stacks.find(x => x.name === name).files[0]?.path.slice(dir.length + 1) : undefined;
  const current = rel || DEFAULT_FILES[kind].find(f => files.includes(f)) || firstRule || files[0];
  if (!files.includes(current)) throw new HttpError(404, t('api.noFile'));
  await sendBlock(ctx, kind, name, { files, current, first: !rel, title: `${name} · ${current}` });
}

/** 스택 README 아래에 두는 것의 데이터: 자기 경고, 지침 파일 표, 세팅 문서, 다른 스택을 바꾸는 표. */
function stackProps(ctx, s, name) {
  const head = ctx.head.hashes;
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
 * 블록 상세. current 는 고른 파일의 블록 안 경로. 파일이 없는 묶음 스택이면 null.
 * first 는 파일을 고르지 않고 연 첫 화면인가.
 */
async function sendBlock(ctx, kind, name, { files, current, first, title }) {
  const cat = catalogAt(ctx.head);
  const s = cat.summary;
  const dir = blockDir(kind, name);
  const settings = isAdmin(ctx) ? { href: settingsHref(kind, name), label: t('web.tree.settings', { kind: t(`web.add.kind.${kind}`) }) } : null;
  const loads = new Map((kind === 'stack' ? s.stacks.find(x => x.name === name).files : []).map(f => [f.path.slice(dir.length + 1), f.load]));
  const { file, slots } = current === null ? { file: null, slots: {} } : await fileProps(ctx, kind === 'agent' ? `agents/${name}.md` : `${dir}/${current}`);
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

/** 서브에이전트 상세: 파일 하나라 파일 트리가 없다. */
async function agentPage(ctx) {
  const name = ctx.params.name.normalize('NFC');
  const cat = catalogAt(ctx.head);
  if (!cat.summary.subagents.includes(name)) throw new HttpError(404, t('web.noBlock'));
  await sendBlock(ctx, 'agent', name, { files: [], current: '', first: true, title: name });
}

const TAB_LABEL = {
  stack: () => t('web.tab.stacks'),
  skill: () => t('web.tab.skills'),
  agent: () => t('web.tab.agents'),
  mcp: () => 'MCP',
};

/** 목록, 블록 상세(스택·스킬·서브에이전트·MCP), 원본·블록 내려받기, 정적 파일을 등록한다. GUIDELINE_PUBLIC_READ 면 로그인 없이 연다. */
export function registerBrowse(router) {
  // 루트는 Accept 로 HTML 과 llms.txt 를 고른다. 주소만 받은 에이전트가 사용법을 찾게 한다.
  // llms.txt 는 비밀이 없어 GUIDELINE_PUBLIC_READ 와 상관없이 낸다.
  router.add('GET', '/', ctx => {
    const headers = { Link: LLMS_LINK, Vary: 'Accept' };
    if (prefersText(ctx.req.headers.accept)) {
      sendLlms(ctx, headers);
      return;
    }
    if (!ctx.org.publicRead && !isAdmin(ctx)) {
      redirect(ctx.res, loginHref(ctx), headers);
      return;
    }
    sendHome(ctx, headers);
  });
  router.add('GET', '/s/*path', async ctx => {
    if (requireReadWeb(ctx)) await stackPage(ctx);
  });
  for (const tab of Object.keys(TAB_PAGES)) {
    router.add('GET', `/${tab}`, ctx => {
      if (requireReadWeb(ctx)) tabPage(ctx, tab);
    });
  }
  router.add('GET', '/skills/:name/*path', async ctx => {
    if (requireReadWeb(ctx)) await blockPage(ctx, 'skill');
  });
  router.add('GET', '/mcp/:name/*path', async ctx => {
    if (requireReadWeb(ctx)) await blockPage(ctx, 'mcp');
  });
  router.add('GET', '/agents/:name', async ctx => {
    if (requireReadWeb(ctx)) await agentPage(ctx);
  });
  router.add('GET', '/raw/*path', ctx => {
    if (!requireReadWeb(ctx)) return;
    const p = ctx.params.path.normalize('NFC');
    const content = ctx.head.read(p);
    if (content === null) throw new HttpError(404, t('api.noFile'));
    const name = p.slice(p.lastIndexOf('/') + 1);
    sendBody(ctx.res, 200, content, contentType(p), { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}` });
  });
  // 블록 하나(스택·스킬·MCP 디렉터리)만 담은 tar.gz. 경로는 저장 경로 그대로다.
  router.add('GET', '/archive/*path', ctx => {
    if (!requireReadWeb(ctx)) return;
    const p = ctx.params.path.normalize('NFC').replace(/\/+$/, '');
    const b = blockOf(p, catalogAt(ctx.head).summary);
    if (!b || b.rel !== '' || b.kind === 'agent') throw new HttpError(404, t('web.noBlock'));
    const head = ctx.head.rev;
    const dir = blockDir(b.kind, b.name);
    if (p !== dir) throw new HttpError(404, t('web.noBlock'));
    const files = blockFiles(ctx.head, b.kind, b.name).map(rel => ({ path: `${dir}/${rel}`, content: ctx.head.read(`${dir}/${rel}`) }));
    sendBody(ctx.res, 200, tarGz(files, { mtime: ctx.now() }), 'application/gzip', {
      // 하위 스택 이름의 / 는 파일 이름에 쓸 수 없어 - 로.
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${b.name.replaceAll('/', '-')}-r${head}.tar.gz`)}`,
    });
  });
  // llms.txt 를 사람이 읽는 화면. 원문과 같이 비밀이 없어 GUIDELINE_PUBLIC_READ 와 상관없이 연다.
  router.add('GET', '/usage', ctx => {
    const origin = ctx.config.publicUrl.origin;
    const text = template('llms.txt', { SERVER: origin });
    sendUi(ctx, 200, {
      screen: 'usage', title: t('web.usage.title'), props: { frame: frameProps(ctx, null, 'usage'), url: `${origin}/llms.txt` },
      slots: { doc: renderMarkdown(text, { path: 'llms.txt', hrefOf: () => '/usage' }) },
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
  router.add('GET', '/favicon.ico', ctx => sendStatic(ctx, 'favicon.ico'));
}
