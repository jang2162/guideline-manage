import { Button, EmptyState, List, ListItem, Text } from '@develma/ui';
import { FileActions, FileView, type FileData } from '../FileView.tsx';
import { Frame, PageHead, type FrameData } from '../Frame.tsx';
import { useT } from '../i18n.tsx';
import { ManageForms, useCurrentInView } from '../parts.tsx';

type DocLink = { path: string; title: string; href: string; current: boolean };

const DocList = ({ docs }: { docs: DocLink[] }) => <List size="sm">{docs.map(d => <ListItem key={d.path} href={d.href} isCurrent={d.current} title={d.title}>{d.path}</ListItem>)}</List>;

/** 문서: 사람이 읽는 문서와, 에이전트도 읽는 문서. */
export function Docs({ frame, title, plain, agents, add, file }: { frame: FrameData; title: string; plain: DocLink[]; agents: DocLink[]; add: string | null; file: FileData | null }) {
  const t = useT();
  const inView = useCurrentInView<HTMLElement>();
  const side = (
    <aside className="side blocks" aria-label={t('web.tab.docs')} ref={inView}>
      <DocList docs={plain} />
      {agents.length > 0 && <><Text as="p" size="sm" color="muted" weight="semibold">{t('web.docs.forAgents')}</Text><DocList docs={agents} /></>}
      {add && <Button size="sm" color="neutral" href={add}>{t('web.docs.add')}</Button>}
    </aside>
  );
  return (
    <Frame frame={frame} side={side}>
      <PageHead title={title} actions={file && <FileActions links={file.links} />} />
      {file ? <><FileView file={file} />{file.manage && <ManageForms path={file.path} />}</> : <EmptyState title={t('web.empty.docs')} />}
    </Frame>
  );
}
