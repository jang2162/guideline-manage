import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Badge, Button, Heading, Kbd, List, ListItem, SearchInput, SystemIcon, Text } from '@develma/ui';
import { isComposingKey } from '../../static/keys.js';
import { BlockName } from './Frame.tsx';
import { useT } from './i18n.tsx';
import { Fold, useCurrentInView } from './parts.tsx';

export type SideItem = { name: string; label: string | null; href: string; desc: string; depth: number; current: boolean };
export type BlockSideData = { find: string; items: SideItem[] };

/** 같은 종류 블록의 목록과 찾기. 스택은 부모 아래에 하위 스택을 들여 둔다. */
export function BlockSide({ find, items }: BlockSideData) {
  const t = useT();
  const [query, setQuery] = useState('');
  // 서버는 그리면서 쓴 문구만 싣는다. 조작한 뒤에야 보이는 문구도 그릴 때 읽어 둔다.
  const noMatch = t('web.side.noMatch');
  const input = useRef<HTMLInputElement>(null);
  const inView = useCurrentInView<HTMLElement>();
  const q = query.trim().toLowerCase();
  const shown = items.filter(x => !q || `${x.label ?? ''} ${x.name.replace('__', ' ')} ${x.name} ${x.desc}`.toLowerCase().includes(q));

  // / 로 찾기 칸에 간다. 글을 적는 중이면 무시한다.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable], [role="dialog"]')) return;
      e.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const onKeyDown = (e: KeyboardEvent) => {
    // 한글을 조합하는 중의 Enter 는 글자를 정하는 것이고 Escape 는 취소하는 것이다.
    if (isComposingKey(e.nativeEvent)) return;
    if (e.key === 'Enter' && q && shown[0]) {
      e.preventDefault();
      window.location.href = shown[0].href;
    } else if (e.key === 'Escape') {
      setQuery('');
      input.current?.blur();
    }
  };

  return (
    <aside className="side blocks" aria-label={find} ref={inView}>
      <SearchInput
        ref={input} size="sm" value={query} onChange={e => setQuery(e.target.value)} onClear={() => setQuery('')} onKeyDown={onKeyDown} clearLabel={t('web.side.clear')}
        placeholder={find} aria-label={find} autoComplete="off" suffix={query ? undefined : <Kbd>/</Kbd>}
      />
      <List size="sm">
        {shown.map(x => (
          <ListItem key={x.name} href={x.href} isCurrent={x.current} title={<BlockName name={x.name} label={x.label} />} data-depth={Math.min(x.depth, 5)}>{x.desc || undefined}</ListItem>
        ))}
      </List>
      {shown.length === 0 && <Text as="p" size="sm" color="muted">{noMatch}</Text>}
    </aside>
  );
}

/** 본문 위에 놓이는 파일 목록. 좁은 화면에서만 접혀 있고 단추로 연다. 접는 일은 style.css 가 하고, 스크립트가 없으면 펼쳐 둔다. */
function FoldingSide({ kind, title, count, children }: { kind: 'files' | 'changes'; title: string; count: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const inView = useCurrentInView<HTMLElement>();
  return (
    <aside className={`side ${kind}`} aria-label={title} data-open={open || undefined} ref={inView}>
      <Heading level={2} size="title" className="side-title">{title}</Heading>
      <Button className="side-toggle" color="neutral" buttonStyle="plain" aria-expanded={open} onClick={() => setOpen(!open)}>
        {title} <Text color="muted">{count}</Text><SystemIcon name="chevronDown" />
      </Button>
      {children}
    </aside>
  );
}

/** 폴더로 묶은 파일들. rel 은 묶음 안의 경로다. */
export type TreeFile = { rel: string; href: string; title: string; current: boolean; /** 지침 파일의 칸. 경고가 있으면 null, 지침이 아니면 없다 */ load?: string | null };

type Dir = { dirs: Map<string, Dir>; files: TreeFile[] };
function toDirs(files: TreeFile[]): Dir {
  const root: Dir = { dirs: new Map(), files: [] };
  for (const f of files) {
    let node = root;
    for (const dir of f.rel.split('/').slice(0, -1)) {
      if (!node.dirs.has(dir)) node.dirs.set(dir, { dirs: new Map(), files: [] });
      node = node.dirs.get(dir)!;
    }
    node.files.push(f);
  }
  return root;
}
const hasCurrent = (d: Dir): boolean => d.files.some(f => f.current) || [...d.dirs.values()].some(hasCurrent);

function LoadDot({ load }: { load: string | null }) {
  const t = useT();
  return <span className="dot" role="img" data-load={load ?? 'none'} aria-label={load ? t(`web.load.${load}`) : t('web.warning')} />;
}

/** 파일 트리. 행이 진짜 링크여야 해서 ui 의 Tree 대신 List 와 <details> 로 그린다. */
function FileTree({ dir }: { dir: Dir }) {
  return (
    <>
      {[...dir.dirs].map(([name, child]) => <Fold key={name} summary={name} open={hasCurrent(child)}><FileTree dir={child} /></Fold>)}
      {dir.files.length > 0 && (
        <List size="sm">
          {dir.files.map(f => (
            <ListItem
              key={f.rel} href={f.href} isCurrent={f.current} icon={f.load === undefined ? undefined : <LoadDot load={f.load} />}
              title={<span className="mono" title={f.title}>{f.rel.slice(f.rel.lastIndexOf('/') + 1)}</span>}
            />
          ))}
        </List>
      )}
    </>
  );
}

export type FileSideData = { files: TreeFile[]; settings: { href: string; label: string } | null };

/** 블록의 파일들. 관리자에게는 아래에 블록 설정 단추 하나. */
export function FileSide({ files, settings }: FileSideData) {
  const t = useT();
  return (
    <FoldingSide kind="files" title={t('web.files')} count={files.length}>
      <FileTree dir={toDirs(files)} />
      {files.some(f => f.load !== undefined) && <Text as="p" size="sm" color="muted" className="legend"><span className="dot" data-load="always" /> {t('web.load.always')} <span className="dot" /> {t('web.load.reference')}</Text>}
      {settings && <Button href={settings.href} size="sm" color="neutral">{settings.label}</Button>}
    </FoldingSide>
  );
}

export type ChangeFile = { path: string; rel: string; href: string; current: boolean; add: number; del: number; conflict: boolean };
export type ChangeGroup = { kind: string; blocks: { name: string | null; label: string | null; files: ChangeFile[] }[] };

function ChangeList({ files }: { files: ChangeFile[] }) {
  const t = useT();
  return <List size="sm">
    {files.map(f => (
      <ListItem
        key={f.path} href={f.href} isCurrent={f.current}
        title={(
          <span className="change-file">
            <span className="mono" title={f.path}>{f.rel}</span>
            {f.conflict && <Badge color="danger">{t('web.change.conflict')}</Badge>}
            {(f.add > 0 || f.del > 0) && <span className="counts">{f.add > 0 && <Text size="sm" color="success">+{f.add}</Text>} {f.del > 0 && <Text size="sm" color="danger">−{f.del}</Text>}</span>}
          </span>
        )}
      />
    ))}
  </List>;
}

/** 바뀐 파일: 종류, 블록, 파일. */
export function ChangeSide({ groups }: { groups: ChangeGroup[] }) {
  const t = useT();
  return (
    <FoldingSide kind="changes" title={t('web.change.files')} count={groups.flatMap(g => g.blocks.flatMap(b => b.files)).length}>
      {groups.map(g => (
        <Fold key={g.kind} summary={g.kind} open>
          {g.blocks.map(b => (b.name === null ? <ChangeList key="" files={b.files} /> : <Fold key={b.name} summary={<BlockName name={b.name} label={b.label} />} open><ChangeList files={b.files} /></Fold>))}
        </Fold>
      ))}
    </FoldingSide>
  );
}

/** 고른 파일의 자리(「스택 › 표시 이름」). */
export function ChangePlace({ groups }: { groups: ChangeGroup[] }) {
  for (const g of groups) {
    for (const b of g.blocks) {
      if (b.files.some(f => f.current)) return <Text as="p" size="sm" color="muted">{g.kind}{b.name !== null && <> › <BlockName name={b.name} label={b.label} /></>}</Text>;
    }
  }
  return null;
}
