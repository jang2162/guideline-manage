import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Button, Code, Dialog, Heading, Step as StepItem, Steps, Text } from '@develma/ui';
import { Diff } from '../Diff.tsx';
import { AgentHint, PageHead } from '../Frame.tsx';
import { useT, type T } from '../i18n.tsx';
import { useLive } from '../live.tsx';
import { ErrorAlert } from '../parts.tsx';
import { STEPS, type Step } from '../pick-state.ts';

const PING_MS = 30_000;
// 확인 단계의 「제출」 은 「다음」 이 있던 자리에 나타난다. 이 시간 안의 누름은 「다음」 을 두 번 누른 것으로 본다.
const SUBMIT_GUARD_MS = 500;

async function call(id: string, name: string, t: T, body?: object) {
  const res = await fetch(`/forms/${encodeURIComponent(id)}/${name}`, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? t('web.client.status', { status: res.status }));
  return data;
}

export type FormPage = { id: string; title: string; subtitle: string };
type ShellProps = {
  page: FormPage; onReset: () => void; onDone: (message: string) => void;
  /** 단계 표시줄 위에 두는 것 */ head?: ReactNode;
  hasStep: (step: Step) => boolean; /** 단계 이름 아래의 글 */ describe: (step: Step) => string | undefined;
  notes: string[]; summary: string; submit: { label: string; danger?: boolean; body: () => object };
  children: (step: Step) => ReactNode;
};

/** 고르기 폼의 껍데기: 단계, 이전과 다음, 제출과 취소, CLI 가 기다리는 동안의 연결 유지. 프로젝트 폼과 개인 폼이 함께 쓴다. */
export function PickShell({ page, onReset, onDone, head, hasStep, describe, notes, summary, submit, children }: ShellProps) {
  const t = useT();
  const { id } = page;
  const [step, setStep] = useState<Step>(() => STEPS.find(hasStep)!);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // 이어받기 전에는 누르거나 적지 못하게 한다. 그 사이에 바꾼 값은 상태에 들어오지 않는다.
  const live = useLive();
  const content = useRef<HTMLDivElement>(null);
  const steppedAt = useRef(0);

  useEffect(() => {
    const ping = () => { call(id, 'ping', t, {}).catch(() => {}); };
    ping();
    const timer = setInterval(ping, PING_MS);
    return () => clearInterval(timer);
  }, [id, t]);
  // 단계를 옮기면 누른 단추가 사라질 수 있다. 새 단계의 내용으로 초점을 옮긴다.
  useEffect(() => { if (steppedAt.current) content.current?.focus({ preventScroll: true }); }, [step]);

  const at = STEPS.indexOf(step);
  const next = STEPS.slice(at + 1).find(hasStep);
  const prev = STEPS.slice(0, at).reverse().find(hasStep);
  const go = (s: Step) => { steppedAt.current = Date.now(); setStep(s); window.scrollTo(0, 0); };

  async function send() {
    setError('');
    setBusy(true);
    try {
      await call(id, 'submit', t, submit.body());
      onDone(t('web.client.submitted'));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      window.scrollTo(0, 0);
    }
  }
  async function cancel() {
    try {
      await call(id, 'cancel', t, {});
      onDone(t('web.client.cancelled'));
    } catch (e) {
      onDone(t('web.client.cancelFailed', { reason: (e as Error).message }));
    }
  }

  return (
    <div inert={!live}>
      <noscript><Alert color="warn">{t('web.form.needScript')}</Alert></noscript>
      <main className="page pick">
        <AgentHint />
        <PageHead title={page.title} actions={<Button size="sm" color="neutral" onClick={onReset}>{t('web.form.reset')}</Button>} />
        <Text as="p" color="muted">{page.subtitle}</Text>
        {error && <ErrorAlert live="assertive">{error}</ErrorAlert>}
        {head}
        {/* TODO: @develma/ui 0.9.0 의 allowsAnyStep 을 주면 안 간 단계로도 바로 간다. 0.8.0 은 「다음」 으로만 간다. */}
        <Steps className="steps" current={at} onStepChange={i => { if (hasStep(STEPS[i])) go(STEPS[i]); }} aria-label={t('web.form.steps')}>
          {STEPS.map(s => <StepItem key={s} description={hasStep(s) ? describe(s) : t('web.client.stepNone')}>{t(`web.form.step.${s}`)}</StepItem>)}
        </Steps>
        {/* TODO: @develma/ui 0.9.0 의 Steps 는 좁은 폭에서도 넘치지 않는다. 올리면 이 줄과 style.css 의 .steps* 를 지운다. */}
        <Text as="p" weight="semibold" className="steps-narrow">{at + 1} / {STEPS.length} · {t(`web.form.step.${step}`)}</Text>
        {notes.length > 0 && <Alert live="polite">{notes.map((n, i) => <p key={i}>{n}</p>)}</Alert>}
        <div ref={content} tabIndex={-1} className="step">{children(step)}</div>
      </main>
      <footer className="bar">
        <Text className="bar-summary">{summary}</Text>
        <Button color="neutral" onClick={cancel}>{t('web.cancel')}</Button>
        {prev && <Button color="neutral" onClick={() => go(prev)}>{t('web.form.prev')}</Button>}
        {next ? <Button key="next" onClick={() => go(next)}>{t('web.form.next')}</Button> : (
          // detail: 이어서 누른 횟수. 터치 브라우저는 두 번 두드려도 1 을 줄 수 있어 시간도 본다.
          <Button key="submit" color={submit.danger ? 'danger' : 'primary'} loading={busy} onClick={e => { if (e.detail < 2 && Date.now() - steppedAt.current >= SUBMIT_GUARD_MS) send(); }}>{submit.label}</Button>
        )}
      </footer>
    </div>
  );
}

/** 제출하거나 취소한 뒤, 또는 이미 끝난 폼을 연 화면. */
export function PickDone({ page, message, focus }: { page: FormPage; message: string; focus: boolean }) {
  const result = useRef<HTMLDivElement>(null);
  // 누른 단추가 사라지므로 초점을 결과로 옮긴다.
  useEffect(() => { if (focus) result.current?.focus(); }, [focus]);
  return (
    <main className="page pick">
      <AgentHint />
      <PageHead title={page.title} />
      <Text as="p" color="muted">{page.subtitle}</Text>
      <div ref={result} tabIndex={-1} className="step"><Alert>{message}</Alert></div>
    </main>
  );
}

type DiffPart = { keys?: string[]; files?: { path: string; diff: string }[] };

/** 카드 하나의 바뀐 것. 열 때 항목마다 받아 한 창에 잇는다. */
export function DiffDialog({ id, open, onClose }: { id: string; open: { keys: string[]; title: string } | null; onClose: () => void }) {
  const t = useT();
  const [parts, setParts] = useState<DiffPart[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setParts(null);
    setError('');
    Promise.all(open.keys.map(k => call(id, `diff?key=${encodeURIComponent(k)}`, t)))
      .then(p => { if (live) setParts(p); }, (e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [id, open, t]);
  const empty = parts?.every(p => !p.keys?.length && !p.files?.length);
  return (
    <Dialog isOpen={open !== null} onOpenChange={o => { if (!o) onClose(); }} title={open?.title} size="xl" isDismissable closeLabel={t('web.close')}>
      {error ? <Alert color="danger">{error}</Alert> : !parts ? <Text as="p" color="muted">{t('web.client.loading')}</Text> : empty ? <Text as="p">{t('web.client.noDiff')}</Text> : parts.map((p, i) => (
        <div key={i}>
          {p.keys && p.keys.length > 0 && <><ul>{p.keys.map(k => <li key={k}><Code>{k}</Code></li>)}</ul><Text as="p" size="sm" color="muted">{t('web.client.valuesHidden')}</Text></>}
          {p.files?.map(f => <section key={f.path}><Heading level={3} size="title">{f.path}</Heading><Diff text={f.diff} /></section>)}
        </div>
      ))}
    </Dialog>
  );
}
