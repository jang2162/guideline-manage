import { Text } from '@develma/ui';
import { useT } from './i18n.tsx';
import { Fold } from './parts.tsx';

const LIMIT = 80;
const kind = (l: string) => (/^(\+\+\+|---|@@)/.test(l) ? 'head' : l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : undefined);
const Lines = ({ lines }: { lines: string[] }) => <pre className="diff" tabIndex={0}>{lines.map((l, i) => <span key={i} data-kind={kind(l)}>{l || ' '}</span>)}</pre>;

/**
 * unified diff 를 색칠한다. 80줄이 넘으면 나머지를 접는다.
 * TODO: @develma/ui 0.9.0 의 DiffView 로 바꾸고 이 파일과 style.css 의 .diff 를 지운다. 0.8.0 에는 없다.
 */
export function Diff({ text }: { text: string }) {
  const t = useT();
  if (!text) return <Text as="p" color="muted">{t('web.noDiff')}</Text>;
  const lines = text.split('\n');
  const rest = lines.slice(LIMIT);
  return (
    <div>
      <Lines lines={lines.slice(0, LIMIT)} />
      {rest.length > 0 && <Fold summary={t('web.diff.more', { n: rest.length })}><Lines lines={rest} /></Fold>}
    </div>
  );
}
