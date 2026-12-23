import { Alert, Badge, Button, Cell, Code, Column, Heading, Link, List, ListItem, Row, Table, TableBody, TableHeader, Text } from '@develma/ui';
import { FileActions, FileView, type FileData } from '../FileView.tsx';
import { BlockName, Frame, PageHead, type Crumb, type FrameData } from '../Frame.tsx';
import { useT } from '../i18n.tsx';
import { MaybeLink } from '../parts.tsx';
import { BlockSide, FileSide, type BlockSideData, type FileSideData } from '../Side.tsx';

type Named = { name: string; label: string | null };
type Section = { href: string; path: string; title: string };
type Child = Named & { href: string; when: string | null };
export type BlockProps = {
  frame: FrameData; block: Named; crumbs: Crumb[]; blocks: BlockSideData; files: FileSideData | null;
  requires: (Named & { href: string | null })[];
  file: FileData | null; archive: string | null;
  /** 파일 목록이 없는 블록(서브에이전트)만 위쪽 단추 줄에 설정을 둔다 */
  settings: { href: string; label: string } | null;
  /** 스택의 README 아래에 두는 것 */
  stack: {
    warnings: { href: string | null; path: string; message: string }[];
    files: { href: string; path: string; load: string | null; when: string; categories: string[] }[];
    setup: string | null; overridesTitle: string; overrides: { from: Section; to: Section }[];
  } | null;
  children: { items: Child[]; add: string | null } | null;
};

function StackExtras({ stack: s }: { stack: NonNullable<BlockProps['stack']> }) {
  const t = useT();
  // 파일마다 분류를 단 스택에서만 분류 칸을 둔다. 스택 분류는 위 칩에 있다.
  const withCategories = s.files.some(f => f.categories.length > 0);
  const section = (x: Section) => <><Link href={x.href}>{x.path}</Link> {t('web.quoted', { title: x.title })}</>;
  return (
    <>
      {s.warnings.length > 0 && <Alert color="warn"><ul>{s.warnings.map((w, i) => <li key={i}><MaybeLink href={w.href}>{w.path}</MaybeLink> — {w.message}</li>)}</ul></Alert>}
      {s.files.length > 0 && (
        <section className="section">
          <Heading level={2} size="title">{t('web.files')}</Heading>
          <Table aria-label={t('web.files')} verticalAlign="top" narrow="stack">
            <TableHeader>
              <Column isRowHeader>{t('web.col.file')}</Column><Column>{t('web.col.load')}</Column><Column>{t('web.col.when')}</Column>
              {withCategories && <Column>{t('web.categories')}</Column>}
            </TableHeader>
            <TableBody>
              {s.files.map(f => (
                <Row key={f.path} id={f.path}>
                  <Cell nowrap><Link href={f.href}>{f.path}</Link></Cell>
                  <Cell label={t('web.col.load')}><Badge color={f.load === null ? 'warn' : f.load === 'always' ? 'primary' : 'default'}>{f.load ?? t('web.warning')}</Badge></Cell>
                  <Cell wide label={t('web.col.when')}>{f.when}</Cell>
                  {withCategories && <Cell label={t('web.categories')}><span className="badges">{f.categories.map(c => <Badge key={c}>{c}</Badge>)}</span></Cell>}
                </Row>
              ))}
            </TableBody>
          </Table>
        </section>
      )}
      {s.setup && <Text as="p">{t('web.setupDocLabel')} <Link href={s.setup}>SETUP.md</Link></Text>}
      {s.overrides.length > 0 && (
        <section className="section">
          <Heading level={2} size="title">{s.overridesTitle}</Heading>
          <Table aria-label={s.overridesTitle} verticalAlign="top" narrow="stack">
            <TableHeader><Column isRowHeader>{t('web.col.ownSection')}</Column><Column>{t('web.col.overridden')}</Column></TableHeader>
            <TableBody>{s.overrides.map((o, i) => <Row key={i} id={i}><Cell wide>{section(o.from)}</Cell><Cell wide label={t('web.col.overridden')}>{section(o.to)}</Cell></Row>)}</TableBody>
          </Table>
        </section>
      )}
    </>
  );
}

function ChildStacks({ items, add }: NonNullable<BlockProps['children']>) {
  const t = useT();
  return (
    <section className="section">
      <Heading level={2} size="title">{t('web.childStacks.title')}</Heading>
      {items.length > 0
        ? <List wrap divider>{items.map(k => <ListItem key={k.name} href={k.href} title={<BlockName name={k.name} label={k.label} />}>{k.when ?? undefined}</ListItem>)}</List>
        : <Text as="p" color="muted">{t('web.childStacks.none')}</Text>}
      {add && <div className="actions"><Button size="sm" color="neutral" href={add}>{t('web.add.child')}</Button></div>}
    </section>
  );
}

/** 블록 상세: 같은 종류 블록 목록, 파일 목록, 고른 파일. */
export function Block(p: BlockProps) {
  const t = useT();
  return (
    <Frame frame={p.frame} side={<><BlockSide {...p.blocks} />{p.files && <FileSide {...p.files} />}</>}>
      <PageHead crumbs={p.crumbs} title={<BlockName {...p.block} />} actions={p.file && <FileActions links={p.file.links} archive={p.archive ?? undefined} settings={p.settings} />} />
      {p.requires.length > 0 && (
        <Text as="p" size="sm" color="muted">
          {t('web.requires.line')} {p.requires.map((r, i) => <span key={r.name}>{i > 0 && ', '}{r.href ? <Link href={r.href}><BlockName name={r.name} label={r.label} /></Link> : <Code size="sm">{r.name}</Code>}</span>)}
        </Text>
      )}
      {p.file && <FileView file={p.file} />}
      {p.stack && <StackExtras stack={p.stack} />}
      {p.children && <ChildStacks {...p.children} />}
    </Frame>
  );
}
