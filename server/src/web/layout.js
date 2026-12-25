import { sendBody } from '../http.js';
import { t, currentLocale } from '../../../cli/src/i18n.js';

/** 이스케이프하지 않고 그대로 넣을 HTML. */
class Raw {
  constructor(s) {
    this.s = s;
  }

  toString() {
    return this.s;
  }
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const raw = s => new Raw(String(s));

export function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ESC[c]);
}

function render(v) {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  return esc(v);
}

/** 보간 값을 이스케이프하는 템플릿 태그. 결과는 Raw 라서 다른 html`` 안에 그대로 들어간다. 배열은 이어 붙인다. */
export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => {
    out += render(v) + strings[i + 1];
  });
  return new Raw(out);
}

/** 경로 조각마다 인코딩한 주소. hrefFor('/raw/', 'rules/한/a.md') → '/raw/rules/%ED%95%9C/a.md' */
export function hrefFor(prefix, p) {
  return prefix + p.split('/').map(encodeURIComponent).join('/');
}

/** 상위 디렉터리 경로. 최상위면 ''. */
export function parentOf(p) {
  const i = p.lastIndexOf('/');
  return i === -1 ? '' : p.slice(0, i);
}

/**
 * 새 화면(ui.js)을 그리지 못할 때의 오류 화면. 부품과 스타일 없이 글만 보낸다.
 */
export function errorPage(res, status, message, headers = {}) {
  const page = html`<!doctype html>
<html lang="${currentLocale().lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${status}</title>
</head>
<body>
<h1>${status}</h1>
<p>${message}</p>
<p><a href="/">${t('web.backHome')}</a></p>
</body>
</html>
`.toString();
  sendBody(res, status, page, 'text/html; charset=utf-8', { 'Cache-Control': 'no-store', ...headers });
}

/** 목록 한 쪽의 행 수. */
export const PAGE_SIZE = 30;

// 이 위의 쪽 번호는 1쪽으로 본다. offset 이 SQLite 정수 범위를 넘으면 쿼리가 실패한다.
const MAX_PAGE = 1_000_000;

/** `?page=` 를 1 이상 MAX_PAGE 이하 정수로. 아니면 1. */
export function pageOf(url) {
  const n = Number(url.searchParams.get('page'));
  return Number.isSafeInteger(n) && n >= 1 && n <= MAX_PAGE ? n : 1;
}
