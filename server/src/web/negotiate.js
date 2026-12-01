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
 * Accept 헤더에서 type 의 q 값. RFC 9110 처럼 가장 구체적으로 맞는 범위의 q 를 쓴다. 맞는 범위가 없으면 0.
 * q 가 숫자가 아닌 범위는 버린다.
 * @param {{ range: string, q: number }[]} ranges
 * @param {string} type
 */
function qualityOf(ranges, type) {
  let best = 0;
  let q = 0;
  for (const r of ranges) {
    const s = specificity(r.range, type);
    if (s > best) [best, q] = [s, r.q];
  }
  return q;
}

/** @param {string} accept */
function parseAccept(accept) {
  return accept.split(',').map(part => {
    const [range, ...params] = part.split(';').map(x => x.trim().toLowerCase());
    const qp = params.find(p => /^q\s*=/.test(p));
    const v = qp === undefined ? '1' : qp.replace(/^q\s*=\s*/, '');
    return { range, q: v === '' ? NaN : Number(v) };
  }).filter(r => r.range && Number.isFinite(r.q));
}

/**
 * 요청이 HTML 보다 글(text/markdown·text/plain)을 더 원하는가. 같은 q 면 HTML 을 고른다.
 * Accept 가 없으면 무엇이든 받는다는 뜻이라 HTML.
 * @param {string | undefined} accept
 */
export function prefersText(accept) {
  if (!accept) return false;
  const ranges = parseAccept(accept);
  const text = Math.max(qualityOf(ranges, 'text/markdown'), qualityOf(ranges, 'text/plain'));
  return text > qualityOf(ranges, 'text/html');
}
