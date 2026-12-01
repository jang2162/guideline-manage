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
 * Accept 헤더에서 type 의 q 값과, 그 q 를 준 범위가 적힌 순서. RFC 9110 처럼 가장 구체적으로 맞는 범위를 쓴다.
 * 맞는 범위가 없으면 q 0.
 * @param {{ range: string, q: number }[]} ranges
 * @param {string} type
 * @returns {{ q: number, at: number }}
 */
function match(ranges, type) {
  let best = 0;
  let out = { q: 0, at: Infinity };
  ranges.forEach((r, at) => {
    const s = specificity(r.range, type);
    if (s > best) [best, out] = [s, { q: r.q, at }];
  });
  return out;
}

/**
 * Accept 헤더의 범위들. q 가 숫자가 아니거나 음수인 범위가 하나라도 있으면 헤더 전체를 믿지 않고 null.
 * q 가 1 보다 크면 1 로 자른다.
 * @param {string} accept
 */
function parseAccept(accept) {
  const ranges = [];
  for (const part of accept.split(',')) {
    const [range, ...params] = part.split(';').map(x => x.trim().toLowerCase());
    if (!range) continue;
    const qp = params.find(p => /^q\s*=/.test(p));
    const v = qp === undefined ? '1' : qp.replace(/^q\s*=\s*/, '');
    const q = v === '' ? NaN : Number(v);
    if (!Number.isFinite(q) || q < 0) return null;
    ranges.push({ range, q: Math.min(q, 1) });
  }
  return ranges;
}

/**
 * 요청이 HTML 보다 글(text/markdown·text/plain)을 더 원하는가.
 * q 가 높은 쪽이 이기고, 같은 q 면 그 q 를 준 범위가 Accept 에 먼저 적힌 쪽이 이긴다(같은 범위면 HTML).
 * 에이전트는 `text/markdown, text/html, *\/*` 처럼 원하는 것을 앞에 적고, 브라우저는 text/html 을 맨 앞에 적는다.
 * Accept 가 없거나 읽을 수 없으면 무엇이든 받는다는 뜻으로 보고 HTML.
 * @param {string | undefined} accept
 */
export function prefersText(accept) {
  const ranges = accept ? parseAccept(accept) : null;
  if (!ranges) return false;
  const [md, plain] = [match(ranges, 'text/markdown'), match(ranges, 'text/plain')];
  const text = md.q > plain.q || (md.q === plain.q && md.at < plain.at) ? md : plain;
  const html = match(ranges, 'text/html');
  if (text.q !== html.q) return text.q > html.q;
  return text.q > 0 && text.at < html.at;
}
