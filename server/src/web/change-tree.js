// 리비전·제안 상세의 왼쪽: 바뀐 파일을 종류 → 블록 → 파일 트리로. 가운데에는 고른 파일 하나만 보인다.
import { html, blockLabel } from './layout.js';
import { labelOf } from './frame.js';
import { blockOf } from './blocks.js';
import { stacks } from '../../../cli/src/catalog.js';
import { t } from '../../../cli/src/i18n.js';

const ORDER = ['stack', 'skill', 'agent', 'mcp', 'docs'];
const KIND_OF_DIR = { rules: 'stack', skills: 'skill', agents: 'agent', mcp: 'mcp' };
const KIND_LABEL = {
  stack: () => t('web.tab.stacks'),
  skill: () => t('web.tab.skills'),
  agent: () => t('web.tab.agents'),
  mcp: () => 'MCP',
  docs: () => t('web.tab.docs'),
};

/**
 * 경로의 종류·블록. 스택은 아는 스택 이름 중 최장 접두(하위 스택 파일은 하위 스택 묶음에, 스택 안 자산 폴더는 그 스택에).
 * 아는 스택 어디에도 안 맞는 rules/ 경로는 rules/ 바로 아래 폴더로 묶는다. 어느 블록에도 안 맞으면 문서 묶음.
 * @param {ReturnType<typeof import('../../../cli/src/summary.js').catalogSummary>} known stacks 를 아는 스택 이름 전체로 바꾼 summary
 * @returns {{ kind: string, name: string | null, rel: string }}
 */
function placeOf(p, known) {
  const segs = p.split('/');
  const kind = KIND_OF_DIR[segs[0]];
  if (kind === 'agent') {
    if (segs.length === 2 && segs[1].endsWith('.md') && segs[1] !== 'README.md') return { kind, name: segs[1].slice(0, -'.md'.length), rel: segs[1] };
  } else if (kind && segs.length >= 3) {
    const b = kind === 'stack' ? blockOf(p, known) : null;
    if (b?.kind === 'stack' && b.rel) return b;
    return { kind, name: segs[1], rel: segs.slice(2).join('/') };
  }
  return { kind: 'docs', name: null, rel: p };
}

/** 블록 이름을 조각마다 비교한다. 부모 스택 바로 뒤에 하위 스택이 온다(`base`, `base/neo`, `base-x`). */
function byName(a, b) {
  const x = String(a).split('/');
  const y = String(b).split('/');
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const c = x[i].localeCompare(y[i]);
    if (c) return c;
  }
  return x.length - y.length;
}

/**
 * 바뀐 경로를 종류 → 블록 → 파일로 묶는다. 블록·파일은 이름순, 문서 묶음은 docs/ 먼저.
 * head 카탈로그에 없는 스택(리비전이 지운 것, 제안이 더하는 것)은 trees 의 스택으로 안다.
 * 리비전은 그 리비전과 직전 리비전의 트리, 제안은 head 에 변경을 얹은 트리를 넘긴다.
 * @param {string[]} paths
 * @param {{ stacks: { name: string }[], labels?: Record<string, string> }} summary head 카탈로그(표시 이름도 여기서)
 * @param {import('../../../cli/src/tree.js').Tree[]} [trees]
 * @returns {{ kind: string, blocks: { name: string | null, label: string | null, files: { path: string, rel: string }[] }[] }[]}
 */
export function groupChanges(paths, summary, trees = []) {
  const names = new Set([...summary.stacks.map(st => st.name), ...trees.flatMap(tree => stacks(tree))]);
  const known = { ...summary, stacks: [...names].map(name => ({ name })) };
  const kinds = new Map();
  for (const p of paths) {
    const { kind, name, rel } = placeOf(p, known);
    if (!kinds.has(kind)) kinds.set(kind, new Map());
    const blocks = kinds.get(kind);
    if (!blocks.has(name)) blocks.set(name, []);
    blocks.get(name).push({ path: p, rel });
  }
  const docsFirst = (a, b) => (a.path.startsWith('docs/') === b.path.startsWith('docs/') ? a.path.localeCompare(b.path) : a.path.startsWith('docs/') ? -1 : 1);
  return ORDER.filter(k => kinds.has(k)).map(kind => ({
    kind,
    blocks: [...kinds.get(kind)]
      .sort(([a], [b]) => byName(a, b))
      .map(([name, files]) => ({
        name,
        label: name === null ? null : labelOf(summary, kind, name),
        files: files.sort(kind === 'docs' ? docsFirst : (a, b) => a.rel.localeCompare(b.rel)),
      })),
  }));
}

/**
 * unified diff 의 추가한·뺀 줄 수. ---/+++ 머리 줄은 세지 않는다.
 * @param {string} text
 */
export function diffCounts(text) {
  let add = 0;
  let del = 0;
  for (const l of text.split('\n')) {
    if (l.startsWith('+') && !l.startsWith('+++')) add++;
    else if (l.startsWith('-') && !l.startsWith('---')) del++;
  }
  return { add, del };
}

/** 파일 옆 +N −M. */
const countChip = c => (c ? html`<span class="cnt">${c.add ? html`<span class="add">+${c.add}</span>` : ''}${c.del ? html`<span class="del">−${c.del}</span>` : ''}</span>` : '');

/**
 * 종류·블록은 접을 수 있는 트리, 파일은 고르는 링크.
 * @param {ReturnType<typeof groupChanges>} groups
 * @param {string} current
 * @param {(p: string) => string} hrefOf
 * @param {Map<string, { add: number, del: number }>} counts
 * @param {Set<string>} [conflicts] 충돌 표시를 붙일 경로
 */
export function changeTree(groups, current, hrefOf, counts, conflicts = new Set()) {
  const file = f => {
    const on = f.path === current;
    const cls = [on ? 'on' : '', conflicts.has(f.path) ? 'conflict' : ''].filter(Boolean).join(' ');
    return html`<li><a${cls ? html` class="${cls}"` : ''} href="${hrefOf(f.path)}" title="${f.path}"${on ? html` aria-current="page"` : ''}><span class="nm">${f.rel}</span>${countChip(counts.get(f.path))}</a></li>
`;
  };
  return html`<h2>${t('web.change.files')}</h2>
<ul class="tree change-tree">
${groups.map(g => html`<li><details open><summary>${KIND_LABEL[g.kind]()}</summary>
${g.blocks.map(b => (b.name === null
    ? html`<ul class="tree">${b.files.map(file)}</ul>`
    : html`<details open class="blk-group"><summary>${blockLabel(b.name, b.label)}</summary><ul class="tree">${b.files.map(file)}</ul></details>`))}
</details></li>
`)}</ul>`;
}

/**
 * 고른 파일의 위치 표시(「스택 › 표시 이름 ›」).
 * @param {ReturnType<typeof groupChanges>} groups
 * @param {string} current
 */
export function changeCrumb(groups, current) {
  for (const g of groups) {
    for (const b of g.blocks) {
      if (b.files.some(f => f.path === current)) {
        return html`<p class="crumbs">${KIND_LABEL[g.kind]()} › ${b.name === null ? '' : html`${blockLabel(b.name, b.label)} › `}</p>`;
      }
    }
  }
  return '';
}

/** 바뀐 파일 트리의 데이터(React). 인자는 changeTree 와 같다. */
export const changeGroups = (groups, current, hrefOf, counts, conflicts = new Set()) => groups.map(g => ({
  kind: KIND_LABEL[g.kind](),
  blocks: g.blocks.map(b => ({
    name: b.name, label: b.label,
    files: b.files.map(f => ({ path: f.path, rel: f.rel, href: hrefOf(f.path), current: f.path === current, add: counts.get(f.path)?.add ?? 0, del: counts.get(f.path)?.del ?? 0, conflict: conflicts.has(f.path) })),
  })),
}));

/** 고를 파일: ?file= 이 바뀐 파일이면 그것, 아니면 first(먼저 볼 파일, 예: 첫 충돌) 중 트리 순서로 첫 것, 그것도 없으면 트리의 첫 파일. */
export function pickCurrent(groups, wanted, first = new Set()) {
  const all = groups.flatMap(g => g.blocks.flatMap(b => b.files.map(f => f.path)));
  return all.includes(wanted) ? wanted : all.find(p => first.has(p)) ?? all[0] ?? null;
}
