import { useMemo } from 'react';
import { DiffView, parseUnifiedDiff } from '@develma/ui';
import { useT } from './i18n.tsx';

/** unified diff 를 보인다. 들여쓰기가 뜻인 글이라 꺾지 않고, 80줄이 넘으면 나머지를 접는다. `---` 와 `+++` 줄은 어느 쪽이 무엇인지 알려 주므로 남긴다. */
export function Diff({ text }: { text: string }) {
  const t = useT();
  const rows = useMemo(() => parseUnifiedDiff(text, { keepSides: true }), [text]);
  return (
    <DiffView
      rows={rows} wrap={false} maxRows={80} moreLabel={n => t('web.diff.more', { n })} emptyLabel={t('web.noDiff')}
      addedLabel={t('web.diff.added')} removedLabel={t('web.diff.removed')} unchangedLabel={t('web.diff.same')}
    />
  );
}
