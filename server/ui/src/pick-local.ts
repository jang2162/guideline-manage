// 개인 폼(pick --local)의 상태와 판정. DOM 을 만지지 않는다. 고르는 규칙은 서버, CLI 와 함께 쓰는 cli/src/selection.js 를 그대로 부른다.
// 블록마다 켬과 끔이고, 프로젝트 선택과의 차이(더함, 뺌)로 기록한다. 서버가 제출 때 같은 함수로 다시 계산한다.
import { missingRequires, personalBasis, personalChoices, personalSelection, personalTurn, requiresOf, stackRows, stepOf } from '../../../cli/src/selection.js';
import { ancestorKeys } from '../../../cli/src/blocks.js';
import type { T } from './i18n.tsx';
import { nameOf, type Entry, type PickData, type Stack, type Step } from './pick-state.ts';

export type Personal = { chosen: string[]; required: string[]; add: string[]; remove: string[]; preset: string; role: string | null; project?: string[] };
export type LocalData = PickData & { personal: Personal };
export type LocalState = { choices: Record<string, string>; notes: string[]; saveDefault: boolean };
export type LocalRow = {
  unit: string; depth: number; name: string; label: string | null; cats: string[]; when: string | null; recommended: boolean; warns: string[];
  /** 고정이라 바꿀 수 없으면 그 이유. 블록 자신이 고정이면 묶음 제목에 있으므로 빈 글 */ locked: string | null; on: boolean; /** 어디서 온 것인가(기본, 내 공통 선택) */ basis: string | null; change: 'add' | 'remove' | null;
};
type Unit = { unit: string; entry: Entry };

export function createLocal(data: LocalData, t: T) {
  const { catalog, personal } = data;
  const basis = personalBasis(personal) as { inProject: Set<string>; guarded: Set<string> };
  const requires = requiresOf(catalog);
  const unitName = (unit: string) => nameOf(catalog, unit);
  const stackKeys = [...new Set([...catalog.stacks.map(s => `rules/${s.name}`), ...basis.inProject])].filter(k => k.startsWith('rules/'));

  function units(step: Step): Unit[] {
    if (step === 'rules') return (stackRows(catalog.stacks) as { stack: Stack }[]).map(({ stack }) => ({ unit: `rules/${stack.name}`, entry: stack }));
    const list: Entry[] = ({ mcp: catalog.mcp, agents: catalog.subagents, skills: catalog.skills } as Record<string, Entry[]>)[step] ?? [];
    return list.map(entry => ({ unit: step === 'agents' ? `agents/${entry.name}.md` : `${step}/${entry.name}`, entry }));
  }
  const result = (s: LocalState) => personalSelection({ personal, choices: s.choices }) as { add: string[]; remove: string[] };
  /** 개인 선택을 입힌 뒤 받는 블록 */
  function received(sel: { add: string[]; remove: string[] }) {
    const out = new Set([...basis.inProject].filter(k => !sel.remove.includes(k)));
    for (const k of sel.add) out.add(k);
    return out;
  }
  // 역할 폼은 프로젝트의 것(기본)과 내 공통 선택이 더한 것을 가른다. 프로젝트만의 선택이 없으면(옛 CLI) 모두 기본이다.
  const ofProject = personal.role && personal.project ? personalBasis({ chosen: personal.project, required: [] }).inProject as Set<string> : null;
  const basisText = (unit: string) => t(ofProject && !ofProject.has(unit) ? 'web.client.personal.commonTag' : 'web.client.personal.defaultTag');

  function turnNote(n: { key: string; by: string; needs: string; n: number }): string {
    if (n.key === 'ancestorAdded') return t('web.client.personal.ancestorAdded', { by: unitName(n.by), needs: unitName(n.needs) });
    if (n.key === 'ancestorKept') return t('web.client.personal.ancestorKept', { by: unitName(n.by), needs: unitName(n.needs) });
    return n.key === 'childrenRemoved' ? t('web.client.personal.childrenRemoved', { n: n.n }) : t('web.client.personal.childrenReset', { n: n.n });
  }

  return {
    // 미리 체크: 이 프로젝트의 내 개인 선택이나 내 기본값. 의미 없는 것(프로젝트에 이미 있는 더함 등)은 버린다.
    initial: { choices: personalChoices(personal), notes: [], saveDefault: false } as LocalState,
    unitName, result, received, guarded: basis.guarded, inProject: basis.inProject,
    hasStep: (step: Step) => step === 'confirm' || units(step).length > 0,
    countIn: (keys: Iterable<string>, step: Step) => [...keys].filter(u => stepOf({ kind: '', id: u }) === step).length,
    categories: (step: Step) => [...new Set(units(step).flatMap(x => x.entry.categories ?? []))].sort((a, b) => a.localeCompare(b, 'ko')),
    turn: (s: LocalState, unit: string, on: boolean): LocalState => {
      const r = personalTurn({ personal, choices: s.choices, unit, on, stackKeys });
      return { ...s, choices: r.choices, notes: (r.notes as Parameters<typeof turnNote>[0][]).map(turnNote) };
    },
    /** 단계의 줄: 고정인 것과 켜고 끄는 것. 분류로 거를 때는 보일 스택의 조상도 보인다. */
    rows(s: LocalState, step: Step, cat: string | null): { fixed: LocalRow[]; toggles: LocalRow[]; hidden: number } {
      const all = units(step);
      const shown = new Set(all.filter(x => !cat || (x.entry.categories ?? []).includes(cat)).flatMap(x => [x.unit, ...(ancestorKeys(x.unit) as string[])]));
      const visible = all.filter(x => shown.has(x.unit));
      const sel = result(s);
      const got = received(sel);
      const missing = missingRequires(got, requires) as { unit: string; needs: string }[];
      const toRows = (list: Unit[]) => {
        const here = new Set(list.map(x => x.unit));
        return list.map(({ unit, entry }): LocalRow => {
          const parent = (entry as Stack).parent;
          return {
            unit, depth: (ancestorKeys(unit) as string[]).filter(a => here.has(a)).length, name: parent ? entry.name.slice(parent.length + 1) : entry.name, label: entry.label ?? null,
            cats: entry.categories ?? [], when: entry.when ?? null, recommended: Object.hasOwn(data.recommend, unit),
            warns: missing.filter(m => m.unit === unit).map(m => t('web.client.missingRequire', { needs: unitName(m.needs), by: unitName(unit) })),
            locked: basis.guarded.has(unit) ? ((personal.required ?? []).includes(unit) ? '' : t('web.client.personal.lockedAncestor')) : null,
            on: got.has(unit), basis: basis.inProject.has(unit) ? basisText(unit) : null, change: sel.add.includes(unit) ? 'add' : sel.remove.includes(unit) ? 'remove' : null,
          };
        });
      };
      return { fixed: toRows(visible.filter(x => basis.guarded.has(x.unit))), toggles: toRows(visible.filter(x => !basis.guarded.has(x.unit))), hidden: all.length - visible.length };
    },
  };
}
export type Local = ReturnType<typeof createLocal>;
