import { Button, Code, Link, Text } from '@develma/ui';
import { useT } from './i18n.tsx';
import { Slot } from './slots.tsx';

export type FileData = {
  path: string; kind: 'md' | 'text' | 'binary'; bytes: number; fields: { key: string; values: string[] }[];
  last: { id: number; author: string; message: string }; manage: boolean;
  links: { edit: string | null; toggle: { href: string; toRaw: boolean } | null; history: string; raw: string };
};

/** 파일 화면의 제목 옆 단추들. */
export function FileActions({ links, archive, settings }: { links: FileData['links']; archive?: string; settings?: { href: string; label: string } | null }) {
  const t = useT();
  return (
    <div className="actions">
      {links.edit && <Button size="sm" href={links.edit}>{t('web.edit')}</Button>}
      {links.toggle && <Button size="sm" color="neutral" href={links.toggle.href}>{t(links.toggle.toRaw ? 'web.raw' : 'web.rendered')}</Button>}
      <Button size="sm" color="neutral" href={links.history}>{t('web.nav.history')}</Button>
      <Button size="sm" color="neutral" href={links.raw}>{t('web.download')}</Button>
      {archive && <Button size="sm" color="neutral" href={archive}>{t('web.archive')}</Button>}
      {settings && <Button size="sm" color="neutral" href={settings.href}>{settings.label}</Button>}
    </div>
  );
}

/** 화면의 다른 자리(제목, 필요한 블록 줄)에 이미 있는 머리말. 원문에는 그대로 보인다. */
const SHOWN = ['name', 'label', 'requires'];

const Field = ({ field: f }: { field: FileData['fields'][number] }) => {
  const t = useT();
  const load = f.key === 'load' && ['always', 'reference'].includes(f.values[0]);
  if (load || f.key === 'categories') return <Text size="sm">{load ? t(`web.load.${f.values[0]}`) : f.values.join(', ')}</Text>;
  return <Text size="sm"><strong>{f.key === 'when' ? t('web.col.when') : f.key}</strong> {f.values.join(', ')}</Text>;
};

/** 파일 하나: 경로와 머리말 칩, 본문(렌더링한 것, 원문, 바이너리 안내), 이름 바꾸기와 삭제는 화면의 맨 아래라 부르는 쪽이 둔다. */
export function FileView({ file: f }: { file: FileData }) {
  const t = useT();
  return (
    <>
      <div className="chips file-meta">
        <Code size="sm">{f.path}</Code>
        {f.fields.filter(x => !SHOWN.includes(x.key)).map(x => <Field key={x.key} field={x} />)}
        <Text size="sm" color="muted">{t('web.lastChange')} <Link href={`/r/${f.last.id}`}>r{f.last.id}</Link> · {f.last.author} · {f.last.message}</Text>
      </div>
      {f.kind === 'md' ? <Slot name="file" className="doc" /> : f.kind === 'text' ? <Slot name="file" as="pre" className="raw" /> : <Text as="p">{t('web.binary', { n: f.bytes })}</Text>}
    </>
  );
}
