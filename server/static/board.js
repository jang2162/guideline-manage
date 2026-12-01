// 프로젝트 폼의 칸 보드: 왼쪽 「선택하지 않은 것」(off), 오른쪽 위 「고정」(fixed)·아래 「기본」(default).
// DOM 을 만지지 않는 순수 함수만 둔다. forms.js 가 카드 데이터를 모아 여기서 HTML 을 받고, 이벤트를 이어 붙인다.
// 브라우저에서도 노드 테스트에서도 그대로 불러오므로 다른 파일을 import 하지 않는다. 문구는 부르는 쪽의 t() 로 받는다.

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

const BUTTON_KEY = {
  off: { default: 'web.client.board.toDefault', fixed: 'web.client.board.toFixed' },
  fixed: { off: 'web.client.board.out', default: 'web.client.board.toDefaultDown' },
  default: { off: 'web.client.board.out', fixed: 'web.client.board.toFixedUp' },
};

/**
 * 카드 한 장. card 의 HTML 조각(nameHtml·badges·lines·extra)은 부르는 쪽이 이스케이프해서 준다.
 * @param {object} card { unit, tier, nameHtml, label, cats, badges, lines, summary | meta, extra, blocked, depth, remove }
 * @param {{ t: Function, esc: Function, fixedKnown: boolean }} ctx
 */
export function cardHtml(card, { t, esc, fixedKnown }) {
  const buttons = moveTargets(card.tier).map(to => {
    const ok = canMove(card, to, { fixedKnown });
    const title = to === 'fixed' && !fixedKnown ? t('web.client.tierFixedUnavailable') : t(`web.client.tierHint.${to}`);
    return `<button type="button" class="secondary move move-${to}" data-move="${esc(card.unit)}" data-to="${to}" title="${esc(title)}"`
      + ` aria-label="${esc(t('web.client.board.moveLabel', { name: card.label, to: t(`web.client.tier.${to}`) }))}"${ok ? '' : ' disabled'}>`
      + `${esc(t(BUTTON_KEY[card.tier][to]))}</button>`;
  }).join('');
  const summary = card.summary ? summaryText(card.summary, t) : card.meta ?? '';
  const cls = ['bcard', card.depth ? 'child' : '', card.blocked ? 'blocked' : '', card.remove ? 'remove' : ''].filter(Boolean).join(' ');
  return `<div class="${cls}" data-card="${esc(card.unit)}" data-depth="${Math.min(card.depth ?? 0, 5)}" tabindex="-1"${card.blocked ? '' : ' draggable="true"'}>`
    + `<div class="bcard-top"><span class="bcard-name">${card.nameHtml}</span>`
    + `${card.cats?.length ? `<span class="cats">[${esc(card.cats.join(', '))}]</span>` : ''}`
    + `${(card.badges ?? []).join('')}<span class="moves">${buttons}</span></div>`
    + (card.lines ?? []).join('')
    + (summary || card.extra ? `<div class="bcard-meta"><span class="meta">${esc(summary)}</span>${card.extra ?? ''}</div>` : '')
    + '</div>';
}

/**
 * 보드 전체. 왼쪽 칸에 검색 칸과 분류 칩을 둔다(거르기는 왼쪽에만 걸리므로 그 칸 안에 있다).
 * @param {{ step: string, cards: object[], cat: string | null, query: string, cats: string[], fixedKnown: boolean, t: Function, esc: Function }} opts
 */
export function boardHtml({ step, cards, cat = null, query = '', cats = [], fixedKnown, t, esc }) {
  const lanes = laneCards(cards, { cat, query });
  // 빈 칸 안내. 고정을 다루지 못하는 폼의 고정 칸은 그 안내(lane-note)만 둔다 — 끌어 놓을 수 없으니 「끌어 놓으라」 고 하지 않는다.
  const emptyText = name => (name === 'off' ? t('web.client.board.emptyOff') : name === 'fixed' && !fixedKnown ? '' : t('web.client.board.emptyChosen'));
  const ctx = { t, esc, fixedKnown };
  const list = (name, lane) => `<div class="lane-list">${lane.cards.length ? lane.cards.map(c => cardHtml(c, ctx)).join('')
    : emptyText(name) ? `<p class="lane-empty">${esc(emptyText(name))}</p>` : ''}</div>`;
  const head = (name, title) => `<h3>${esc(title)} <span class="lane-n" data-count="${name}">${esc(laneCount(lanes[name]))}</span></h3>`
    + `<p class="lane-hint">${esc(t(`web.client.tierHint.${name}`))}</p>`;
  const chips = cats.length
    ? `<div class="chips lane-chips">${[`<button type="button" class="chip${cat ? '' : ' on'}" data-cat="">${esc(t('web.client.allCategories'))}</button>`,
      ...cats.map(c => `<button type="button" class="chip${c === cat ? ' on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`)].join('')}</div>`
    : '';
  const search = `<input type="search" class="lane-search" data-search="${esc(step)}" value="${esc(query)}" placeholder="${esc(t('web.client.board.search'))}" aria-label="${esc(t('web.client.board.search'))}">`;
  const lane = (name, title, extra = '') => `<section class="lane lane-${name}" data-lane="${name}" aria-label="${esc(title)}">${head(name, title)}${extra}${list(name, lanes[name])}</section>`;
  const fixedNote = fixedKnown ? '' : `<p class="lane-note">${esc(t('web.client.tierFixedUnavailable'))}</p>`;
  // 칸 제목은 lane() 이 이스케이프한다.
  const title = {
    off: t('web.client.board.off', { what: t(`web.client.step.${step}`) }),
    fixed: t('web.client.tier.fixed'),
    default: t('web.client.tier.default'),
  };
  return `<div class="board" data-board="${esc(step)}">`
    + `<div class="board-col">${lane('off', title.off, search + chips)}</div>`
    + `<div class="board-col">${lane('fixed', title.fixed, fixedNote)}${lane('default', title.default)}</div>`
    + '</div>';
}
