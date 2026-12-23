import { useMemo, useState, type ReactNode } from 'react';
import { Accordion, AccordionItem, Alert, Badge, Button, Card, CardBody, Chip, Code, Heading, SearchInput, Text } from '@develma/ui';
import { laneCards, laneCount, moveTargets, summaryText } from '../../../static/board.js';
import { BlockName } from '../Frame.tsx';
import { useT } from '../i18n.tsx';
import { Check } from '../live.tsx';
import { STEPS, canOverwrite, itemKey, updatable, type BoardCard, type Item, type Pick as PickLogic, type PickState, type Step, type Tier } from '../pick-state.ts';

type Act = (fn: (s: PickState) => PickState) => void;

/** 카드 요소의 id. 옮긴 뒤 초점을 두는 데 쓴다. */
export const cardId = (unit: string) => `card-${unit}`;
const MOVE_LABEL: Record<Tier, Partial<Record<Tier, string>>> = {
  off: { default: 'web.client.board.toDefault', fixed: 'web.client.board.toFixed' },
  fixed: { off: 'web.client.board.out', default: 'web.client.board.toDefaultDown' },
  default: { off: 'web.client.board.out', fixed: 'web.client.board.toFixedUp' },
};

/** 항목 여럿을 한 번에 켜고 끄는 체크. 갈리면 「일부」 로 보이고 켠 수를 붙인다. */
function BulkCheck({ list, field, state, pick, act }: { list: Item[]; field: 'update' | 'overwrite'; state: PickState; pick: PickLogic; act: Act }) {
  const t = useT();
  if (!list.length) return null;
  const on = list.filter(i => state.choices[itemKey(i)][field]).length;
  return (
    <Check isSelected={on === list.length} isIndeterminate={on > 0 && on < list.length} onChange={v => act(s => pick.set(s, list, field, v))}>
      {t(`web.client.${field}`)}{list.length > 1 && ` ${on}/${list.length}`}
    </Check>
  );
}

type CardProps = { card: BoardCard; state: PickState; pick: PickLogic; act: Act; fixedKnown: boolean; open: Set<string>; onOpen: (unit: string, open: boolean) => void; onMove: (unit: string, to: Tier) => void; onDiff: (keys: string[], title: string) => void; onDrag: (unit: string | null) => void };

function BlockCard({ card, state, pick, act, fixedKnown, open, onOpen, onMove, onDiff, onDrag }: CardProps) {
  const t = useT();
  const summary = card.summary ? summaryText(card.summary, t) : card.meta;
  return (
    <div
      id={cardId(card.unit)} className="slot" data-depth={Math.min(card.depth ?? 0, 5)} tabIndex={-1} draggable={!card.blocked}
      onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', card.unit); onDrag(card.unit); }}
      onDragEnd={() => onDrag(null)}
    >
      <Card>
        <CardBody>
          <div className="card-top">
            <div className="badges">
              <BlockName name={card.name} label={card.label} />
              {card.cats.length > 0 && <Text size="sm" color="muted">[{card.cats.join(', ')}]</Text>}
              {card.badges.map((b, i) => <Badge key={i} color={b.color}>{b.text}</Badge>)}
            </div>
            <div className="moves">
              {(moveTargets(card.tier) as Tier[]).map(to => (
                <Button
                  key={to} size="sm" color="neutral" disabled={!pick.canMove(card, to)} onClick={() => onMove(card.unit, to)}
                  title={to === 'fixed' && !fixedKnown ? t('web.client.tierFixedUnavailable') : t(`web.client.tierHint.${to}`)}
                  aria-label={t('web.client.board.moveLabel', { name: card.title, to: t(`web.client.tier.${to}`) })}
                >{t(MOVE_LABEL[card.tier][to]!)}</Button>
              ))}
            </div>
          </div>
          {card.lines.map((l, i) => <Text key={i} as="p" size="sm" color={l.warn ? 'warn' : 'muted'}>{l.text}</Text>)}
          {(summary || card.update.length > 0 || card.overwrite.length > 0 || card.diff.length > 0) && (
            <div className="card-meta">
              {summary && <Text size="sm" color="muted">{summary}</Text>}
              <BulkCheck list={card.update} field="update" {...{ state, pick, act }} />
              <BulkCheck list={card.overwrite} field="overwrite" {...{ state, pick, act }} />
              {card.diff.length > 0 && <Button size="sm" buttonStyle="plain" onClick={() => onDiff(card.diff, card.title)}>{t('web.client.showDiff')}</Button>}
            </div>
          )}
          {card.files.length > 0 && (
            <Accordion expandedKeys={open.has(card.unit) ? ['files'] : []} onExpandedChange={keys => onOpen(card.unit, keys.has('files'))}>
              <AccordionItem id="files" title={t('web.client.board.byFile')}>
                <ul className="files-pick">
                  {card.files.map(i => (
                    <li key={itemKey(i)}>
                      <Code>{i.id.slice(card.unit.length + 1)}</Code>
                      <Badge color={pick.stateColor(i)}>{pick.stateText(i)}</Badge>
                      {updatable(i) && <BulkCheck list={[i]} field="update" {...{ state, pick, act }} />}
                      {canOverwrite(i) && <BulkCheck list={[i]} field="overwrite" {...{ state, pick, act }} />}
                      {card.diff.includes(itemKey(i)) && <Button size="sm" buttonStyle="plain" onClick={() => onDiff([itemKey(i)], i.id)}>{t('web.client.showDiff')}</Button>}
                    </li>
                  ))}
                </ul>
              </AccordionItem>
            </Accordion>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

type BoardProps = Omit<CardProps, 'card' | 'onDrag'> & { step: Step; cat: string | null; setCat: (c: string | null) => void };

/** 칸 보드. 왼쪽 「선택하지 않은 것」, 오른쪽 「고정」 과 「기본」. 거르기는 왼쪽 칸에만 건다. 끌어 놓기와 단추가 같은 일을 한다. */
export function Board({ step, cat, setCat, ...rest }: BoardProps) {
  const { state, pick, fixedKnown, onMove } = rest;
  const t = useT();
  const [query, setQuery] = useState('');
  // 한글을 조합하는 동안에는 거르지 않는다. 자모 하나로 거르면 목록이 비었다 찼다 한다.
  const [filter, setFilter] = useState('');
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<Tier | null>(null);
  const cards = useMemo(() => pick.boardCards(state, step), [pick, state, step]);
  const lanes = laneCards(cards, { cat, query: filter }) as unknown as Record<Tier, { cards: BoardCard[]; total: number }>;
  const cats = pick.categories(step);
  // 다른 단계에서 고른 분류도 보여야 풀 수 있다.
  if (cat && !cats.includes(cat)) cats.unshift(cat);
  const dragged = cards.find(c => c.unit === drag);
  const canDrop = (to: Tier) => Boolean(dragged && pick.canMove(dragged, to));

  const lane = (tier: Tier, title: string, tools?: ReactNode) => (
    <section
      className="lane" data-lane={tier} data-over={over === tier || undefined} aria-label={title}
      onDragOver={e => { if (canDrop(tier)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(tier); } }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null); }}
      onDrop={e => { if (canDrop(tier)) { e.preventDefault(); onMove(drag!, tier); } setDrag(null); setOver(null); }}
    >
      <div><Heading level={2} size="title">{title} <Text color="muted">{laneCount(lanes[tier])}</Text></Heading><Text as="p" size="sm" color="muted">{t(`web.client.tierHint.${tier}`)}</Text></div>
      {tools}
      {lanes[tier].cards.map(c => <BlockCard key={c.unit} card={c} onDrag={u => { setDrag(u); setOver(null); }} {...rest} />)}
      {lanes[tier].cards.length === 0 && (tier !== 'fixed' || fixedKnown) && (
        <Text as="p" color="muted" className="lane-empty">{t(tier === 'off' ? 'web.client.board.emptyOff' : 'web.client.board.emptyChosen')}</Text>
      )}
    </section>
  );

  return (
    <div className="board">
      {lane('off', t('web.client.board.off', { what: t(`web.client.step.${step}`) }), (
        <>
          <SearchInput
            value={query} onChange={e => { setQuery(e.target.value); if (!(e.nativeEvent as InputEvent).isComposing) setFilter(e.target.value); }}
            onCompositionEnd={e => setFilter(e.currentTarget.value)} onClear={() => { setQuery(''); setFilter(''); }}
            clearLabel={t('web.side.clear')} placeholder={t('web.client.board.search')} aria-label={t('web.client.board.search')} />
          {cats.length > 0 && (
            <div className="chips">
              <Chip onPress={() => setCat(null)} isSelected={!cat}>{t('web.client.allCategories')}</Chip>
              {cats.map(c => <Chip key={c} onPress={() => setCat(c)} isSelected={c === cat}>{c}</Chip>)}
            </div>
          )}
        </>
      ))}
      <div className="lane-col">
        {lane('fixed', t('web.client.tier.fixed'), !fixedKnown && <Alert>{t('web.client.tierFixedUnavailable')}</Alert>)}
        {lane('default', t('web.client.tier.default'))}
      </div>
    </div>
  );
}

/** 확인 단계: 칸마다 골라진 블록과 빠진 의존성, 갱신하고 제거할 항목. */
export function Confirm({ pick, state, changes }: { pick: PickLogic; state: PickState; changes: Record<'update' | 'remove', Item[]> }) {
  const t = useT();
  const chosen = [...pick.chosenUnits(state)];
  const fixed = new Set(pick.requiredNow(state));
  const tier = (key: string, units: string[]) => units.length > 0 && (
    <section className="confirm">
      <Heading level={2} size="title">{t(key, { n: units.length })}</Heading>
      <ul>
        {STEPS.map(step => ({ step, here: pick.unitsIn(units, step) })).filter(x => x.here.length).map(({ step, here }) => (
          <li key={step}>
            <strong>{t(`web.client.step.${step}`)}</strong>
            <ul>
              {here.map(u => (
                <li key={u}>
                  {pick.unitName(u)} {pick.unitBadges(state, u).map((b, i) => <Badge key={i} color={b.color}>{b.text}</Badge>)}
                  {pick.unitWhy(u) && <Text size="sm" color="muted"> {t('web.client.why', { why: pick.unitWhy(u) })}</Text>}
                  {pick.missingNotes(state, u).map((n, i) => <Text key={i} as="p" size="sm" color="warn">{n}</Text>)}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
  const list = (action: 'update' | 'remove') => changes[action].length > 0 && (
    <section className="confirm">
      <Heading level={2} size="title">{t(`web.client.confirm.${action}`, { n: changes[action].length })}</Heading>
      <ul>{changes[action].map(i => <li key={itemKey(i)}><Code>{i.id}</Code></li>)}</ul>
    </section>
  );
  return (
    <>
      {chosen.length === 0 && <Text as="p" color="muted">{t('web.client.confirmEmpty')}</Text>}
      {tier('web.client.confirm.fixed', chosen.filter(u => fixed.has(u)))}
      {tier('web.client.confirm.default', chosen.filter(u => !fixed.has(u)))}
      <section className="confirm"><Heading level={2} size="title">{t('web.client.tier.off')}</Heading><Text as="p" color="muted">{t('web.client.confirm.off')}</Text></section>
      {list('update')}
      {list('remove')}
    </>
  );
}
