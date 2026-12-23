import type { ReactNode } from 'react';
import { Card, CardBody, Heading } from '@develma/ui';
import { AgentHint } from './Frame.tsx';
import { useT } from './i18n.tsx';

/** 상단 메뉴가 없는 화면의 틀: 로그인, CLI 로그인, 오류. */
export function Bare({ title, children }: { title: string; children: ReactNode }) {
  const t = useT();
  return (
    <main className="bare">
      <AgentHint />
      <Card>
        <CardBody className="bare-body">
          <a className="logo" href="/"><picture><source media="(prefers-color-scheme: dark)" srcSet="/static/logo-dark.svg" /><img src="/static/logo-light.svg" width="146" height="32" alt={t('web.brand')} /></picture></a>
          <Heading level={1}>{title}</Heading>
          {children}
        </CardBody>
      </Card>
    </main>
  );
}
