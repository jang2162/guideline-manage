/**
 * Accept 헤더의 범위 하나가 type/subtype 에 맞는 정도. 정확히 맞으면 3, type/* 면 2, *\/* 면 1, 아니면 0.
 * @param {string} range
 * @param {string} type
 */
function specificity(range, type) {
  if (range === type) return 3;
  if (range === `${type.split('/')[0]}/*`) return 2;
  return range === '*/*' ? 1 : 0;
}

/**
 * Accept 헤더에서 type 의 q 값, 그 q 를 준 범위가 적힌 순서, 그 범위가 type 을 직접 적었는가.
 * RFC 9110 처럼 가장 구체적으로 맞는 범위를 쓴다. 맞는 범위가 없으면 q 0.
 * @param {{ range: string, q: number }[]} ranges
 * @param {string} type
 * @returns {{ q: number, at: number, exact: boolean }}
 */
function match(ranges, type) {
  let best = 0;
  let out = { q: 0, at: Infinity, exact: false };
  ranges.forEach((r, at) => {
    const s = specificity(r.range, type);
    if (s > best) [best, out] = [s, { q: r.q, at, exact: s === 3 }];
  });
  return out;
}

// RFC 9110 의 qvalue: 0 이나 1 뒤에 소수 셋째 자리까지. 1 은 소수가 0 뿐이다.
const QVALUE = /^(0(\.\d{0,3})?|1(\.0{0,3})?)$/;

/**
 * Accept 헤더의 범위들. q 가 qvalue 형식이 아닌 범위가 하나라도 있으면 헤더 전체를 믿지 않고 null.
 * @param {string} accept
 */
function parseAccept(accept) {
  const ranges = [];
  for (const part of accept.split(',')) {
    const [range, ...params] = part.split(';').map(x => x.trim().toLowerCase());
    if (!range) continue;
    const qp = params.find(p => /^q\s*=/.test(p));
    const v = qp === undefined ? '1' : qp.replace(/^q\s*=\s*/, '');
    if (!QVALUE.test(v)) return null;
    ranges.push({ range, q: Number(v) });
  }
  return ranges;
}

/**
 * 요청이 HTML 보다 글(text/markdown·text/plain)을 더 원하는가.
 * q 가 높은 쪽이 이긴다. 같은 q 면 text/markdown·text/plain 을 직접 적은 범위가 text/html 의 q 를 준 범위보다
 * 먼저 적혔을 때만 글이다. 와일드카드(*\/*, text/*)로 얻은 q 는 순서로 이기지 못한다.
 * 에이전트는 `text/markdown, text/html, *\/*` 처럼 원하는 것을 앞에 적고, 브라우저는 text/html 을 맨 앞에 적는다.
 * Accept 가 없거나 읽을 수 없으면 무엇이든 받는다는 뜻으로 보고 HTML.
 * @param {string | undefined} accept
 */
export function prefersText(accept) {
  const ranges = accept ? parseAccept(accept) : null;
  if (!ranges) return false;
  const html = match(ranges, 'text/html');
  const wins = text => text.q > html.q || (text.q === html.q && text.q > 0 && text.exact && text.at < html.at);
  return wins(match(ranges, 'text/markdown')) || wins(match(ranges, 'text/plain'));
}
