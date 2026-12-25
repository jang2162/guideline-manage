import { Badge, Button, Card, CardBody, Chip, EmptyState, Grid, Text } from '@develma/ui';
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
  categories: string[]; category: string | null;
};

function BlockCardLink({ card: c }: { card: BlockCard }) {
  const t = useT();
  const rules = (c.always ?? 0) + (c.reference ?? 0);
  const facts = [
    c.categories.join(', '), rules > 0 && t('web.client.board.rules', { n: rules }), c.setup && t('web.setupDoc'), c.children && t('web.childStacks.count', { n: c.children }), c.meta,
  ].filter(Boolean);
  return (
    <Card href={c.href}>
      <CardBody>
        <div className="card-top"><BlockName name={c.name} label={c.label} />{c.warnings > 0 && <Badge color="danger">{t('web.warnings', { n: c.warnings })}</Badge>}</div>
        {c.desc && <Text as="p" truncate={2}>{c.desc}</Text>}
        {facts.length > 0 && <Text as="p" size="sm" color="muted">{facts.join(' · ')}</Text>}
      </CardBody>
    </Card>
  );
}

/** 스택, 스킬, 서브에이전트, MCP 의 카드 목록. */
export function BlockList({ frame, title, cards, empty, add, categories, category }: BlockListProps) {
  const t = useT();
  return (
    <Frame frame={frame}>
      <PageHead title={title} actions={add && cards.length > 0 && <Button href={add.href}>{add.label}</Button>} />
      {categories.length > 0 && (
        <nav className="chips" aria-label={t('web.categories')}>
          <Chip href="/" isSelected={!category}>{t('web.all')}</Chip>
          {categories.map(c => <Chip key={c} href={`/?cat=${encodeURIComponent(c)}`} isSelected={c === category}>{c}</Chip>)}
        </nav>
      )}
      {cards.length > 0 ? <Grid minColWidth="lg" gap="md">{cards.map(c => <BlockCardLink key={c.name} card={c} />)}</Grid> : <EmptyState title={empty} action={add && <Button href={add.href}>{add.label}</Button>} />}
    </Frame>
  );
}
