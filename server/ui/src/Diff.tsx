import { Text } from '@develma/ui';
import { useT } from './i18n.tsx';

const kind = (l: string) => (/^(\+\+\+|---|@@)/.test(l) ? 'head' : l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : undefined);

/** unified diff 를 색칠한다. @develma/ui 에 바뀐 곳 표시 부품이 나오면(만드는 중) 이 파일과 style.css 의 .diff 를 지운다. */
export function Diff({ text }: { text: string }) {
  const t = useT();
  if (!text) return <Text as="p" color="muted">{t('web.noDiff')}</Text>;
  return <pre className="diff" tabIndex={0}>{text.split('\n').map((l, i) => <span key={i} data-kind={kind(l)}>{l || ' '}</span>)}</pre>;
}
