// 서버 시험의 표본 DB 를 만든다: node scripts/make-fixture.js <만들 파일>
// server/test/fixtures/0.33.1/guideline.db 는 0.33.1 의 코드로 이 스크립트를 돌린 것이다. 스키마가 바뀌면 그 버전의 표본을 새 폴더에 더한다.
import fs from 'node:fs';
import { setLocale, createI18n } from '../cli/src/i18n.js';
import { openDb } from '../server/src/db.js';
import { createStore } from '../server/src/store.js';
import { createTokens } from '../server/src/tokens.js';
import { createProposals } from '../server/src/proposals.js';
import { createForms } from '../server/src/forms.js';

const file = process.argv[2];
if (!file || fs.existsSync(file)) {
  console.error(file ? `이미 있습니다: ${file}` : '사용법: node scripts/make-fixture.js <만들 파일>');
  process.exit(2);
}
setLocale(createI18n({ env: { GUIDELINE_LANG: 'ko', GUIDELINE_LOCALES_DIR: '/nonexistent' } }));

let at = Date.parse('2026-11-01T00:00:00.123Z');
const now = () => new Date((at += 61_000));
const db = openDb(file);
const store = createStore(db, { now });
const tokens = createTokens(db, { now });
const proposals = createProposals(db, store, { now });
const forms = createForms(db, { now });
const web = { author: 'admin', source: 'web' };
const rule = (title, body = '본문\n') => `---\nload: always\n---\n\n# ${title}\n\n${body}`;

store.commit({ author: 'system', source: 'seed', message: 'seed (ko)', changes: { 'docs/authoring.md': '# 작성 규칙\n' } });
store.commit({ ...web, message: '채움', changes: {
  'rules/base/README.md': '---\nlabel: 기본\ncategories: [common]\n---\n\n# base\n\n모든 프로젝트.\n',
  'rules/base/00-agent.md': rule('에이전트'),
  'rules/base/01-ref.md': '---\nload: reference\nwhen: "커밋할 때"\n---\n\n# 참조\n\nA\nB\nC\n',
  'rules/base/orca/00-x.md': rule('하위'),
  'rules/한글/00-가.md': rule('한글 경로'),
  'rules/base-x/Z.md': rule('대문자'),
  'skills/demo/SKILL.md': '---\nname: demo\ndescription: 데모\n---\n\n본문\n',
  'skills/demo/logo.bin': Buffer.from([0, 1, 2, 255, 254, 0]),
  'skills/demo/empty.txt': '',
  'agents/helper.md': '---\nname: helper\ndescription: 도우미\n---\n\n본문\n',
  'mcp/tool/README.md': '# tool\n\n도구.\n',
  'mcp/tool/server.json': '{ "command": "npx", "args": ["tool"] }\n',
} });
const reader = tokens.issue({ name: 'cli-reader', scope: 'read' });
const writer = tokens.issue({ name: 'cli-writer', scope: 'propose' });
const manager = tokens.issue({ name: 'manager', scope: 'admin' });
const gone = tokens.issue({ name: 'gone', scope: 'read' });
tokens.revoke(gone.id);
const hidden = tokens.issue({ name: 'hidden', scope: 'read' });
tokens.revoke(hidden.id);
tokens.remove(hidden.id);

store.commit({ ...web, message: '고침', changes: { 'rules/base/01-ref.md': '---\nload: reference\nwhen: "커밋할 때"\n---\n\n# 참조\n\nA\nB2\nC\n' } });
store.commit({ ...web, message: '지움', changes: { 'rules/base-x/Z.md': null } });
store.revertFile('rules/base/01-ref.md', 2, { author: 'admin' });
store.revertRevision(4, { author: 'admin' });
const base = p => store.headHashes().get(p) ?? null;
const propose = (token, name, title, changes, opts) => proposals.submit({ title, description: '설명', project: 'demo', tokenId: token.id, author: name, changes }, opts);
propose(writer, 'cli-writer', '받아들일 제안', [{ path: 'rules/base/00-agent.md', content: Buffer.from(rule('에이전트', '새 본문\n')), base: base('rules/base/00-agent.md') }]);
proposals.accept(1);
propose(writer, 'cli-writer', '거절할 제안', [{ path: 'agents/helper.md', content: null, base: base('agents/helper.md') }]);
proposals.reject(2, '아직 씁니다');
propose(writer, 'cli-writer', '기다리는 제안', [
  { path: 'rules/base/02-new.md', content: Buffer.from(rule('새 지침')), base: null },
  { path: 'skills/demo/logo.bin', content: Buffer.from([9, 0, 9]), base: base('skills/demo/logo.bin') },
]);
propose(writer, 'cli-writer', '낡은 제안', [{ path: 'rules/base/01-ref.md', content: Buffer.from('---\nload: reference\nwhen: "커밋할 때"\n---\n\n# 참조\n\nA\nB3\nC\n'), base: base('rules/base/01-ref.md') }]);
propose(manager, 'manager', '바로 반영', [{ path: 'rules/base/01-ref.md', content: Buffer.from('---\nload: reference\nwhen: "커밋할 때"\n---\n\n# 참조\n\nA\nB4\nC\n'), base: base('rules/base/01-ref.md') }], { apply: true });

const payload = { formVersion: 2, revision: 1, project: { name: 'p', path: '/x/p' }, items: [], overrides: [] };
const done = forms.create({ tokenId: reader.id, revision: 1, payload });
forms.finish(done.id, 'submitted', { version: 1, revision: 1, project: null, items: [], blocked: [] });
forms.create({ tokenId: null, revision: 1, payload });
db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE');
db.close();
// 원문은 다시 볼 수 없으므로 표본의 토큰을 함께 적는다. 이 DB 에서만 쓰는 값이다.
fs.writeFileSync(`${file}.tokens.json`, `${JSON.stringify({ reader: reader.token, writer: writer.token, manager: manager.token, gone: gone.token, form: done.id }, null, 2)}\n`);
