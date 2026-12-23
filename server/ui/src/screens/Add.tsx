import { Button, Field, Text, TextInput } from '@develma/ui';
import { Frame, PageHead, type Crumb, type FrameData } from '../Frame.tsx';
import { useT } from '../i18n.tsx';
import { ErrorAlert, PostForm } from '../parts.tsx';

export const NAME_PATTERN = '[a-z][a-z0-9\\-]{0,63}';

export type AddProps = {
  frame: FrameData; title: string; crumbs: Crumb[]; kind: string; /** 하위 스택이면 부모 경로 */ parent: string;
  error: string | null; values: { name: string; domain: string; label: string; categories: string; requires: string };
};

/** 블록 추가. */
export function Add({ frame, title, crumbs, kind, parent, error, values: v }: AddProps) {
  const t = useT();
  return (
    <Frame frame={frame}>
      <PageHead title={title} crumbs={crumbs} />
      {error && <ErrorAlert>{error}</ErrorAlert>}
      <PostForm action="/add" hidden={{ kind, ...(parent ? { parent } : {}) }} className="form">
        {parent && <Text as="p" size="sm" color="muted">{t('web.add.parent', { parent })}</Text>}
        <Field label={t('web.add.name')} isRequired><TextInput name="name" defaultValue={v.name} required pattern={NAME_PATTERN} /></Field>
        {kind === 'stack' && <Field label={t('web.add.domain')}><TextInput name="domain" defaultValue={v.domain} placeholder="gitlab.example.com" /></Field>}
        <Field label={t('web.add.label')}><TextInput name="label" defaultValue={v.label} /></Field>
        <Field label={t('web.add.categories')}><TextInput name="categories" defaultValue={v.categories} /></Field>
        <Field label={t('web.add.requires')}><TextInput name="requires" defaultValue={v.requires} /></Field>
        <Button type="submit">{t('web.add.submit')}</Button>
      </PostForm>
    </Frame>
  );
}
