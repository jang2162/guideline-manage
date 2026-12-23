import { Badge, Button, Code, Link, Text } from '@develma/ui';
import { useT } from './i18n.tsx';
import { ManageForms } from './parts.tsx';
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

const Field = ({ field: f }: { field: FileData['fields'][number] }) => {
  if (f.key === 'load') return f.values.map(v => <Badge key={v} color={v === 'always' ? 'primary' : 'default'}>{v}</Badge>);
  if (f.key === 'categories') return f.values.map(v => <Badge key={v}>{v}</Badge>);
  return <Text size="sm"><strong>{f.key}</strong> {f.values.join(', ')}</Text>;
};

/** 파일 하나: 경로와 머리말 칩, 본문(렌더링한 것, 원문, 바이너리 안내), 이름 바꾸기와 삭제. */
export function FileView({ file: f }: { file: FileData }) {
  const t = useT();
  return (
    <>
      <div className="chips file-meta">
        <Code size="sm">{f.path}</Code>
        {f.fields.map(x => <Field key={x.key} field={x} />)}
        <Text size="sm" color="muted">{t('web.lastChange')} <Link href={`/r/${f.last.id}`}>r{f.last.id}</Link> · {f.last.author} · {f.last.message}</Text>
      </div>
      {f.kind === 'md' ? <Slot name="file" className="doc" /> : f.kind === 'text' ? <Slot name="file" as="pre" className="raw" /> : <Text as="p">{t('web.binary', { n: f.bytes })}</Text>}
      {f.manage && <ManageForms path={f.path} />}
    </>
  );
}
