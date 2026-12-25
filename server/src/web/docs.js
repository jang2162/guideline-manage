// 문서 화면: docs/<이름>.md 를 사람이 읽고 관리하는 곳. 프로젝트로 보내지 않는다(cli/src/sources.js).
// 작성 규칙과 관리 지침 추가분은 에이전트도 읽는 문서라 따로 묶고, 웹에서 이름 바꾸기·삭제를 막는다(edit.js).
import { HttpError } from '../http.js';
import { isAdmin, requireReadWeb } from './auth.js';
import { docHref, PROTECTED_DOCS } from './blocks.js';
import { fileProps } from './browse.js';
import { frameProps, sendUi } from './ui.js';
import { DOC_PATH } from '../../../cli/src/store-paths.js';
import { t } from '../../../cli/src/i18n.js';

/** 문서의 첫 `# 제목`. 없으면 파일 이름. */
function titleOf(head, p) {
  const text = head.read(p)?.toString('utf8') ?? '';
  const m = /^# +(.+?)\s*#*\s*$/m.exec(text);
  return m ? m[1] : p.slice('docs/'.length);
}

async function docsPage(ctx) {
  const name = (ctx.params.name ?? '').normalize('NFC');
  const all = [...ctx.head.hashes.keys()].filter(p => DOC_PATH.test(p)).sort();
  const plain = all.filter(p => !PROTECTED_DOCS.includes(p));
  const agents = all.filter(p => PROTECTED_DOCS.includes(p));
  const current = name ? `docs/${name}` : (plain[0] ?? agents[0] ?? null);
  if (current !== null && !all.includes(current)) throw new HttpError(404, t('api.noFile'));
  const title = current ? `${t('web.tab.docs')} · ${titleOf(ctx.head, current)}` : t('web.tab.docs');
  const link = p => ({ path: p, title: titleOf(ctx.head, p), href: docHref(p), current: p === current });
  const { file, slots } = current ? await fileProps(ctx, current) : { file: null, slots: {} };
  sendUi(ctx, 200, {
    screen: 'docs', title, slots,
    props: { frame: frameProps(ctx, 'docs'), title: current ? titleOf(ctx.head, current) : t('web.tab.docs'), plain: plain.map(link), agents: agents.map(link), add: isAdmin(ctx) ? '/new?dir=docs' : null, file },
  });
}

/** /docs 를 등록한다. 보기는 GUIDELINE_PUBLIC_READ 를 따른다. */
export function registerDocs(router) {
  router.add('GET', '/docs', async ctx => {
    if (requireReadWeb(ctx)) await docsPage(ctx);
  });
  router.add('GET', '/docs/:name', async ctx => {
    if (requireReadWeb(ctx)) await docsPage(ctx);
  });
}
