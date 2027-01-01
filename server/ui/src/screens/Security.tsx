import { useEffect, useId, useState, type ReactNode } from 'react';
import { Alert, Button, ConfirmDialog, Dialog, Heading, List, ListItem, Text } from '@develma/ui';
import { useAuthRequest, useConfirmation, useEnrollment, useSecurity, type AuthClient, type AuthError, type SecurityOverview } from '@sillplate/auth/react';
import { toLogin, useAuthClient } from '../account/client.tsx';
import { ChangePassword, ConfirmIdentity } from '../account/dialogs.tsx';
import { TotpForm } from '../account/Enrollment.tsx';
import { RecoveryCodes } from '../account/RecoveryCodes.tsx';
import { Frame, PageHead, type FrameData } from '../Frame.tsx';
import { useT, type T } from '../i18n.tsx';
import { Time } from '../Time.tsx';

type Passkey = SecurityOverview['passkeys'][number];
/** 되돌릴 수 없어 묻고 하는 일. */
type Asking = { kind: 'totp' } | { kind: 'codes' } | { kind: 'passkey'; passkey: Passkey };

/** 로그인한 사람의 비밀번호, 인증 앱, 복구 코드, 패스키. */
export function Security({ frame }: { frame: FrameData }) {
  const t = useT();
  const client = useAuthClient();
  const { overview, error, reload } = useSecurity({ client });
  useEffect(() => { if (error?.kind === 'unauthenticated') toLogin(); }, [error]);
  return (
    <Frame frame={frame}>
      <PageHead title={t('web.auth.security.title')} />
      <noscript><p className="note">{t('web.auth.noScript')}</p></noscript>
      {error && error.kind !== 'unauthenticated' && <><Alert color="danger" live="assertive">{error.message}</Alert><div><Button color="neutral" onClick={() => void reload()}>{t('web.auth.retry')}</Button></div></>}
      {!overview && !error && <Text as="p" color="muted" className="needs-script">{t('web.auth.loading')}</Text>}
      {overview && <Settings client={client} username={frame.account ?? ''} overview={overview} reload={reload} />}
    </Frame>
  );
}

/** 글 사이에 시각을 넣는다. 시각은 보는 사람의 시간대로 바뀌는 부품이다. */
function WithTime({ text, name, at }: { text: string; name: string; at: string }) {
  const t = useT();
  const [before, after] = t(text, { [name]: '\n' }).split('\n');
  return <>{before}<Time at={at} />{after}</>;
}

function Settings({ client: plain, username, overview, reload }: { client: AuthClient; username: string; overview: SecurityOverview; reload: () => Promise<void> }) {
  const t = useT();
  // 바꾸는 요청은 모두 이 client 로 보낸다. 로그인한 지 오래됐으면 본인 확인 창이 뜨고, 확인하면 하던 일이 이어진다.
  const confirmation = useConfirmation({ client: plain });
  const { client } = confirmation;
  const enrollment = useEnrollment({
    methods: overview.addable, client, onExpired: toLogin,
    onDone: () => {
      enrollment.back();
      void reload();
    },
  });
  const [changing, setChanging] = useState(false);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const removeTotp = useAuthRequest(client.removeTotp, () => void reload());
  const removePasskey = useAuthRequest(client.removePasskey, () => void reload());
  const newCodes = useAuthRequest(client.newRecoveryCodes, made => {
    setCodes(made);
    void reload();
  });

  const { totp, passkeys, enabled, required, recoveryCodesLeft, addable } = overview;
  const ways = passkeys.length + (totp ? 1 : 0);
  // 필수인 서버에서는 마지막 수단을 뺄 수 없다.
  const keepsLast = required && ways <= 1;
  const busy = [removeTotp, removePasskey, newCodes, enrollment].some(r => r.busy);
  // 그만둔 본인 확인은 오류로 보이지 않는다. 스스로 닫은 것이다.
  const problem = [removeTotp.error, removePasskey.error, newCodes.error, enrollment.step === 'choose' ? enrollment.error : null].find((e): e is AuthError => e !== null && e.kind !== 'confirmation_required');
  useEffect(() => { if (problem?.kind === 'unauthenticated') toLogin(); }, [problem]);

  const ask = (what: Asking) => {
    for (const r of [removeTotp, removePasskey, newCodes]) r.clear();
    setAsking(what);
  };
  const act = (what: Asking) => {
    setAsking(null);
    if (what.kind === 'totp') void removeTotp.submit();
    else if (what.kind === 'codes') void newCodes.submit();
    else void removePasskey.submit(what.passkey.id);
  };
  const small = (label: string, onClick: () => void, more: { color?: 'neutral' | 'danger'; name?: string } = {}) => <Button size="sm" color={more.color ?? 'neutral'} disabled={busy} aria-label={more.name} onClick={onClick}>{label}</Button>;

  return (
    <>
      {problem && <Alert color="danger" live="assertive">{problem.message}</Alert>}
      <Section title={t('web.auth.password')}>
        <ListItem title={t('web.auth.password')} action={small(t('web.auth.change'), () => setChanging(true))}>{t('web.auth.security.passwordHint')}</ListItem>
      </Section>
      <Section title={t('web.auth.second.title')} note={keepsLast ? t('web.auth.security.required') : undefined}>
        <ListItem
          title={t('web.auth.totp.name')}
          action={(
            <div className="chips">
              {addable.includes('totp') && small(t(totp ? 'web.auth.change' : 'web.auth.register'), () => void enrollment.startTotp())}
              {totp && !keepsLast && small(t('web.auth.security.turnOff'), () => ask({ kind: 'totp' }), { color: 'danger' })}
            </div>
          )}
        >
          {totp ? <WithTime text="web.auth.security.added" name="day" at={totp.createdAt} /> : t('web.auth.totp.hint')}
        </ListItem>
        {enabled && <ListItem title={t('web.auth.second.recovery')} action={small(t('web.auth.security.reissue'), () => ask({ kind: 'codes' }))}>{t('web.auth.security.codesLeft', { n: recoveryCodesLeft })}</ListItem>}
      </Section>
      {(passkeys.length > 0 || addable.includes('passkey')) && (
        <Section title={t('web.auth.passkey.name')}>
          {passkeys.map(passkey => (
            <ListItem key={passkey.id} title={passkey.name} action={!keepsLast && small(t('web.auth.delete'), () => ask({ kind: 'passkey', passkey }), { color: 'danger', name: t('web.auth.passkey.remove', { name: passkey.name }) })}>
              {passkey.lastUsedAt ? <WithTime text="web.auth.security.lastUsed" name="when" at={passkey.lastUsedAt} /> : <WithTime text="web.auth.security.added" name="day" at={passkey.createdAt} />}
            </ListItem>
          ))}
          {addable.includes('passkey') && plain.supportsPasskeys() && <ListItem title={t(passkeys.length > 0 ? 'web.auth.passkey.another' : 'web.auth.passkey.hint')} action={small(t('web.auth.passkey.add'), () => void enrollment.addPasskey())} />}
        </Section>
      )}

      {/* 창 위에 창을 겹치지 않는다. 본인 확인이 먼저다. */}
      {confirmation.asking ? <ConfirmIdentity client={plain} confirmation={confirmation} overview={overview} />
        : changing ? <ChangePassword client={plain} username={username} onClose={() => setChanging(false)} />
          : asking ? <ConfirmDialog isOpen cancelLabel={t('web.cancel')} onOpenChange={open => { if (!open) setAsking(null); }} onConfirm={() => act(asking)} {...question(t, asking, overview)} />
            : codes || enrollment.step === 'recovery_codes' ? (
              <Dialog isOpen title={t('web.auth.codes.title')} footer={<Button onClick={() => (codes ? setCodes(null) : enrollment.finish())}>{t('web.auth.done')}</Button>}>
                <div className="stack"><RecoveryCodes codes={codes ?? enrollment.recoveryCodes} /></div>
              </Dialog>
            ) : enrollment.step === 'totp' && <Dialog isOpen isDismissable title={t('web.auth.totp.title')} onOpenChange={enrollment.back}><TotpForm enrollment={enrollment} /></Dialog>}
    </>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="section">
      <Heading id={id} level={2} size="title">{title}</Heading>
      <div className="box"><List divider wrap aria-labelledby={id}>{children}</List></div>
      {note && <Text as="p" size="sm" color="muted">{note}</Text>}
    </section>
  );
}

/** 무엇이 사라지는지는 남는 수단에 따라 다르다. */
function question(t: T, asking: Asking, { enabled, totp, passkeys }: SecurityOverview) {
  if (asking.kind === 'codes') return { title: t('web.auth.security.askCodes'), description: t('web.auth.security.askCodesBody'), confirmLabel: t('web.auth.security.reissue') };
  const left = passkeys.length + (totp ? 1 : 0) - 1;
  const description = t(!enabled ? 'web.auth.security.signedOut' : left > 0 ? 'web.auth.security.staysOn' : 'web.auth.security.turnsOff');
  return asking.kind === 'totp'
    ? { tone: 'danger' as const, title: t('web.auth.security.askTotp'), description, confirmLabel: t('web.auth.security.turnOff') }
    : { tone: 'danger' as const, title: t('web.auth.security.askPasskey', { name: asking.passkey.name }), description, confirmLabel: t('web.auth.delete') };
}
