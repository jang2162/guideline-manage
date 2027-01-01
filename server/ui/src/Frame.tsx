import type { ReactNode } from 'react';
import { AppHeader, Badge, Breadcrumb, BreadcrumbItem, Button, Link, NavBar, NavBarItem, PageHeader, Text } from '@develma/ui';
import { useT } from './i18n.tsx';

export type FrameData = { counts: Record<string, number>; on: string | null; admin: boolean; /** 로그인한 계정의 이름 */ account: string | null; login: string; version: string };
export type Crumb = { label: string; href: string };

const TABS = [['docs', 'web.tab.docs', '/docs'], ['stacks', 'web.tab.stacks', '/'], ['skills', 'web.tab.skills', '/skills'], ['agents', 'web.tab.agents', '/agents'], ['mcp', '', '/mcp']];
const UTILS = [['proposals', 'web.nav.proposals', '/proposals'], ['history', 'web.nav.history', '/history'], ['tokens', 'web.tokens', '/tokens'], ['usage', 'web.nav.usage', '/usage']];
const ADMIN_ONLY = ['proposals', 'tokens'];

// 로고 원본(server/static/logo-light.svg)에서 마크만 떼어 낸 것. 모양을 바꾸지 않는다.
const Mark = () => (
  <svg className="brand-mark" viewBox="0 0 64 64" width="24" height="24" aria-hidden="true">
    <defs>
      <mask id="brand-cut" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
        <path d="M10 12h44M10 22h32M10 32h22" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
        <rect x="6" y="40" width="52" height="16" rx="3" fill="#fff" />
        <path d="M18 42v6M32 42v9M46 42v6" stroke="#000" strokeWidth="3.5" strokeLinecap="round" />
      </mask>
    </defs>
    <rect width="64" height="64" fill="currentColor" mask="url(#brand-cut)" />
  </svg>
);

/** HTML 을 글로 바꿔 읽는 에이전트가 사용법(/llms.txt)을 찾게 하는 첫 줄. 모든 화면에 둔다. */
export function AgentHint() {
  const t = useT();
  return <Text as="p" size="sm" color="muted" className="hint">{t('web.agentHint')} <Link href="/llms.txt" color="inherit">/llms.txt</Link></Text>;
}

/** 화면의 제목 줄: 빵부스러기, 제목, 오른쪽 단추. */
export function PageHead({ title, crumbs = [], actions }: { title: ReactNode; crumbs?: Crumb[]; actions?: ReactNode }) {
  const t = useT();
  return (
    <PageHeader
      title={title} end={actions}
      breadcrumb={crumbs.length > 0 && <Breadcrumb aria-label={t('web.nav.crumbs')}>{crumbs.map(c => <BreadcrumbItem key={c.href} href={c.href}>{c.label}</BreadcrumbItem>)}</Breadcrumb>}
    />
  );
}

/** 상단 메뉴가 있는 화면의 틀. side 를 주면 옆 목록을 둔 화면이다. 안내는 옆 목록보다 먼저 읽히도록 언제나 앞에 둔다. */
export function Frame({ frame, side, children }: { frame: FrameData; side?: ReactNode; children: ReactNode }) {
  const t = useT();
  const { counts, on, admin, account } = frame;
  return (
    <>
      <AppHeader
        className="top"
        brand={<><Mark /><span className="visually-hidden">{t('web.brand')}</span></>}
        brandHref="/"
        end={(
          <>
            {account && <Button href="/security" size="sm" color="neutral" buttonStyle="plain" aria-current={on === 'security' ? 'page' : undefined}>{account}</Button>}
            {admin
              ? <form method="post" action="/logout"><Button type="submit" size="sm" color="neutral" buttonStyle="plain">{t('web.logout')}</Button></form>
              : <Button href={frame.login} size="sm" color="neutral" buttonStyle="plain">{t('web.login')}</Button>}
            <Text size="sm" color="muted">v{frame.version}</Text>
          </>
        )}
      >
        <NavBar aria-label={t('web.nav.kinds')}>
          {TABS.map(([key, label, href]) => (
            <NavBarItem key={key} href={href} isCurrent={on === key}>{label ? t(label) : 'MCP'}{counts[key] ? <> <Text size="sm" color="muted">{counts[key]}</Text></> : null}</NavBarItem>
          ))}
          {UTILS.filter(([key]) => admin || !ADMIN_ONLY.includes(key)).map(([key, label, href]) => (
            <NavBarItem key={key} href={href} isCurrent={on === key}>
              {t(label)}{key === 'proposals' && counts.proposals ? <> <Badge shape="pill">{counts.proposals}</Badge></> : null}
            </NavBarItem>
          ))}
        </NavBar>
      </AppHeader>
      {side ? <div className="detail"><AgentHint />{side}<main className="page">{children}</main></div> : <main className="page"><AgentHint />{children}</main>}
    </>
  );
}

/** 블록 이름: 표시 이름, 도구 이름, 도메인 꼬리표. 도메인은 마지막 조각에서 가르고, 부모 경로는 도구 이름 앞에 둔다. */
export function BlockName({ name, label }: { name: string; label?: string | null }) {
  const cut = name.lastIndexOf('/') + 1;
  const [tool, ...domain] = name.slice(cut).split('__');
  const full = name.slice(0, cut) + tool;
  return (
    <span className="block-name">
      <strong title={name}>{label || full}</strong>
      {label && <Text size="sm" color="muted" className="mono">{full}</Text>}
      {domain.length > 0 && <Badge variant="outline">{domain.join('__')}</Badge>}
    </span>
  );
}
