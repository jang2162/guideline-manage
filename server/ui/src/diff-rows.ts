import type { DiffRow } from '@develma/ui';

/**
 * 파일 하나의 unified diff(cli/src/diff.js 의 unifiedDiff)를 DiffView 의 줄로 바꾼다. parse 는 ui 의 parseUnifiedDiff 다.
 * ui 는 파일이 하나면 `---` 와 `+++` 줄을 빼는데, 그 줄이 어느 쪽이 무엇인지 알려 주므로 앞에 둔다.
 * 「파일 끝 줄바꿈만 다름」 처럼 `@@` 가 없는 글은 ui 가 아무 줄도 내지 않는다. 다른데 같다고 보이지 않게 줄마다 그대로 옮긴다.
 */
export function diffRows(text: string, parse: (text: string) => DiffRow[]): DiffRow[] {
  if (!text) return [];
  const lines = text.replace(/\n$/, '').split('\n');
  const named = lines[0].startsWith('--- ') && lines[1]?.startsWith('+++ ') ? 2 : 0;
  const head = lines.slice(0, named).map((line): DiffRow => ({ kind: 'gap', text: line }));
  if (lines.some(l => l.startsWith('@@'))) return [...head, ...parse(text)];
  return [...head, ...lines.slice(named).map((line): DiffRow => (line[0] === '+' ? { kind: 'added', text: line.slice(1) } : line[0] === '-' ? { kind: 'removed', text: line.slice(1) } : { kind: 'gap', text: line }))];
}
