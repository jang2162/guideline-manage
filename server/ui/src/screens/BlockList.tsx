import { Badge, Button, Card, CardBody, Chip, EmptyState, Grid, Link, Text } from '@develma/ui';
import { BlockName, Frame, PageHead, type FrameData } from '../Frame.tsx';
import { useT } from '../i18n.tsx';

type BlockCard = {
  name: string; label: string | null; href: string; desc: string; meta: string; categories: string[]; warnings: number;
  /** 스택만 있다 */
  always?: number; reference?: number; setup?: boolean; children?: number;
};
export type BlockListProps = {
  frame: FrameData; title: string; cards: BlockCard[]; empty: string;
  add: { href: string; label: string } | null;
  /** 스택 목록에만 있고, 리비전이 하나도 없는 서버면 없다 */
  stats: { stacks: number; files: number; skills: number; mcp: number; head: number } | null;
  categories: string[]; category: string | null;
};

function BlockCardLink({ card: c }: { card: BlockCard }) {
  const t = useT();
  return (
    <Card href={c.href}>
      <CardBody>
        <div className="card-top"><BlockName name={c.name} label={c.label} />{c.meta && <Text size="sm" color="muted">{c.meta}</Text>}</div>
        {c.desc && <Text as="p" truncate={2}>{c.desc}</Text>}
        <div className="badges">
          {c.always ? <Badge color="primary">always {c.always}</Badge> : null}
          {c.reference ? <Badge>reference {c.reference}</Badge> : null}
          {c.categories.map(x => <Badge key={x}>{x}</Badge>)}
          {c.setup && <Badge variant="outline">{t('web.setupDoc')}</Badge>}
          {c.children ? <Badge variant="outline">{t('web.childStacks.count', { n: c.children })}</Badge> : null}
          {c.warnings > 0 && <Badge color="danger">{t('web.warnings', { n: c.warnings })}</Badge>}
        </div>
      </CardBody>
    </Card>
  );
}

/** 스택, 스킬, 서브에이전트, MCP 의 카드 목록. */
export function BlockList({ frame, title, cards, empty, add, stats, categories, category }: BlockListProps) {
  const t = useT();
  return (
    <Frame frame={frame}>
      <PageHead title={title} actions={add && <Button href={add.href}>{add.label}</Button>} />
      {stats && (
        <p className="stats">
          <span><strong>{stats.stacks}</strong> {t('web.stats.stacks')}</span>
          <span><strong>{stats.files}</strong> {t('web.stats.files')}</span>
          <span><strong>{stats.skills}</strong> {t('web.stats.skills')}</span>
          <span><strong>{stats.mcp}</strong> MCP</span>
          <span>{t('web.stats.latest')} <Link href={`/r/${stats.head}`}>r{stats.head}</Link></span>
        </p>
      )}
      {categories.length > 0 && (
        <nav className="chips" aria-label={t('web.categories')}>
          <Chip href="/" isSelected={!category}>{t('web.all')}</Chip>
          {categories.map(c => <Chip key={c} href={`/?cat=${encodeURIComponent(c)}`} isSelected={c === category}>{c}</Chip>)}
        </nav>
      )}
      {cards.length > 0 ? <Grid minColWidth="lg" gap="md">{cards.map(c => <BlockCardLink key={c.name} card={c} />)}</Grid> : <EmptyState title={empty} />}
    </Frame>
  );
}
