// 프로젝트 폼의 칸 보드: 왼쪽 「선택하지 않은 것」(off), 오른쪽 위 「고정」(fixed)·아래 「기본」(default).
// DOM 을 만지지 않는 순수 함수만 둔다. 고르기 폼(server/ui)이 묶어서 쓴다. 문구는 부르는 쪽의 t() 로 받는다.

/** 보드의 칸. 그리는 순서(왼쪽, 오른쪽 위, 오른쪽 아래)이기도 하다. */
export const LANES = ['off', 'fixed', 'default'];

/** 카드에서 누를 수 있는 이동 버튼의 행선지. 왼쪽 카드는 기본·고정으로, 오른쪽 카드는 빼기와 다른 쪽 칸으로. */
export function moveTargets(tier) {
  if (tier === 'off') return ['default', 'fixed'];
  if (tier === 'fixed') return ['off', 'default'];
  return ['off', 'fixed'];
}

/**
 * 카드를 그 칸으로 옮길 수 있는가. 버튼과 끌어 놓기가 같은 판정을 쓴다.
 * 반영할 수 없는 카드(blocked)는 움직이지 않고, CLI 가 고정을 다루지 못하면(fixedKnown 거짓) 고정 칸으로 가지 못한다.
 * @param {{ tier: string, blocked?: boolean }} card
 * @param {string} to
 * @param {{ fixedKnown: boolean }} ctx
 */
export function canMove(card, to, { fixedKnown }) {
  if (card.blocked || !LANES.includes(to) || to === card.tier) return false;
  return to !== 'fixed' || fixedKnown;
}

/**
 * 왼쪽 칸에서 보이는가: 고른 분류가 카드 분류에 있고, 찾는 말이 카드의 검색 글자(이름·표시 이름·설명 등)에 있다(대소문자 무시).
 * @param {{ cats?: string[], text?: string }} card
 * @param {{ cat?: string | null, query?: string }} filter
 */
export function matches(card, { cat = null, query = '' } = {}) {
  if (cat && !(card.cats ?? []).includes(cat)) return false;
  const q = query.trim().toLowerCase();
  return !q || (card.text ?? '').toLowerCase().includes(q);
}

/**
 * 카드를 칸으로 나눈다. 거르기(분류·검색)는 왼쪽 칸에만 건다 — 오른쪽은 고른 것이라 늘 다 보인다.
 * 칸 안의 순서는 받은 순서(지침은 스택 나무 순서)를 지킨다. 들여쓰기 깊이(depth)는 그 칸에 실제로 그려지는 조상(card.ancestors) 수다 —
 * 거르기로 부모가 숨으면 하위 스택은 들여 쓰지 않는다.
 * @param {{ unit: string, tier: string, ancestors?: string[] }[]} cards
 * @param {{ cat?: string | null, query?: string }} filter
 * @returns {Record<'off' | 'fixed' | 'default', { cards: object[], total: number }>}
 */
export function laneCards(cards, filter = {}) {
  const out = Object.fromEntries(LANES.map(l => [l, { cards: [], total: 0 }]));
  for (const c of cards) {
    const lane = out[c.tier];
    lane.total++;
    if (c.tier !== 'off' || matches(c, filter)) lane.cards.push(c);
  }
  for (const lane of Object.values(out)) {
    const shown = new Set(lane.cards.map(c => c.unit));
    lane.cards = lane.cards.map(c => ({ ...c, depth: (c.ancestors ?? []).filter(a => shown.has(a)).length }));
  }
  return out;
}

/** 칸 제목 옆 개수. 거르기로 숨은 카드가 있으면 「보임/전체」. */
export const laneCount = lane => (lane.cards.length === lane.total ? String(lane.total) : `${lane.cards.length}/${lane.total}`);

/**
 * 카드 한 장의 요약: 지침 파일 수(항상·필요할 때를 합친 것)와 세팅 문서가 있는가. 파일 이름은 쓰지 않는다.
 * @param {{ kind: string }[]} items 블록의 항목
 */
export function contentSummary(items) {
  return { rules: items.filter(i => i.kind === 'rule').length, setup: items.some(i => i.kind === 'setup') };
}

/** 요약 한 줄: 「지침 n개 · 세팅 문서」. 0 인 쪽은 뺀다. 둘 다 없으면 빈 글자. */
export function summaryText({ rules, setup }, t) {
  return [rules ? t('web.client.board.rules', { n: rules }) : '', setup ? t('web.client.setupDoc') : ''].filter(Boolean).join(' · ');
}
