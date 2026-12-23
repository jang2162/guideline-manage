// 서버가 보낸 HTML 을 사람과 낭독기가 보는 대로(역할, 이름, 보이는 글) 읽는다. 화면 시험이 태그와 클래스에 기대지 않게 하는 도우미다.
// 우리 서버가 낸 올바른 HTML 만 읽으면 되므로 오류 복구는 하지 않는다.
import assert from 'node:assert/strict';

const VOID = new Set(['area', 'base', 'br', 'col', 'hr', 'img', 'input', 'link', 'meta', 'source', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title']);
const SKIP = new Set(['head', 'script', 'style', 'template', 'noscript', 'textarea']);
const INLINE = new Set(['a', 'abbr', 'b', 'code', 'em', 'i', 'small', 'span', 'strong']);
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const decode = s => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, hex, dec, name) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTITY[name] ?? m));
const squash = s => s.replace(/\s+/g, ' ').trim();

const ROLE_OF_TAG = {
  main: 'main', nav: 'navigation', aside: 'complementary', header: 'banner', button: 'button', table: 'table', tr: 'row', td: 'cell', th: 'columnheader',
  select: 'combobox', option: 'option', textarea: 'textbox', form: 'form', ul: 'list', ol: 'list', li: 'listitem', summary: 'button', img: 'img', dialog: 'dialog',
};
const ROLE_OF_INPUT = { hidden: null, checkbox: 'checkbox', radio: 'radio', search: 'searchbox', file: 'file', password: 'textbox', text: 'textbox', submit: 'button' };

class El {
  constructor(tag, attrs, parent) {
    Object.assign(this, { tag, attrs, parent, kids: [] });
  }

  get role() {
    // react-aria 의 표는 화살표로 다니는 grid 다. 시험은 표로 본다.
    if (this.attrs.role) return { grid: 'table', gridcell: 'cell', rowheader: 'cell' }[this.attrs.role] ?? this.attrs.role;
    if (this.tag === 'a') return 'href' in this.attrs ? 'link' : null;
    if (/^h[1-6]$/.test(this.tag)) return 'heading';
    // main 이나 section 안의 header 는 화면의 머리가 아니다.
    if (this.tag === 'header' && this.closest(n => ['main', 'section', 'article', 'aside', 'nav'].includes(n.tag))) return null;
    if (this.tag === 'input') return ROLE_OF_INPUT[this.attrs.type ?? 'text'] ?? null;
    return ROLE_OF_TAG[this.tag] ?? null;
  }

  get hidden() {
    return 'hidden' in this.attrs || this.attrs['aria-hidden'] === 'true' || this.attrs.type === 'hidden';
  }

  /** 보이는 글. 빈칸은 하나로 줄이고, 블록 요소 사이는 띄운다. */
  get text() {
    // 붙어 있는 요소(배지 둘, 이름과 꼬리표)는 화면에서 떨어져 보이므로 띄운다. 글과 요소 사이는 원문대로 둔다.
    const join = kids => kids.map((k, i) => (i && typeof k !== 'string' && typeof kids[i - 1] !== 'string' ? ' ' : '') + walk(k)).join('');
    const walk = n => (typeof n === 'string' ? n : n.hidden || SKIP.has(n.tag) ? '' : INLINE.has(n.tag) ? join(n.kids) : ` ${join(n.kids)} `);
    return squash(join(this.kids));
  }

  /** 접근명: aria-labelledby, aria-label, <label>, alt, 글 순서. */
  get name() {
    const { attrs } = this;
    if (attrs['aria-labelledby']) return squash(attrs['aria-labelledby'].split(' ').map(id => this.root.find(n => n.attrs.id === id)?.text ?? '').join(' '));
    if (attrs['aria-label']) return attrs['aria-label'];
    if (['input', 'select', 'textarea'].includes(this.tag)) {
      const label = (attrs.id && this.root.find(n => n.tag === 'label' && n.attrs.for === attrs.id)) || this.closest(n => n.tag === 'label');
      return label ? label.text : attrs.placeholder ?? '';
    }
    if (this.tag === 'img') return attrs.alt ?? '';
    const alt = this.text ? '' : this.findAll(n => n.tag === 'img' && !n.hidden).map(n => n.attrs.alt ?? '').join(' ');
    return this.text || squash(alt);
  }

  get root() {
    return this.parent ? this.parent.root : this;
  }

  /** 폼 칸의 값. */
  get value() {
    return this.tag === 'textarea' ? this.kids.join('') : this.attrs.value ?? '';
  }

  get href() {
    return this.attrs.href;
  }

  /** 지금 보고 있는 화면이나 고른 것인가. */
  get current() {
    return Boolean(this.attrs['aria-current']) && this.attrs['aria-current'] !== 'false';
  }

  get disabled() {
    return 'disabled' in this.attrs || this.attrs['aria-disabled'] === 'true';
  }

  closest(test) {
    return test(this) ? this : this.parent?.closest(test) ?? null;
  }

  findAll(test) {
    return this.kids.flatMap(k => (typeof k === 'string' ? [] : [...(test(k) ? [k] : []), ...k.findAll(test)]));
  }

  find(test) {
    return this.findAll(test)[0] ?? null;
  }

  /** 역할이 같고 이름이 맞는 요소들. name 은 글자(똑같음)나 정규식. */
  all(role, name) {
    return this.findAll(n => n.role === role && !n.closest(x => x.hidden) && (name === undefined || (name instanceof RegExp ? name.test(n.name) : n.name === name)));
  }

  /** 하나뿐이어야 하는 요소. 없거나 여럿이면 그 역할의 이름들을 보이며 실패한다. */
  get(role, name) {
    const found = this.all(role, name);
    assert.equal(found.length, 1, `${role} ${name ?? ''}: ${found.length}개. 있는 것: ${this.all(role).map(n => JSON.stringify(n.name)).join(', ')}`);
    return found[0];
  }

  /** 그 주소로 가는 첫 링크. 없으면 null. */
  link(href) {
    return this.all('link').find(n => n.href === href) ?? null;
  }

  /** 링크 주소들, 문서 순서. */
  get hrefs() {
    return this.all('link').map(n => n.href);
  }

  /** 그 주소로 내는 폼들(action 속성 그대로). */
  forms(action) {
    return this.findAll(n => n.tag === 'form' && (action === undefined || n.attrs.action === action));
  }

  /** 제출하는 이름이 name 인 칸. 숨긴 칸도 찾는다. 없으면 null. */
  field(name) {
    return this.find(n => ['input', 'select', 'textarea'].includes(n.tag) && n.attrs.name === name);
  }

  /** 차이 보기에 이 줄이 있는가. line 은 `+글` 이나 `-글` 이다. */
  hasDiffLine(line) {
    // @develma/ui 의 DiffView 는 기호를 CSS 로 그리고 묶음을 ins 와 del 로 감싼다.
    const tag = line[0] === '-' ? 'del' : 'ins';
    if (this.find(n => n.tag === tag && n.find(x => x.tag === 'span' && x.text === squash(line.slice(1))))) return true;
    const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // 줄마다 요소 하나로 그리므로 요소 사이를 모두 띄워 읽는다.
    const walk = n => (typeof n === 'string' ? n : ` ${n.kids.map(walk).join('')} `);
    return new RegExp(`(^|\\s)${line[0] === '-' ? '[-−]' : '\\+'}\\s*${esc(squash(line.slice(1)))}(\\s|$)`).test(squash(walk(this)));
  }
}

/** HTML 을 읽어 뿌리 요소를 준다. */
export function read(html) {
  const root = new El('#root', {}, null);
  let at = root;
  const token = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-z][\w-]*)\s*>|<([a-z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?|\s*\/(?=>))*)\s*>/gi;
  let last = 0;
  const addText = s => { if (s) at.kids.push(decode(s)); };
  for (let m; (m = token.exec(html));) {
    addText(html.slice(last, m.index));
    last = token.lastIndex;
    if (m[1]) {
      const open = at.closest(n => n.tag === m[1].toLowerCase());
      assert.ok(open, `여는 태그가 없는 </${m[1]}>`);
      at = open.parent;
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      const attrs = Object.fromEntries([...m[3].matchAll(/([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)].map(a => [a[1].toLowerCase(), decode(a[2] ?? a[3] ?? a[4] ?? '')]));
      // li, p, tr 처럼 닫는 태그를 생략하는 HTML 은 우리 서버가 내지 않는다.
      const el = new El(tag, attrs, at);
      at.kids.push(el);
      if (RAW.has(tag)) {
        const end = html.toLowerCase().indexOf(`</${tag}`, last);
        const raw = html.slice(last, end);
        // 브라우저처럼 textarea 의 첫 줄바꿈 하나는 버린다.
        el.kids.push(tag === 'textarea' || tag === 'title' ? decode(raw.replace(/^\n/, '')) : raw);
        last = html.indexOf('>', end) + 1;
        token.lastIndex = last;
      } else if (!VOID.has(tag)) at = el;
    }
  }
  addText(html.slice(last));
  return root;
}

/** 블록 상세 왼쪽의 블록 목록: 찾기 칸이 있는 곁 영역. */
export const blockPanel = page => page.all('complementary').find(a => a.all('searchbox').length) ?? null;

/** 블록 상세의 파일 목록: 「파일」 제목이 있는 곁 영역. */
export const filePanel = page => page.all('complementary').find(a => a.all('heading', '파일').length) ?? null;

/** 본문 제목 위의 빵부스러기 [글, 주소]. */
export const crumbs = page => {
  const nav = page.get('main').all('navigation')[0];
  return nav ? nav.all('link').map(n => [n.text, n.href]) : [];
};

/** 스택 상세의 「하위 스택」 절. 없으면 null. */
export const childStacks = page => page.get('main').all('heading', '하위 스택')[0]?.parent ?? null;
