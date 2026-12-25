import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button, Card, CardBody, Field, FileTrigger, Heading, Text, TextInput } from '@develma/ui';
import { Frame, PageHead, type Crumb, type FrameData } from '../Frame.tsx';
import { useT } from '../i18n.tsx';
import { useLive } from '../live.ts';
import { ErrorAlert, MessageField, PostForm } from '../parts.tsx';
import { uploadRequest } from '../upload.ts';
import { NAME_PATTERN } from './Add.tsx';

export type SettingsProps = {
  frame: FrameData; title: string; crumbs: Crumb[]; error: string | null; isStack: boolean;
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

/**
 * 바이너리도 올리는 칸. 파일을 요청 본문으로 보내므로 스크립트가 있어야 한다.
 * 브라우저의 파일 칸은 버튼의 글자가 브라우저의 언어로 나온다. 버튼은 부품으로 그리고, 고른 이름과 필수 검사는 여기서 맡는다.
 */
export function UploadForm({ dir, hashes }: { dir: string; hashes: Record<string, string> }) {
  const t = useT();
  // 조작한 뒤에야 쓰는 문구도 그릴 때 읽어 둔다(parts.tsx 의 PostForm 과 같은 까닭).
  const text = { uploading: t('web.client.uploading'), failed: t('web.upload.failed'), needFile: t('web.upload.needFile') };
  const live = useLive();
  const [file, setFile] = useState<File | null>(null);
  const [missing, setMissing] = useState(false);
  const choose = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [status, setStatus] = useState<{ text: string; busy?: boolean } | null>(null);
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (status?.busy) return;
    if (!file) {
      setMissing(true);
      choose.current?.focus();
      return;
    }
    const data = new FormData(e.currentTarget);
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
      <div className="file-field" role="group" aria-labelledby={`${id}-label`}>
        <Text id={`${id}-label`} size="sm" weight="semibold">{t('web.upload.file')}</Text>
        <div className="chips">
          <FileTrigger onSelect={([x]) => { setFile(x); setMissing(false); setStatus(null); }}>
            <Button ref={choose} color="neutral" disabled={!live} aria-describedby={`${id}-file`}>{t('web.upload.choose')}</Button>
          </FileTrigger>
          <span id={`${id}-file`} aria-live="polite">{missing ? <Text size="sm" color="danger">{text.needFile}</Text> : file && <span className="path">{file.name}</span>}</span>
        </div>
      </div>
      {!live && <noscript><Hint>{t('web.upload.needScript')}</Hint></noscript>}
      <MessageField />
      <Button type="submit" color="neutral" disabled={!live}>{t('web.upload.button')}</Button>
      <div aria-live="polite">{status && (status.busy ? <Text as="p" size="sm">{status.text}</Text> : <ErrorAlert>{status.text}</ErrorAlert>)}</div>
    </form>
  );
}

/** 블록 설정: 기본 정보, 파일 더하기, 이름 바꾸기와 삭제. */
export function Settings({ frame, title, crumbs, error, isStack, values: v, files, rename, deleteAsk }: SettingsProps) {
  const t = useT();
  return (
    <Frame frame={frame}>
      <PageHead title={title} crumbs={crumbs} />
      {error && <ErrorAlert>{error}</ErrorAlert>}
      <Panel title={t('web.blockSettings.basic')}>
        <PostForm hidden={{ action: 'meta' }} className="form">
          <Field label={t('web.add.label')}><TextInput name="label" defaultValue={v.label} /></Field>
          <Field label={t('web.add.categories')}><TextInput name="categories" defaultValue={v.categories} /></Field>
          <Field label={t('web.add.requires')}><TextInput name="requires" defaultValue={v.requires} placeholder="rules/base, mcp/context7" /></Field>
          {isStack && <Field label={t('web.blockSettings.when')}><TextInput name="when" defaultValue={v.when} placeholder={t('web.blockSettings.whenPlaceholder')} /></Field>}
          <MessageField />
          <Button type="submit">{t('web.save')}</Button>
        </PostForm>
      </Panel>
      {files && (
        <Panel title={t('web.files')}>
          <div className="actions"><Button href={files.newFile} color="neutral">{t('web.newFile')}</Button></div>
          <UploadForm dir={files.dir} hashes={files.hashes} />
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
