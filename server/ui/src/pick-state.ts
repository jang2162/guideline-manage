// 고르기 폼(프로젝트 모드)의 상태와 판정. DOM 을 만지지 않는다. 옛 화면 server/static/forms.js 의 같은 이름 함수를 옮긴 것이고,
// 고르는 규칙은 서버, CLI 와 함께 쓰는 cli/src/selection.js 와 칸 규칙 server/static/board.js 를 그대로 부른다.
import {
  actionOf, ancestorsToChoose, applyTier, blockKey, canOverwrite, canUpdate, chosenDescendants, initialChoices, itemKey, missingRequires,
  pullRequired, releasable, releasableAncestors, requiresOf, stackRows, stepOf, tierOf,
} from '../../../cli/src/selection.js';
import { ancestorKeys, isWithin } from '../../../cli/src/blocks.js';
import { canMove, contentSummary } from '../../static/board.js';
import type { T } from './i18n.tsx';

export type Tier = 'off' | 'fixed' | 'default';
export type Step = 'rules' | 'mcp' | 'agents' | 'skills' | 'confirm';
export const STEPS: Step[] = ['rules', 'mcp', 'agents', 'skills', 'confirm'];
export type Item = { id: string; kind: string; state: string; stack?: string; lockState?: string; reason?: string; build?: boolean };
type Choice = { checked: boolean; update: boolean; overwrite: boolean };
export type Entry = { name: string; label?: string | null; categories?: string[]; when?: string | null; description?: string };
export type Stack = Entry & { parent: string | null; files: { path: string; categories?: string[] }[]; overrides: { from: { path: string }; to: { path: string } }[] };
export type PickData = {
  status: string; mode: string;
  project: { path: string; isNew?: boolean; gitRepo?: boolean; dirty?: boolean; rootStacks?: string[] };
  items: Item[]; overrides: { stack: string; valid: boolean; target: string; file: string; heading: string; reason: string }[];
  recommend: Record<string, string>; recommendRemove: Record<string, string>; required: string[]; fixedKnown: boolean;
  catalog: { stacks: Stack[]; skills: Entry[]; subagents: Entry[]; mcp: Entry[] };
};
export type PickState = {
  choices: Record<string, Choice>; notes: string[];
  /** auto: 의존성으로 켠 블록, touched: 사람이 바꾼 블록, marked: 켠 묶음 스택, ancestor: 하위 스택 때문에 켠 조상 */
  auto: Set<string>; touched: Set<string>; marked: Set<string>; ancestor: Set<string>; required: Set<string>;
};
export type Badge = { text: string; color: 'default' | 'primary' | 'success' | 'warn' | 'danger' | 'info' };
export type BoardCard = {
  unit: string; tier: Tier; name: string; label: string | null; title: string; cats: string[]; badges: Badge[]; lines: { text: string; warn: boolean }[];
  ancestors: string[]; text: string; blocked: boolean; remove: boolean; summary: { rules: number; setup: boolean } | null; meta: string;
  update: Item[]; overwrite: Item[]; diff: string[]; files: Item[]; depth?: number;
};

const stackOf = (unit: string) => unit.slice('rules/'.length);
const isRemoved = (i: Item) => i.lockState === 'removed';
export const offBoard = (i: Item) => i.kind === 'orphan' || i.state === 'orphan' || isRemoved(i);
export const updatable = (i: Item) => canUpdate(i) && actionOf(i, { checked: true, update: true }) === 'update';
export { itemKey, canOverwrite };

/** 원본 목록에서 블록의 항목. */
function findEntry(catalog: PickData['catalog'], unit: string): Entry | null {
  const dir = unit.slice(0, unit.indexOf('/'));
  const rest = unit.slice(unit.indexOf('/') + 1);
  const name = dir === 'agents' ? rest.replace(/\.md$/, '') : rest;
  const list: Entry[] = ({ rules: catalog.stacks, skills: catalog.skills, agents: catalog.subagents, mcp: catalog.mcp } as Record<string, Entry[]>)[dir] ?? [];
  return list.find(x => x.name === name) ?? null;
}
/** 블록의 사람이 읽는 이름(표시 이름, 없으면 이름). */
export const nameOf = (catalog: PickData['catalog'], unit: string) => findEntry(catalog, unit)?.label || unit.slice(unit.indexOf('/') + 1).replace(unit.startsWith('agents/') ? /\.md$/ : /$^/, '');

export function createPick(data: PickData, t: T) {
  const { items, catalog, overrides } = data;
  const requires = requiresOf(catalog);

  const entryOf = (unit: string) => findEntry(catalog, unit);
  const unitName = (unit: string) => nameOf(catalog, unit);
  const unitItems = (unit: string) => items.filter(i => i.kind !== 'orphan' && i.state !== 'blocked' && !isRemoved(i) && blockKey(i.id) === unit);
  /** 묶음 스택: 자기 항목 없이 하위 스택만 담은 스택 */
  const isBundle = (unit: string) => unit.startsWith('rules/') && !items.some(i => (i.kind === 'rule' || i.kind === 'setup') && i.stack === stackOf(unit));
  const on = (s: PickState, key: string) => s.choices[key]?.checked ?? false;
  const chosenUnits = (s: PickState) => new Set<string>([
    ...items.filter(i => i.kind !== 'orphan' && !isRemoved(i) && on(s, itemKey(i))).map(i => blockKey(i.id)).filter(Boolean) as string[],
    ...s.marked,
  ]);
  const requiredNow = (s: PickState) => {
    const chosen = chosenUnits(s);
    return [...s.required].filter(u => chosen.has(u)).sort();
  };

  function setUnit(s: PickState, unit: string, checked: boolean) {
    for (const i of unitItems(unit)) s.choices[itemKey(i)].checked = checked;
    if (!isBundle(unit)) return;
    if (checked) s.marked.add(unit);
    else s.marked.delete(unit);
  }
  function turnOn(s: PickState, unit: string) {
    if (chosenUnits(s).has(unit)) return false;
    setUnit(s, unit, true);
    return isBundle(unit) || unitItems(unit).length > 0;
  }
  function pullRequires(s: PickState, units: string[]) {
    for (const { by, needs } of pullRequired(units, requires, { isChosen: (u: string) => chosenUnits(s).has(u), turnOn: (u: string) => turnOn(s, u) })) {
      s.auto.add(needs);
      s.notes.push(t('web.client.autoChecked', { by: unitName(by), needs: unitName(needs) }));
    }
  }
  function releaseDeps(s: PickState, units: string[], before: Set<string>) {
    const gone = new Set(units);
    for (const unit of units) {
      const chosen = new Set([...before].filter(u => u === unit || !gone.has(u)));
      for (const u of releasable(unit, { chosen, auto: s.auto, touched: s.touched, requires })) {
        if (!chosenUnits(s).has(u)) continue;
        setUnit(s, u, false);
        s.auto.delete(u);
        s.notes.push(t('web.client.autoReleased', { by: unitName(unit), needs: unitName(u) }));
      }
    }
  }
  function releaseAncestors(s: PickState, unit: string) {
    const chosen = chosenUnits(s);
    const gone: string[] = releasableAncestors(unit, { chosen, ancestor: s.ancestor, touched: s.touched, requires });
    for (const a of gone) {
      setUnit(s, a, false);
      s.ancestor.delete(a);
      s.notes.push(t('web.client.autoReleased', { by: unitName(unit), needs: unitName(a) }));
    }
    if (gone.length) releaseDeps(s, gone, chosen);
  }
  function ensureAncestors(s: PickState) {
    const added: string[] = [];
    for (const u of chosenUnits(s)) {
      for (const a of ancestorKeys(u) as string[]) {
        if (!turnOn(s, a)) continue;
        s.ancestor.add(a);
        added.push(a);
      }
    }
    if (added.length) pullRequires(s, added);
  }
  /** 사람이 블록을 켜거나 끈다. 조상, 하위 스택, 필요한 블록이 함께 움직인다. */
  function toggleUnit(s: PickState, unit: string, checked: boolean) {
    const before = chosenUnits(s);
    setUnit(s, unit, checked);
    s.touched.add(unit);
    s.auto.delete(unit);
    s.ancestor.delete(unit);
    if (checked && !before.has(unit)) {
      const up = (ancestorsToChoose(unit, before) as string[]).filter(a => turnOn(s, a));
      for (const a of up) s.ancestor.add(a);
      pullRequires(s, [unit, ...up]);
    }
    if (!checked && before.has(unit)) {
      const kids = chosenDescendants(unit, before) as string[];
      for (const k of kids) {
        setUnit(s, k, false);
        s.auto.delete(k);
        s.ancestor.delete(k);
      }
      if (kids.length) s.notes.push(t('web.client.childrenReleased', { n: kids.length }));
      releaseDeps(s, [unit, ...kids], before);
      releaseAncestors(s, unit);
    }
  }
  /** 상태의 사본을 바꿔 돌려준다. 안내는 마지막 동작의 것만 남긴다. */
  const change = (prev: PickState, fn: (s: PickState) => void): PickState => {
    const s = { ...structuredClone(prev), notes: [] };
    fn(s);
    ensureAncestors(s);
    return s;
  };

  const init = initialChoices({ items, catalog, recommend: Object.keys(data.recommend), remove: Object.keys(data.recommendRemove) });
  const initial: PickState = {
    choices: init.choices as Record<string, Choice>, marked: init.marked, auto: init.auto, ancestor: init.ancestor, touched: new Set(), required: new Set(data.required),
    notes: [
      ...init.pulled.map((p: { by: string; needs: string }) => t('web.client.autoChecked', { by: unitName(p.by), needs: unitName(p.needs) })),
      ...(init.childrenReleased ? [t('web.client.childrenReleased', { n: init.childrenReleased })] : []),
      ...init.released.map((r: { by: string; needs: string }) => t('web.client.autoReleased', { by: unitName(r.by), needs: unitName(r.needs) })),
    ],
  };

  const stateText = (i: Item): string => {
    const lock: Record<string, string> = { current: 'current', upstream: 'upstream', local: 'local', both: 'both', gone: 'gone', removed: 'orphan' };
    return t(i.lockState ? `web.client.${lock[i.lockState]}` : i.kind === 'mcp' && i.build && i.state === 'present' ? 'web.client.presentCheckOnApply' : `web.client.${i.state}`);
  };
  const stateColor = (i: Item): Badge['color'] => (['both', 'gone', 'removed'].includes(i.lockState ?? '') || i.state === 'blocked' ? 'danger'
    : i.lockState === 'local' || i.state === 'different' ? 'warn' : i.lockState === 'upstream' ? 'primary' : 'default');

  function itemCategories(i: Item): string[] {
    const stack = catalog.stacks.find(s => s.name === i.stack);
    if (i.kind === 'rule') return stack?.files.find(f => f.path === i.id)?.categories ?? [];
    if (i.kind === 'setup') return stack?.categories ?? [];
    return entryOf(blockKey(i.id) ?? '')?.categories ?? [];
  }
  const unitWhy = (unit: string) => data.recommend[unit] || data.recommendRemove[unit] || '';
  function unitBadges(s: PickState, unit: string): Badge[] {
    const chosen = chosenUnits(s);
    const out: Badge[] = [];
    if (Object.hasOwn(data.recommend, unit)) out.push({ text: t('web.client.recommended'), color: 'primary' });
    else if (Object.hasOwn(data.recommendRemove, unit)) out.push({ text: t('web.client.recommendedRemove'), color: 'primary' });
    if (s.auto.has(unit) && chosen.has(unit)) out.push({ text: t('web.client.dependency'), color: 'default' });
    if (chosen.has(unit) && [...chosen].some(u => u !== unit && isWithin(u, unit))) out.push({ text: t('web.client.ancestor'), color: 'default' });
    return out;
  }
  const missingNotes = (s: PickState, unit: string): string[] => missingRequires(chosenUnits(s), requires)
    .filter((m: { unit: string }) => m.unit === unit)
    .map((m: { needs: string }) => t('web.client.missingRequire', { needs: unitName(m.needs), by: unitName(unit) }));
  function stackNotes(s: PickState, stack: Stack, rules: Item[]): string[] {
    const mine = overrides.filter(o => o.stack === stack.name);
    return [
      ...stack.overrides.filter(o => on(s, `rule:${o.from.path}`) && !on(s, `rule:${o.to.path}`))
        .map(o => t('web.client.overridesUnchosen', { stack: stack.name, to: o.to.path.slice('rules/'.length) })),
      ...mine.filter(o => !o.valid).map(o => t('web.client.overrideWarning', { file: o.file, heading: o.heading, reason: o.reason })),
      ...(mine.length > 0 && rules.every(r => !on(s, itemKey(r))) ? [t('web.client.overridesStay')] : []),
    ];
  }

  const stepItems = (step: Step) => items.filter(i => stepOf(i) === step);

  /** 단계의 카드(블록 하나에 한 장). 지침은 스택 나무 순서, 나머지는 항목 순서다. */
  function boardCards(s: PickState, step: Step): BoardCard[] {
    const units = new Map<string, Item[]>();
    if (step === 'rules') {
      for (const { stack } of stackRows(catalog.stacks) as { stack: Stack }[]) {
        units.set(`rules/${stack.name}`, items.filter(i => (i.kind === 'rule' || i.kind === 'setup') && i.stack === stack.name && !offBoard(i)));
      }
    } else {
      for (const i of stepItems(step).filter(x => !offBoard(x))) {
        const unit = blockKey(i.id);
        if (unit) units.set(unit, [...(units.get(unit) ?? []), i]);
      }
    }
    const chosen = chosenUnits(s);
    return [...units].map(([unit, its]) => {
      const tier = tierOf(unit, { chosen, required: s.required }) as Tier;
      const entry = entryOf(unit);
      const stack = step === 'rules' ? entry as Stack : null;
      const live = its.filter(i => i.state !== 'blocked');
      const actions = live.map(i => actionOf(i, s.choices[itemKey(i)]));
      const badges: Badge[] = [];
      if (stack?.parent) badges.push({ text: t('web.client.board.under', { parent: unitName(`rules/${stack.parent}`) }), color: 'default' });
      badges.push(...unitBadges(s, unit));
      if (stack && data.project.rootStacks?.includes(stack.name)) badges.push({ text: t('web.client.inRoot'), color: 'default' });
      if (tier !== 'off' && live.length && actions.every(a => a === 'add')) badges.push({ text: t('web.client.board.fresh'), color: 'success' });
      const remove = actions.includes('remove');
      if (remove) badges.push({ text: t('web.client.remove'), color: 'danger' });
      const states = new Map<string, Badge['color']>();
      for (const i of live) {
        if (i.lockState === 'current' || (!i.lockState && ['same', 'missing'].includes(i.state))) continue;
        states.set(stateText(i), stateColor(i));
      }
      for (const [text, color] of states) badges.push({ text, color });
      const nOver = stack ? overrides.filter(o => o.valid && its.some(i => i.id === o.target)).length : 0;
      if (nOver) badges.push({ text: t('web.client.overrideCount', { n: nOver }), color: 'default' });
      const why = unitWhy(unit);
      const when = entry?.when;
      const update = live.filter(i => s.choices[itemKey(i)].checked && updatable(i));
      const overwrite = live.filter(i => s.choices[itemKey(i)].checked && canOverwrite(i));
      const full = stack ? stack.name : unit.slice(unit.indexOf('/') + 1).replace(step === 'agents' ? /\.md$/ : /$^/, '');
      return {
        unit, tier, badges, remove, update, overwrite, title: unitName(unit), label: entry?.label ?? null,
        name: stack?.parent ? stack.name.slice(stack.parent.length + 1) : full,
        cats: [...new Set([...(stack?.categories ?? []), ...its.flatMap(itemCategories)])],
        lines: [
          ...(why ? [{ text: t('web.client.why', { why }), warn: false }] : []),
          ...(when ? [{ text: t('web.client.when', { when }), warn: false }] : []),
          ...(stack ? stackNotes(s, stack, its.filter(i => i.kind === 'rule')) : []).map(text => ({ text, warn: true })),
          ...[...missingNotes(s, unit), ...new Set(its.map(i => i.reason).filter((r): r is string => Boolean(r)))].map(text => ({ text, warn: true })),
        ],
        ancestors: ancestorKeys(unit), text: [unit, unitName(unit), entry?.description, when, why].filter(Boolean).join(' '),
        blocked: !(live.length || (stack && isBundle(unit))),
        summary: stack ? contentSummary(live) : null,
        meta: step === 'mcp' && its[0].build ? t('web.client.fromReadme') : '',
        diff: live.filter(i => ['different', 'moved'].includes(i.state)).map(i => itemKey(i)),
        files: stack ? live.filter(i => update.includes(i) || overwrite.includes(i)) : [],
      };
    });
  }

  return {
    initial, itemCategories, unitName, unitBadges, unitWhy, missingNotes, stateText, stateColor, boardCards, chosenUnits, requiredNow, stepItems,
    hasStep: (step: Step) => step === 'confirm' || stepItems(step).length > 0,
    unitsIn: (units: Iterable<string>, step: Step) => [...units].filter(u => stepOf({ kind: '', id: u }) === step),
    /** 제출하면 바뀌는 항목 */
    actions: (s: PickState) => {
      const out: Record<'add' | 'update' | 'remove', Item[]> = { add: [], update: [], remove: [] };
      for (const i of items) out[actionOf(i, s.choices[itemKey(i)]) as 'add']?.push(i);
      return out;
    },
    /** 왼쪽 칸의 분류 칩 */
    categories: (step: Step) => [...new Set([...stepItems(step).flatMap(itemCategories), ...(step === 'rules' ? catalog.stacks.flatMap(s => s.categories ?? []) : [])])]
      .sort((a, b) => a.localeCompare(b, 'ko')),
    canMove: (card: BoardCard, to: Tier): boolean => canMove(card, to, { fixedKnown: data.fixedKnown }),
    /** 블록을 다른 칸으로 옮긴다. 함께 풀린 블록의 고정은 지운다. */
    move: (prev: PickState, unit: string, tier: Tier) => change(prev, s => {
      const want = applyTier(unit, tier, { chosen: chosenUnits(s), required: s.required });
      if (want.check !== chosenUnits(s).has(unit)) toggleUnit(s, unit, want.check);
      if (want.direct) {
        s.touched.add(unit);
        s.auto.delete(unit);
      }
      if (want.required) s.required.add(unit);
      else s.required.delete(unit);
      const chosen = chosenUnits(s);
      for (const u of s.required) if (!chosen.has(u)) s.required.delete(u);
    }),
    /** 갱신, 덮어쓰기, 사라진 항목의 체크 */
    set: (prev: PickState, list: Item[], field: keyof Choice, value: boolean) => change(prev, s => {
      const before = chosenUnits(s);
      for (const i of list) s.choices[itemKey(i)][field] = value;
      if (field !== 'checked') return;
      const after = chosenUnits(s);
      for (const u of new Set(list.map(i => blockKey(i.id)).filter((k): k is string => Boolean(k)))) {
        s.touched.add(u);
        s.auto.delete(u);
        if (after.has(u) && !before.has(u)) pullRequires(s, [u]);
        if (!after.has(u) && before.has(u)) releaseDeps(s, [u], before);
      }
    }),
  };
}
export type Pick = ReturnType<typeof createPick>;
