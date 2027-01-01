import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Cell, Column, CopyField, Field, Heading, Link, NativeSelect, Row, Table, TableBody, TableHeader, Text, TextInput } from '@develma/ui';
import { Frame, PageHead, type FrameData } from '../Frame.tsx';
import { useT } from '../i18n.tsx';
import { Time } from '../Time.tsx';
import { ErrorAlert, PostForm } from '../parts.tsx';

/** 0.35 까지의 관리자 토큰. 90일 동안만 통한다. */
type Previous = { createdAt: string; expiresAt: string; lastUsedAt: string | null; expired: boolean };
type Token = { id: number; name: string; scope: string; created: string; lastUsed: string | null; /** 폐기한 때. 쓰는 중이면 null */ revoked: string | null };

function IssueForm() {
  const t = useT();
  const scope = useRef<HTMLSelectElement>(null);
  const [admin, setAdmin] = useState(false);
  // 뒤로 가기로 돌아오면 브라우저가 고른 값을 되살린다.
  useEffect(() => setAdmin(scope.current?.value === 'admin'), []);
  const warning = t('web.tokens.adminWarning');
  return (
    <PostForm action="/tokens" className="form">
      <Field label={t('web.tokens.nameLabel')} isRequired><TextInput name="name" required pattern="[A-Za-z0-9._\-]{1,64}" /></Field>
      <Field label={t('web.tokens.scope')}>
        <NativeSelect ref={scope} name="scope" onChange={e => setAdmin(e.target.value === 'admin')}>{['propose', 'read', 'admin'].map(x => <option key={x} value={x}>{x}</option>)}</NativeSelect>
      </Field>
      <div aria-live="polite">{admin && <Alert color="warn">{warning}</Alert>}</div>
      <Button type="submit">{t('web.issue')}</Button>
    </PostForm>
  );
}

/** 이전 관리자 토큰이 언제 끊기는지와, 아직 쓰는 곳이 있는지. */
function PreviousNotice({ expiresAt, lastUsedAt, expired }: Previous) {
  const t = useT();
  if (expired) return <Alert color="warn" title={t('web.tokens.previousExpired')}>{t('web.tokens.previousExpiredBody')}</Alert>;
  const [before, after] = t('web.tokens.previousUsed', { when: '\n' }).split('\n');
  return (
    <Alert color="warn" title={t('web.tokens.previousExpires', { date: expiresAt.slice(0, 10) })}>
      {lastUsedAt === null ? t('web.tokens.previousUnused') : <>{before}<Time at={lastUsedAt} />{after}</>}
    </Alert>
  );
}

/** 토큰 목록과 발급. */
export function Tokens({ frame, rows, previous, error }: { frame: FrameData; rows: Token[]; previous: Previous | null; error: string | null }) {
  const t = useT();
  const revoke = (id: number | string, name: string) => (
    <PostForm action={`/tokens/${id}/revoke`} ask={{ title: t('web.tokens.confirmRevoke', { name }), description: t('web.tokens.revokeDetail'), confirmLabel: t('web.tokens.revoke') }}><Button type="submit" size="sm" color="danger">{t('web.tokens.revoke')}</Button></PostForm>
  );
  // 시각이 부품이라 문구를 그 자리에서 나눈다.
  const revoked = t('web.tokens.revokedOn', { day: '\n' }).split('\n');
  return (
    <Frame frame={frame}>
      <PageHead title={t('web.tokens')} />
      {error && <ErrorAlert>{error}</ErrorAlert>}
      {previous && <PreviousNotice {...previous} />}
      <Text as="p" size="sm" color="muted">{t('web.tokens.intro')}</Text>
      <Table aria-label={t('web.tokens')} narrow="stack">
        <TableHeader>
          <Column isRowHeader>{t('web.tokens.name')}</Column><Column>{t('web.tokens.scope')}</Column><Column>{t('web.tokens.created')}</Column><Column>{t('web.tokens.lastUsed')}</Column>{previous && <Column>{t('web.tokens.expires')}</Column>}<Column>{t('web.tokens.status')}</Column>
        </TableHeader>
        <TableBody renderEmptyState={() => t('web.empty.tokens')}>
          {previous && (
            <Row key="previous" id="previous">
              <Cell nowrap>{t('web.tokens.previousName')}</Cell><Cell nowrap label={t('web.tokens.scope')}>admin</Cell><Cell nowrap label={t('web.tokens.created')}>{t('web.tokens.noExpiry')}</Cell><Cell nowrap label={t('web.tokens.lastUsed')}>{previous.lastUsedAt ? <Time at={previous.lastUsedAt} /> : t('web.tokens.never')}</Cell>
              <Cell nowrap label={t('web.tokens.expires')}>{previous.expired ? t('web.tokens.expired') : previous.expiresAt.slice(0, 10)}</Cell>
              <Cell nowrap label="">{revoke('previous-admin-token', t('web.tokens.previousName'))}</Cell>
            </Row>
          )}
          {rows.map(r => (
            <Row key={r.id} id={r.id}>
              <Cell nowrap>{r.name}</Cell><Cell nowrap label={t('web.tokens.scope')}>{r.scope}</Cell><Cell nowrap label={t('web.tokens.created')}><Time at={r.created} /></Cell><Cell nowrap label={t('web.tokens.lastUsed')}>{r.lastUsed ? <Time at={r.lastUsed} /> : t('web.tokens.never')}</Cell>
              {previous && <Cell nowrap label={t('web.tokens.expires')}>{t('web.tokens.noExpiry')}</Cell>}
              <Cell nowrap label="">
                {r.revoked === null
                  ? revoke(r.id, r.name)
                  : (
                    <PostForm action={`/tokens/${r.id}/delete`} className="chips" ask={{ title: t('web.tokens.confirmDelete', { name: r.name }), confirmLabel: t('web.tokens.delete') }}>
                      <span>{revoked[0]}<Time at={r.revoked} />{revoked[1]}</span><Button type="submit" size="sm" color="neutral">{t('web.tokens.delete')}</Button>
                    </PostForm>
                  )}
              </Cell>
            </Row>
          ))}
        </TableBody>
      </Table>
      <section className="section">
        <Heading level={2} size="title">{t('web.tokens.issueHeading')}</Heading>
        <IssueForm />
      </section>
    </Frame>
  );
}

/** 방금 발급한 토큰. 이 응답에서만 보인다. */
export function TokenIssued({ frame, token }: { frame: FrameData; token: string }) {
  const t = useT();
  return (
    <Frame frame={frame}>
      <PageHead title={t('web.tokens.issued')} />
      <Alert color="warn">{t('web.tokens.copyNow')}</Alert>
      <div className="form"><CopyField value={token} aria-label={t('web.tokens.issued')} className="mono" copyLabel={t('web.tokens.copy')} copiedLabel={t('web.client.copied')} failedLabel={t('web.client.copyFailed')} /></div>
      <p><Link href="/tokens">{t('web.tokens.back')}</Link></p>
    </Frame>
  );
}
