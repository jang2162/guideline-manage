import { Alert, Badge, Button, Cell, Chip, Column, EmptyState, Link, Row, Table, TableBody, TableHeader, Text, Textarea, TextInput } from '@develma/ui';
import { Diff } from '../Diff.tsx';
import { Frame, PageHead, type Crumb, type FrameData } from '../Frame.tsx';
import { useT } from '../i18n.tsx';
import { Time } from '../Time.tsx';
import { Pager, PostForm, type PageOf } from '../parts.tsx';
import { ChangePlace, ChangeSide, type ChangeGroup } from '../Side.tsx';

type ListRow = { id: number; title: string; project: string; author: string; status: string; at: string; files: number };

export function Proposals({ frame, filters, rows, pager }: { frame: FrameData; filters: { label: string; href: string; on: boolean }[]; rows: ListRow[]; pager: PageOf }) {
  const t = useT();
  // 상태 하나만 보는 중이면 모든 줄이 같은 값이다.
  const all = filters.at(-1)?.on;
  return (
    <Frame frame={frame}>
      <PageHead title={t('web.nav.proposals')} />
      <nav className="chips" aria-label={t('web.tokens.status')}>{filters.map(f => <Chip key={f.href} href={f.href} isSelected={f.on}>{f.label}</Chip>)}</nav>
      {rows.length > 0 ? (
        <Table aria-label={t('web.nav.proposals')} verticalAlign="top" narrow="stack">
          <TableHeader>
            <Column>{t('web.proposal.colNo')}</Column><Column isRowHeader>{t('web.proposal.colTitle')}</Column><Column>{t('web.proposal.colProject')}</Column><Column>{t('web.proposal.colBy')}</Column>
            {all && <Column>{t('web.tokens.status')}</Column>}<Column>{t('web.proposal.colWhen')}</Column><Column>{t('web.col.file')}</Column>
          </TableHeader>
          <TableBody>
            {rows.map(r => (
              <Row key={r.id} id={r.id}>
                <Cell nowrap label={t('web.proposal.colNo')}>#{r.id}</Cell><Cell wide><Link href={`/proposals/${r.id}`}>{r.title}</Link></Cell>
                <Cell nowrap label={t('web.proposal.colProject')}>{r.project}</Cell><Cell nowrap label={t('web.proposal.colBy')}>{r.author}</Cell>{all && <Cell nowrap label={t('web.tokens.status')}>{r.status}</Cell>}
                <Cell nowrap label={t('web.proposal.colWhen')}><Time at={r.at} /></Cell><Cell nowrap label={t('web.col.file')}>{r.files}</Cell>
              </Row>
            ))}
          </TableBody>
        </Table>
      ) : <EmptyState title={t('web.proposal.none')} />}
      <Pager {...pager} />
    </Frame>
  );
}

type Change = {
  path: string; kind: string; /** 바이너리면 null */ diff: string | null; binary: string;
  /** 예전 내용으로 되돌리는 제안이면 그 리비전 */ revertsTo: number | null;
  /** 원본이 바뀌어 합친 결과와 지금 원본의 차이 */ merged: string | null; conflict: string | null; same: boolean; edit: string | null;
};

/** 제안 하나: 바뀐 파일 목록, 전체 수락과 거절, 고른 파일의 차이. */
export function Proposal({ frame, id, title, crumbs, meta, at, revision, summary, description, rejectedNote, outdated, pending, canAccept, groups, change: c }: {
  frame: FrameData; id: number; title: string; crumbs: Crumb[]; meta: string; at: string; /** 수락해 만들어진 리비전 */ revision: number | null; summary: string; description: string; rejectedNote: string | null;
  outdated: boolean; pending: boolean; canAccept: boolean; groups: ChangeGroup[]; change: Change | null;
}) {
  const t = useT();
  return (
    <Frame frame={frame} side={<ChangeSide groups={groups} />}>
      <PageHead title={title} crumbs={crumbs} />
      <Text as="p" size="sm" color="muted">{meta} · <Time at={at} />{revision !== null && <> · <Link href={`/r/${revision}`}>r{revision}</Link></>} · {summary}</Text>
      {description && <Text as="p" className="note">{description}</Text>}
      {rejectedNote !== null && <Alert color="warn">{rejectedNote}</Alert>}
      {outdated && <Alert color="danger">{t('web.proposal.outdated')}</Alert>}
      {pending && (
        <div className="actions">
          <PostForm action={`/proposals/${id}/accept`}><Button type="submit" disabled={!canAccept}>{t('web.proposal.accept')}</Button></PostForm>
          <PostForm action={`/proposals/${id}/reject`} className="actions" ask={{ title: t('web.proposal.confirmReject'), description: t('web.proposal.rejectDetail'), confirmLabel: t('web.proposal.reject') }}>
            {/* 글 칸의 Enter 는 폼의 첫 제출 버튼을 누른다. 꺼 두면 아무 일도 없다. Safari 의 두벌식은 조합을 알리지 않아 글자를 정하는 Enter 를 키로 가를 수 없다. */}
            <button type="submit" disabled hidden />
            <TextInput name="note" aria-label={t('web.proposal.rejectReason')} placeholder={t('web.proposal.rejectReason')} />
            <Button type="submit" color="danger">{t('web.proposal.reject')}</Button>
          </PostForm>
        </div>
      )}
      {c && (
        <section className="section">
          <ChangePlace groups={groups} />
          <div className="chips"><Badge>{c.kind}</Badge><strong className="path mono">{c.path}</strong></div>
          {c.revertsTo !== null && <Alert color="warn">{t('web.proposal.revertsOld', { rev: c.revertsTo })}</Alert>}
          {c.merged !== null && <><Alert color="warn">{t('web.proposal.merged')}</Alert><Diff text={c.merged} /></>}
          {c.conflict !== null && <Alert color="danger">{c.conflict}</Alert>}
          {c.same && <Text as="p" color="muted">{t('web.proposal.alreadySame')}</Text>}
          {c.diff === null ? <Text as="p" color="muted">{c.binary}</Text> : <Diff text={c.diff} />}
          {pending && (
            <div className="actions">
              {c.edit && <Button href={c.edit} size="sm" color="neutral">{t('web.proposal.edit')}</Button>}
              <PostForm action={`/proposals/${id}/drop`} hidden={{ path: c.path }} ask={{ title: t('web.proposal.confirmDrop', { path: c.path }), description: t('web.proposal.dropDetail'), confirmLabel: t('web.proposal.drop') }}>
                <Button type="submit" size="sm" color="neutral">{t('web.proposal.drop')}</Button>
              </PostForm>
            </div>
          )}
        </section>
      )}
    </Frame>
  );
}

export function ProposalEdit({ frame, id, title, crumbs, path, content, hint }: { frame: FrameData; id: number; title: string; crumbs: Crumb[]; path: string; content: string; hint: string }) {
  const t = useT();
  return (
    <Frame frame={frame}>
      <PageHead title={title} crumbs={crumbs} />
      <Text as="p" size="sm" color="muted">{hint}</Text>
      <PostForm action={`/proposals/${id}/edit`} hidden={{ path }} className="edit-form">
        <Textarea name="content" aria-label={t('web.edit.content')} defaultValue={content} spellCheck={false} rows={26} className="mono" />
        <div className="actions"><Button type="submit">{t('web.save')}</Button><Button href={`/proposals/${id}?file=${encodeURIComponent(path)}`} color="neutral" buttonStyle="plain">{t('web.cancel')}</Button></div>
      </PostForm>
    </Frame>
  );
}
