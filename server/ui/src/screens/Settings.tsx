import { useState, type FormEvent, type ReactNode } from 'react';
import { Button, Card, CardBody, Field, Heading, Text, TextInput } from '@develma/ui';
import { Frame, PageHead, type Crumb, type FrameData } from '../Frame.tsx';
import { useT } from '../i18n.tsx';
import { useLive } from '../live.ts';
import { ErrorAlert, MessageField, PostForm } from '../parts.tsx';
import { uploadRequest } from '../upload.ts';
import { NAME_PATTERN } from './Add.tsx';

export type SettingsProps = {
  frame: FrameData; title: string; crumbs: Crumb[]; error: string | null; isStack: boolean; metaPath: string;
  values: { label: string; categories: string; requires: string; when: string };
  /** 서브에이전트는 파일 하나라 null */
  files: { dir: string; hashes: Record<string, string>; newFile: string } | null;
  rename: { name: string; domain: string; /** 자손 스택도 옮겨지면 물을 말 */ ask: string | null };
  deleteAsk: string;
};

const Panel = ({ title, danger, children }: { title: string; danger?: boolean; children: ReactNode }) => (
  <Card className={danger ? 'danger-zone' : undefined}><CardBody className="section"><Heading level={2} size="title">{title}</Heading>{children}</CardBody></Card>
);
const Hint = ({ children }: { children: ReactNode }) => <Text as="p" size="sm" color="muted">{children}</Text>;

/** 바이너리도 올리는 칸. 파일을 요청 본문으로 보내므로 스크립트가 있어야 한다. */
function UploadForm({ dir, hashes }: { dir: string; hashes: Record<string, string> }) {
  const t = useT();
  // 조작한 뒤에야 쓰는 문구도 그릴 때 읽어 둔다(parts.tsx 의 PostForm 과 같은 까닭).
  const text = { uploading: t('web.client.uploading'), failed: t('web.upload.failed') };
  const live = useLive();
  const [status, setStatus] = useState<{ text: string; busy?: boolean } | null>(null);
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (status?.busy) return;
    const data = new FormData(e.currentTarget);
    const file = data.get('file') as File;
    const { url, headers } = uploadRequest(dir, hashes, file, String(data.get('message') ?? ''));
    setStatus({ text: text.uploading, busy: true });
    try {
      const res = await fetch(url, { method: 'PUT', headers, body: file });
      if (res.ok) return window.location.reload();
      const body = await res.json().catch(() => ({}));
      setStatus({ text: body.error ?? String(res.status) });
    } catch {
      setStatus({ text: text.failed });
    }
  };
  return (
    <form className="form" onSubmit={onSubmit}>
      {/* @develma/ui 0.10 의 FileTrigger 는 고른 파일의 이름, 필수 검사, 폼 값을 앱이 맡아야 한다. 모양과 오류 안내가 바뀌므로 정하기 전까지 브라우저의 것을 쓴다. */}
      <label className="file-field"><Text size="sm" weight="semibold">{t('web.upload.file')}</Text><input type="file" name="file" required onChange={() => setStatus(null)} /></label>
      {!live && <noscript><Hint>{t('web.upload.needScript')}</Hint></noscript>}
      <MessageField />
      <Button type="submit" color="neutral" disabled={!live}>{t('web.upload.button')}</Button>
      <div aria-live="polite">{status && (status.busy ? <Text as="p" size="sm">{status.text}</Text> : <ErrorAlert>{status.text}</ErrorAlert>)}</div>
    </form>
  );
}

/** 블록 설정: 기본 정보, 파일 더하기, 이름 바꾸기와 삭제. */
export function Settings({ frame, title, crumbs, error, isStack, metaPath, values: v, files, rename, deleteAsk }: SettingsProps) {
  const t = useT();
  return (
    <Frame frame={frame}>
      <PageHead title={title} crumbs={crumbs} />
      {error && <ErrorAlert>{error}</ErrorAlert>}
      <Panel title={t('web.blockSettings.basic')}>
        <PostForm hidden={{ action: 'meta' }} className="form">
          <Field label={t('web.add.label')}><TextInput name="label" defaultValue={v.label} /></Field>
          <Field label={t('web.add.categories')}><TextInput name="categories" defaultValue={v.categories} /></Field>
          <Field label={t('web.add.requires')}><TextInput name="requires" defaultValue={v.requires} placeholder="rules/browseros-neo, mcp/context7" /></Field>
          {isStack && <Field label={t('web.blockSettings.when')}><TextInput name="when" defaultValue={v.when} placeholder={t('web.blockSettings.whenPlaceholder')} /></Field>}
          <MessageField />
          <Button type="submit">{t('web.save')}</Button>
          <Hint>{t('web.blockSettings.metaHint', { path: metaPath })}</Hint>
        </PostForm>
      </Panel>
      {files && (
        <Panel title={t('web.files')}>
          <div className="actions"><Button href={files.newFile} color="neutral">{t('web.newFile')}</Button></div>
          <UploadForm dir={files.dir} hashes={files.hashes} />
          <Hint>{t('web.blockSettings.filesHint')}</Hint>
        </Panel>
      )}
      <Panel title={t('web.blockSettings.danger')} danger>
        <PostForm hidden={{ action: 'rename' }} className="form" ask={rename.ask ? { title: rename.ask, confirmLabel: t('web.blockSettings.rename'), tone: 'default' } : null}>
          <Field label={t('web.add.name')} isRequired><TextInput name="name" defaultValue={rename.name} required pattern={NAME_PATTERN} /></Field>
          {isStack && <Field label={t('web.add.domain')}><TextInput name="domain" defaultValue={rename.domain} placeholder="gitlab.example.com" /></Field>}
          <MessageField />
          <Button type="submit" color="neutral">{t('web.blockSettings.rename')}</Button>
          <Hint>{t('web.blockSettings.renameHint')}</Hint>
          {isStack && <Hint>{t('web.blockSettings.moveHint')}</Hint>}
        </PostForm>
        <hr />
        <PostForm hidden={{ action: 'delete' }} className="form" ask={{ title: deleteAsk, confirmLabel: t('web.delete') }}>
          <MessageField />
          <Button type="submit" color="danger">{t('web.blockSettings.delete')}</Button>
        </PostForm>
      </Panel>
    </Frame>
  );
}
