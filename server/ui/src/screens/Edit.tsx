import { Alert, Button, Chip, Field, TextInput, Textarea } from '@develma/ui';
import { Diff } from '../Diff.tsx';
import { Frame, PageHead, type Crumb, type FrameData } from '../Frame.tsx';
import { useT } from '../i18n.tsx';

type Note = { path: string; message: string };
export type EditProps = {
  frame: FrameData; title: string; crumbs: Crumb[]; action: string; content: string; base: string; message: string; cancel: string;
  /** 새 파일이면 적던 경로, 고치는 화면이면 null */
  path: string | null;
  templates: { label: string; href: string; on: boolean }[];
  problems: Note[]; needMessage: boolean; warnings: Note[] | null; /** 이 변경으로 다른 블록에 새로 생기는 경고 */ others: Note[]; conflict: string | null;
};

const Warnings = ({ title, notes }: { title: string; notes: Note[] }) => <Alert color="warn" title={title}><ul>{notes.map((w, i) => <li key={i}>{w.path}: {w.message}</li>)}</ul></Alert>;

/** 편집과 새 파일. 평범한 폼이라 스크립트가 없어도 저장된다. */
export function Edit(p: EditProps) {
  const t = useT();
  return (
    <Frame frame={p.frame}>
      <PageHead title={p.title} crumbs={p.crumbs} />
      {p.templates.length > 1 && (
        <nav className="chips" aria-label={t('web.templates')}>{p.templates.map(x => <Chip key={x.href} href={x.href} isSelected={x.on}>{x.label}</Chip>)}</nav>
      )}
      {p.problems.length > 0 && <Alert color="danger">{p.problems.map((x, i) => <p key={i}>{x.path ? `${x.path}: ${x.message}` : x.message}</p>)}</Alert>}
      {p.conflict !== null && <Alert color="warn" title={t('web.edit.conflict')}><Diff text={p.conflict} /></Alert>}
      {p.warnings && p.warnings.length > 0 && <Warnings title={t('web.edit.warnings')} notes={p.warnings} />}
      {p.others.length > 0 && <Warnings title={t('web.edit.otherWarnings')} notes={p.others} />}
      {p.warnings?.length === 0 && p.others.length === 0 && <Alert color="success">{t('web.edit.noWarnings')}</Alert>}
      <form method="post" action={p.action} className="edit-form">
        {p.path !== null && <Field label={t('web.path')} isRequired><TextInput name="path" defaultValue={p.path} required /></Field>}
        <input type="hidden" name="base" value={p.base} />
        <Textarea name="content" aria-label={t('web.edit.content')} defaultValue={p.content} spellCheck={false} rows={26} className="mono" />
        <Field label={t('web.message')} isRequired isInvalid={p.needMessage} errorMessage={t('web.needMessage')}>
          <TextInput name="message" defaultValue={p.message} autoFocus={p.needMessage} />
        </Field>
        <div className="actions">
          <Button type="submit" name="action" value="save">{t('web.save')}</Button>
          <Button type="submit" name="action" value="preview" formNoValidate color="neutral">{t('web.preview')}</Button>
          <Button href={p.cancel} color="neutral" buttonStyle="plain">{t('web.cancel')}</Button>
        </div>
      </form>
    </Frame>
  );
}
