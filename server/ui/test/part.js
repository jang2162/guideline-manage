// 화면의 .tsx 하나를 브라우저 없이 돌려 보는 도우미. 그 파일의 부품 import 는 이름표로 바꾸고, 우리 상태 함수는 진짜를 쓴다.
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

let loads = 0;

/**
 * src 의 파일 하나를 묶어 불러온다. keep 에 맞는 import 와 JSX 는 진짜이고, 나머지는 globalThis.partStub 에서 받는다.
 * @param {string} file @param {RegExp} keep
 */
export async function loadPart(file, keep) {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL(`../src/${file}`, import.meta.url))], bundle: true, write: false, format: 'esm', jsx: 'automatic', platform: 'node',
    plugins: [{ name: 'stub', setup(b) {
      b.onResolve({ filter: /./ }, a => (a.kind === 'entry-point' || keep.test(a.path) || /jsx-runtime$/.test(a.path) || !a.importer.endsWith(file.split('/').at(-1)) ? null : { path: a.path, namespace: 'stub' }));
      b.onLoad({ filter: /./, namespace: 'stub' }, () => ({
        // esbuild 는 자기 속성만 복사하고 원형은 이어 준다. 어떤 이름이든 답하는 partStub 을 원형에 둔다.
        contents: 'module.exports = Object.create(globalThis.partStub)',
      }));
    } }],
  });
  // 같은 주소는 다시 불러오지 않아 앞 시험의 partStub 을 쓴다. 부를 때마다 다르게 한다.
  return import(`data:text/javascript;base64,${Buffer.from(`${outputFiles[0].text}\n// ${++loads}`).toString('base64')}`);
}

/**
 * partStub 과, 상태를 지키며 다시 그리는 작은 틀. 부품은 이름만 가진 표이고 우리 함수 부품은 펼친다.
 * @param {Record<string, unknown>} [more] 부품 대신 줄 값
 */
export function stage(more = {}) {
  const cells = [];
  let at = 0;
  const cell = init => {
    const i = at++;
    if (!(i in cells)) cells[i] = init();
    return i;
  };
  const marks = new Map();
  const hooks = {
    useState: init => {
      const i = cell(() => (typeof init === 'function' ? init() : init));
      return [cells[i], v => { cells[i] = typeof v === 'function' ? v(cells[i]) : v; }];
    },
    useRef: init => cells[cell(() => ({ current: init }))], useMemo: fn => fn(), useEffect() {}, useT: () => (k, p) => [k, ...Object.values(p ?? {})].join(' '),
  };
  globalThis.partStub = new Proxy({ ...hooks, ...more }, {
    get: (own, name) => {
      if (name in own || typeof name !== 'string' || !/^[A-Z]/.test(name)) return own[name];
      if (!marks.has(name)) marks.set(name, Object.assign(() => null, { mark: name }));
      return marks.get(name);
    },
  });
  /** 그린 요소를 문서 순서로 편다: { type, props, text }. */
  const flat = node => {
    if (node === null || node === undefined || typeof node === 'boolean') return [];
    if (typeof node !== 'object') return [{ type: '#text', props: {}, text: String(node) }];
    if (Array.isArray(node)) return node.flatMap(flat);
    if (typeof node.type === 'function' && !node.type.mark) return flat(node.type(node.props));
    const kids = [node.props.children, node.props.end, node.props.actions].flatMap(flat);
    return [{ type: node.type.mark ?? (typeof node.type === 'string' ? node.type : ''), props: node.props, text: kids.filter(k => k.type === '#text').map(k => k.text).join('') }, ...kids];
  };
  return { render: element => { at = 0; return flat(element); }, close: () => { delete globalThis.partStub; } };
}
