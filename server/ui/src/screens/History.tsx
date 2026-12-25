import { Alert, Badge, Button, Cell, Column, Link, Row, Table, TableBody, TableHeader, Text } from '@develma/ui';
import { Diff } from '../Diff.tsx';
import { Frame, PageHead, type FrameData } from '../Frame.tsx';
import { useT } from '../i18n.tsx';
import { Time } from '../Time.tsx';
import { Fold, MaybeLink, MessageField, Pager, PostForm, type Hidden, type PageOf } from '../parts.tsx';
import { ChangePlace, ChangeSide, type ChangeGroup } from '../Side.tsx';

type Revision = { id: number; at: string; author: string; source: string; message: string; /** 전체 이력은 파일 수, 파일 이력은 그 리비전이 지웠으면 「삭제」 */ note: string };

/** 전체 이력과 파일 하나의 이력. */
export function History({ frame, title, rows, pager, file }: { frame: FrameData; title: string; rows: Revision[]; pager: PageOf; file: { path: string; view: string; /** 되찾을 수 있는 리비전. 관리자가 아니면 비어 있다 */ restorable: number[] } | null }) {
  const t = useT();
  return (
    <Frame frame={frame}>
      <PageHead title={title} actions={file && <Button size="sm" color="neutral" href={file.view}>{t('web.viewFile')}</Button>} />
      <Table aria-label={title} verticalAlign="top" narrow="stack">
        <TableHeader>
          <Column isRowHeader>{t('web.col.revision')}</Column><Column>{t('web.col.time')}</Column><Column>{t('web.col.author')}</Column><Column>{t('web.col.source')}</Column>
          <Column>{t('web.message')}</Column><Column>{file ? t('web.tokens.status') : t('web.col.file')}</Column>
        </TableHeader>
        <TableBody renderEmptyState={() => t('web.empty.history')}>
          {rows.map(r => (
            <Row key={r.id} id={r.id}>
              <Cell nowrap><Link href={`/r/${r.id}`}>r{r.id}</Link></Cell><Cell nowrap label={t('web.col.time')}><Time at={r.at} seconds /></Cell><Cell nowrap label={t('web.col.author')}>{r.author}</Cell><Cell nowrap label={t('web.col.source')}>{r.source}</Cell>
              <Cell wide label={t('web.message')}>{r.message}</Cell><Cell nowrap label={file ? t('web.tokens.status') : t('web.col.file')}>{r.note}</Cell>
            </Row>
          ))}
        </TableBody>
      </Table>
      <Pager {...pager} />
      {file && file.restorable.length > 0 && (
        <Fold summary={t('web.restore')} className="manage">
          <div className="actions">
            {file.restorable.map(rev => <PostForm key={rev} action="/revert" hidden={{ kind: 'file', path: file.path, rev }}><Button type="submit" size="sm" color="neutral">{t('web.revertTo', { rev })}</Button></PostForm>)}
          </div>
        </Fold>
      )}
    </Frame>
  );
}

type Change = { kind: string; path: string; href: string | null; history: string; /** 바이너리면 null */ diff: string | null; binary: string };

/** 리비전 하나: 바뀐 파일 목록과 고른 파일의 차이. */
export function Revision({ frame, id, at, meta, message, canRevert, groups, change }: { frame: FrameData; id: number; at: string; meta: string; message: string; canRevert: boolean; groups: ChangeGroup[]; change: Change | null }) {
  const t = useT();
  return (
    <Frame frame={frame} side={<ChangeSide groups={groups} />}>
      <PageHead title={`r${id}`} actions={canRevert && <PostForm action="/revert" hidden={{ kind: 'revision', rev: id }}><Button type="submit" size="sm" color="neutral">{t('web.revertRevision')}</Button></PostForm>} />
      <Text as="p" size="sm" color="muted"><Time at={at} seconds /> · {meta}</Text>
      <Text as="p">{message}</Text>
      {change && (
        <section className="section">
          <ChangePlace groups={groups} />
          <div className="chips"><Badge>{change.kind}</Badge><strong className="path"><MaybeLink href={change.href}>{change.path}</MaybeLink></strong><Link href={change.history} size="sm">{t('web.nav.history')}</Link></div>
          {change.diff === null ? <Text as="p" color="muted">{change.binary}</Text> : <Diff text={change.diff} />}
        </section>
      )}
    </Frame>
  );
}

/** 되돌리기 전에 무엇이 바뀌는지 보이고 확인을 받는다. form 이 없으면 바뀔 것이 없는 것이다. */
export function Revert({ frame, title, deletes, diff, binary, plan, later, form }: {
  frame: FrameData; title: string; deletes: string | null; diff: string | null; binary: string | null; plan: { path: string; to: string }[]; later: string[]; form: { hidden: Hidden; message: string; restore?: boolean } | null;
}) {
  const t = useT();
  return (
    <Frame frame={frame}>
      <PageHead title={title} />
      {!form && <><Alert>{t('web.revertNoop')}</Alert><p><Link href="/history">{t('web.backHistory')}</Link></p></>}
      {deletes && <Alert color="warn">{deletes}</Alert>}
      {diff !== null && <Diff text={diff} />}
      {binary && <Text as="p" color="muted">{binary}</Text>}
      {plan.length > 0 && <ul className="plan">{plan.map(p => <li key={p.path}>{p.path}: {p.to}</li>)}</ul>}
      {later.length > 0 && <Alert color="warn" title={t('web.revertLater')}><ul>{later.map(p => <li key={p}>{p}</li>)}</ul></Alert>}
      {form && (
        <PostForm action="/revert" hidden={{ ...form.hidden, confirmed: 1 }} className="form">
          <MessageField required={false} placeholder={form.message} />
          <Button type="submit">{t(form.restore ? 'web.restoreButton' : 'web.revert')}</Button>
        </PostForm>
      )}
    </Frame>
  );
}
