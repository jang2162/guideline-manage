import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Cell, Column, CopyField, Field, Heading, Link, NativeSelect, Row, Table, TableBody, TableHeader, Text, TextInput } from '@develma/ui';
import { Frame, PageHead, type FrameData } from '../Frame.tsx';
import { useT } from '../i18n.tsx';
import { Time } from '../Time.tsx';
import { ErrorAlert, PostForm } from '../parts.tsx';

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

/** 토큰 목록과 발급. */
export function Tokens({ frame, rows, error }: { frame: FrameData; rows: Token[]; error: string | null }) {
  const t = useT();
  // 시각이 부품이라 문구를 그 자리에서 나눈다.
  const revoked = t('web.tokens.revokedOn', { day: '\n' }).split('\n');
  return (
    <Frame frame={frame}>
      <PageHead title={t('web.tokens')} />
      {error && <ErrorAlert>{error}</ErrorAlert>}
      <Text as="p" size="sm" color="muted">{t('web.tokens.intro')}</Text>
      <Table aria-label={t('web.tokens')} narrow="stack">
        <TableHeader>
          <Column isRowHeader>{t('web.tokens.name')}</Column><Column>{t('web.tokens.scope')}</Column><Column>{t('web.tokens.created')}</Column><Column>{t('web.tokens.lastUsed')}</Column><Column>{t('web.tokens.status')}</Column>
        </TableHeader>
        <TableBody renderEmptyState={() => t('web.empty.tokens')}>
          {rows.map(r => (
            <Row key={r.id} id={r.id}>
              <Cell nowrap>{r.name}</Cell><Cell nowrap label={t('web.tokens.scope')}>{r.scope}</Cell><Cell nowrap label={t('web.tokens.created')}><Time at={r.created} /></Cell><Cell nowrap label={t('web.tokens.lastUsed')}>{r.lastUsed ? <Time at={r.lastUsed} /> : t('web.tokens.never')}</Cell>
              <Cell nowrap label="">
                {r.revoked === null
                  ? <PostForm action={`/tokens/${r.id}/revoke`} ask={{ title: t('web.tokens.confirmRevoke', { name: r.name }), description: t('web.tokens.revokeDetail'), confirmLabel: t('web.tokens.revoke') }}><Button type="submit" size="sm" color="danger">{t('web.tokens.revoke')}</Button></PostForm>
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
