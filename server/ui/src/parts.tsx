import { useRef, type FormEvent, type ReactNode } from 'react';
import { Alert, Button, Field, Link, Pagination, TextInput, useConfirm } from '@develma/ui';
import { useT } from './i18n.tsx';

export type Hidden = Record<string, string | number>;

/**
 * 서버로 그대로 내는 폼. 스크립트가 없어도 된다.
 * ask 를 주면 보내기 전에 묻는다. 스크립트가 없으면 묻지 않고 보낸다.
 */
export function PostForm({ action, hidden = {}, ask, className, children }: {
  action?: string; hidden?: Hidden; ask?: { title: string; description?: string; confirmLabel: string; tone?: 'danger' | 'default' } | null; className?: string; children: ReactNode;
}) {
  const t = useT();
  const confirm = useConfirm();
  // 서버는 그리면서 쓴 문구만 싣는다. 확인 창의 문구도 그릴 때 읽어 둔다.
  const cancelLabel = t('web.cancel');
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    if (!ask) return;
    e.preventDefault();
    const form = e.currentTarget;
    if (await confirm({ tone: 'danger', cancelLabel, ...ask })) form.submit();
  };
  return (
    <form method="post" action={action} className={className} onSubmit={onSubmit}>
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {children}
    </form>
  );
}

/** 「메시지」 칸. 바꾸는 폼마다 있다. */
export function MessageField({ required = true, placeholder }: { required?: boolean; placeholder?: string }) {
  const t = useT();
  return <Field label={t('web.message')} isRequired={required}><TextInput name="message" required={required} placeholder={placeholder} /></Field>;
}

/**
 * 접는 상자. ui 의 Accordion 은 스크립트가 있어야 열려서, 스크립트 없이 닿아야 하는 폼과 트리에는 <details> 를 쓴다.
 * TODO: Accordion 이 스크립트 없이 열리면(@develma/ui 0.12.0 은 아니다) 지운다.
 */
export function Fold({ summary, open, className = '', children }: { summary: ReactNode; open?: boolean; className?: string; children: ReactNode }) {
  return <details className={`fold ${className}`} open={open}><summary>{summary}</summary>{children}</details>;
}

/** 파일이나 블록의 이름 바꾸기와 삭제. */
export function ManageForms({ path }: { path: string }) {
  const t = useT();
  return (
    <Fold summary={t('web.manage')} className="manage">
      <PostForm action="/rename" hidden={{ from: path }} className="form">
        <Field label={t('web.newPath')} isRequired><TextInput name="to" defaultValue={path} required /></Field>
        <MessageField />
        <Button type="submit" color="neutral">{t('web.rename')}</Button>
      </PostForm>
      <PostForm action={`/delete/${path.split('/').map(encodeURIComponent).join('/')}`} className="form" ask={{ title: t('web.confirmDelete', { path }), confirmLabel: t('web.delete') }}>
        <MessageField />
        <Button type="submit" color="danger">{t('web.delete')}</Button>
      </PostForm>
    </Fold>
  );
}

export type PageOf = { page: number; hasNext: boolean; /** 쪽 번호를 뒤에 붙일 주소 */ base: string };

export function Pager({ page, hasNext, base }: PageOf) {
  const t = useT();
  if (page === 1 && !hasNext) return null;
  return (
    <Pagination
      variant="simple" page={page} hasNext={hasNext} getHref={n => `${base}${n}`} aria-label={t('web.pager.page', { n: page })}
      previousLabel={t('web.pager.prev')} nextLabel={t('web.pager.next')}
    />
  );
}

/** 주소가 있으면 링크, 없으면 글자. */
export const MaybeLink = ({ href, children }: { href: string | null; children: ReactNode }) => (href ? <Link href={href}>{children}</Link> : <>{children}</>);

/** 스크롤 상자 안에서 지금 항목이 보이게 한다. 페이지는 움직이지 않는다. */
export function useCurrentInView<E extends HTMLElement>() {
  const done = useRef(false);
  return (box: E | null) => {
    if (!box || done.current) return;
    const on = box.querySelector('[aria-current="page"]');
    // 접어 둔 목록은 펼친 뒤에 맞춘다.
    if (on && !on.getClientRects().length) return;
    done.current = true;
    if (!on || box.scrollHeight <= box.clientHeight) return;
    const [b, r] = [box.getBoundingClientRect(), on.getBoundingClientRect()];
    if (r.top < b.top || r.bottom > b.bottom) box.scrollTop += r.top - b.top - (b.height - r.height) / 2;
  };
}

/** 서버가 준 오류. 문제가 여럿이면 줄마다 하나다. */
export const ErrorAlert = ({ live, children }: { live?: 'assertive'; children: string }) => <Alert color="danger" live={live}><p className="note">{children}</p></Alert>;
