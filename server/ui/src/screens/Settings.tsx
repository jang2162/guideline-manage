import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Alert, Button, Card, CardBody, Field, FileUpload, Heading, Text, TextInput } from '@develma/ui';
import { Frame, PageHead, type Crumb, type FrameData } from '../Frame.tsx';
import { useT } from '../i18n.tsx';
import { MessageField, PostForm } from '../parts.tsx';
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

// 부품이 그리는 고른 파일 목록은 지우기 단추의 이름이 한국어로 박혀 있어, 목록을 비워 두고 파일 이름만 따로 보인다.
// TODO: @develma/ui 의 FileUpload 가 그 이름을 받으면(0.8.0 은 아니다) value 에 files 를 주고 picked 문구를 지운다.
const NONE: File[] = [];

/** 바이너리도 올리는 칸. 파일을 요청 본문으로 보내므로 스크립트가 있어야 한다. */
function UploadForm({ dir, hashes }: { dir: string; hashes: Record<string, string> }) {
  const t = useT();
  // 조작한 뒤에야 쓰는 문구도 그릴 때 읽어 둔다(parts.tsx 의 PostForm 과 같은 까닭).
  const text = { uploading: t('web.client.uploading'), failed: t('web.upload.failed'), picked: t('web.upload.picked') };
  const pick = t('web.upload.pickFile');
  // 파일 칸은 브라우저에서만 그린다. 서버가 그리면 숨긴 입력의 style 을 CSP 가 막아 날것의 칸이 보이고, 스크립트가 없으면 어차피 올리지 못한다.
  const [ready, setReady] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [status, setStatus] = useState<{ text: string; busy?: boolean } | null>(null);
  useEffect(() => setReady(true), []);
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (status?.busy) return;
    const file = files[0];
    if (!file) return setStatus({ text: pick });
    const { url, headers } = uploadRequest(dir, hashes, file, String(new FormData(e.currentTarget).get('message') ?? ''));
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
      {ready ? <FileUpload label={pick} size="sm" value={NONE} onChange={f => { setFiles(f); setStatus(null); }} /> : <Hint>{t('web.upload.needScript')}</Hint>}
      {files[0] && <Text as="p" size="sm">{text.picked.replace('{name}', files[0].name.normalize('NFC'))}</Text>}
      <MessageField />
      <Button type="submit" color="neutral" disabled={!ready}>{t('web.upload.button')}</Button>
      <div aria-live="polite">{status && (status.busy ? <Text as="p" size="sm">{status.text}</Text> : <Alert color="danger">{status.text}</Alert>)}</div>
    </form>
  );
}

/** 블록 설정: 기본 정보, 파일 더하기, 이름 바꾸기와 삭제. */
export function Settings({ frame, title, crumbs, error, isStack, metaPath, values: v, files, rename, deleteAsk }: SettingsProps) {
  const t = useT();
  return (
    <Frame frame={frame}>
      <PageHead title={title} crumbs={crumbs} />
      {error && <Alert color="danger">{error}</Alert>}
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
