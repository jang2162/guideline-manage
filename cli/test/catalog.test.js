import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeDocsRepo, write, ALWAYS, reference } from './helpers.js';
import { stacks, stackFiles, stackTiers, stackOverrides, skills, subagents, mcpServers, ignored, warnings, stackSetup, stackWhen, expandBlocks, elementCategories, elementLabels, blockKeys, fileCategories } from '../src/catalog.js';
import { catalogSummary } from '../src/summary.js';
import { catalogView } from '../src/catalog-view.js';

test('stacks 는 지침 파일이 있는 스택만 정렬해 돌려주고 뼈대 스택은 뺀다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(stacks(root), ['base', 'demo']);
});

test('stackFiles 는 한 스택의 NN-<주제>.md 만 정렬해 돌려준다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/base/README.md', '설명\n');
  assert.deepEqual(stackFiles('base', root), ['rules/base/00-alpha.md', 'rules/base/01-beta.md']);
  assert.deepEqual(stackFiles('demo', root), ['rules/demo/00-rules.md']);
});

test('skills 는 SKILL.md 가 있는 디렉터리만 돌려준다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'skills/no-skill/README.md', '없음\n');
  assert.deepEqual(skills(root), ['demo-skill']);
});

test('rules·skills 디렉터리가 없어도 빈 목록을 돌려준다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.rmSync(`${root}/rules`, { recursive: true });
  fs.rmSync(`${root}/skills`, { recursive: true });
  assert.deepEqual(stacks(root), []);
  assert.deepEqual(skills(root), []);
});

test('ignored 는 이름 규칙에 안 맞는 지침 파일과 SKILL.md 가 없는 스킬 디렉터리를 모은다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/base/README.md', '설명\n');
  write(root, 'rules/base/not-a-rule.md', '규칙 아님\n');
  write(root, 'rules/demo/README.md', '설명\n');
  write(root, 'rules/demo/오타.md', '규칙 아님\n');
  write(root, 'skills/no-skill/README.md', '없음\n');
  assert.deepEqual(ignored(root), [
    { path: 'rules/base/not-a-rule.md', reason: '파일 이름이 NN-<주제>.md 형식이 아닙니다.' },
    { path: 'rules/demo/오타.md', reason: '파일 이름이 NN-<주제>.md 형식이 아닙니다.' },
    { path: 'skills/no-skill/', reason: 'SKILL.md가 없습니다.' },
  ]);
});

test('ignored 는 뼈대 스택의 README.md 를 무시 대상으로 치지 않는다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(ignored(root), []);
});

const AGENT = (name, description = '맡길 때') => `---\nname: ${name}\ndescription: ${description}\ntools: [Read]\n---\n\n본문\n`;

test('subagents 는 조건을 만족하는 agents/*.md 만 정렬해 돌려준다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'agents/reviewer.md', AGENT('reviewer'));
  write(root, 'agents/builder.md', AGENT('builder'));
  write(root, 'agents/README.md', '설명\n');
  write(root, 'agents/.gitkeep', '');
  write(root, 'agents/.DS_Store', '');
  assert.deepEqual(subagents(root), ['builder', 'reviewer']);
  assert.deepEqual(ignored(root), []);
});

test('ignored 는 서브에이전트가 못 되는 항목을 이유와 함께 모은다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'agents/no-fm.md', '# 제목\n');
  write(root, 'agents/Wrong.md', AGENT('wrong'));
  write(root, 'agents/no-desc.md', '---\nname: no-desc\n---\n');
  write(root, 'agents/nested/inner.md', AGENT('inner'));
  write(root, 'agents/codex.toml', 'name = "codex"\n');
  assert.deepEqual(subagents(root), []);
  assert.deepEqual(ignored(root), [
    { path: 'agents/Wrong.md', reason: 'name이 파일 이름과 다릅니다.' },
    { path: 'agents/codex.toml', reason: '.md 파일이 아닙니다.' },
    { path: 'agents/nested/', reason: '하위 디렉터리는 읽지 않습니다.' },
    { path: 'agents/no-desc.md', reason: 'description이 없습니다.' },
    { path: 'agents/no-fm.md', reason: 'frontmatter가 없습니다.' },
  ]);
});

test('mcpServers 는 읽히는 서버를 이름순으로, 참조하는 환경 변수와 함께 돌려준다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'mcp/gitlab/server.json', JSON.stringify({
    type: 'http', url: 'https://gitlab.example.com/mcp', headers: { Authorization: 'Bearer ${GITLAB_TOKEN}' },
  }));
  write(root, 'mcp/gitlab/README.md', '설명\n');
  write(root, 'mcp/context7/server.json', JSON.stringify({ type: 'stdio', command: 'npx', args: ['-y', 'c7'] }));
  write(root, 'mcp/.gitkeep', '');
  write(root, 'mcp/README.md', '설명\n');
  assert.deepEqual(mcpServers(root), [
    { name: 'context7', envVars: [] },
    { name: 'gitlab', envVars: ['GITLAB_TOKEN'] },
  ]);
  assert.deepEqual(ignored(root), []);
  assert.deepEqual(warnings(root), []);
});

test('ignored 는 MCP 가 못 되는 항목을 이유와 함께 모은다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'mcp/jira/README.md', '설명\n');
  write(root, 'mcp/broken/server.json', '{');
  write(root, 'mcp/notype/server.json', JSON.stringify({ command: 'npx' }));
  write(root, 'mcp/context7.json', '{}');
  assert.deepEqual(mcpServers(root), []);
  assert.deepEqual(ignored(root), [
    { path: 'mcp/broken/', reason: 'server.json을 읽을 수 없습니다.' },
    { path: 'mcp/context7.json', reason: '디렉터리가 아닙니다.' },
    { path: 'mcp/jira/', reason: 'server.json이 없습니다.' },
    { path: 'mcp/notype/', reason: 'type이 stdio나 http가 아니거나 command, url이 없습니다.' },
  ]);
});

test('warnings 는 목록에 넣은 MCP 서버의 경고를 서버 이름순으로 모은다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'mcp/db/server.json', JSON.stringify({
    type: 'stdio', command: 'npx', env: { DB_PASSWORD: 'hunter2', LOG_LEVEL: 'info' },
  }));
  write(root, 'mcp/api/server.json', JSON.stringify({ type: 'http', url: 'https://x/mcp?key=${K}' }));
  write(root, 'mcp/broken/server.json', JSON.stringify({ env: { A: 'plain' } }));
  assert.deepEqual(warnings(root), [
    { path: 'mcp/api/server.json', message: 'url에는 변수 참조를 쓸 수 없습니다.' },
    { path: 'mcp/db/server.json', message: 'env.DB_PASSWORD 값이 변수 참조가 아닙니다.' },
    { path: 'mcp/db/server.json', message: 'env.LOG_LEVEL 값이 변수 참조가 아닙니다.' },
  ]);
});

test('agents·mcp 디렉터리가 없어도 빈 목록을 돌려준다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(subagents(root), []);
  assert.deepEqual(mcpServers(root), []);
  assert.deepEqual(warnings(root), []);
});

test('ignored 는 YAML 로 읽히지 않을 name·description 과 BOM 을 이유와 함께 모은다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'agents/colon.md', '---\nname: colon\ndescription: 검토: diff 를 본다\n---\n');
  write(root, 'agents/quoted.md', '---\nname: "quoted"\ndescription: "검토: diff 를 본다"\n---\n');
  write(root, 'agents/bom.md', `${String.fromCharCode(0xfeff)}---\nname: bom\ndescription: d\n---\n`);
  assert.deepEqual(subagents(root), ['quoted']);
  assert.deepEqual(ignored(root), [
    { path: 'agents/bom.md', reason: 'frontmatter가 없습니다.' },
    { path: 'agents/colon.md', reason: 'YAML로 읽을 수 없습니다. 값을 따옴표로 감싸세요.' },
  ]);
});

const BUILD_README = '# gitlab\n\n## 반영할 때 항목 만들기\n\n`git remote get-url origin` 에서 호스트를 뽑아 `{ "type": "http", "url": "https://<호스트>/api/v4/mcp" }` 를 만든다.\n';

test('mcpServers 는 README.md 로 만드는 서버를 build 로 함께 돌려준다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'mcp/gitlab/README.md', BUILD_README);
  write(root, 'mcp/context7/server.json', JSON.stringify({ type: 'stdio', command: 'npx', args: ['-y', 'c7'] }));
  assert.deepEqual(mcpServers(root), [
    { name: 'context7', envVars: [] },
    { name: 'gitlab', envVars: [], build: true },
  ]);
  assert.deepEqual(ignored(root), []);
  assert.deepEqual(warnings(root), []);
});

test('ignored 는 README.md 에 반영할 때 항목 만들기 절이 없거나 비면 무시한다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'mcp/jira/README.md', '# jira\n\n호스트는 프로젝트마다 다르다.\n');
  write(root, 'mcp/wiki/README.md', '# wiki\n\n## 반영할 때 항목 만들기\n\n## 환경 변수\n');
  assert.deepEqual(mcpServers(root), []);
  assert.deepEqual(ignored(root), [
    { path: 'mcp/jira/', reason: 'server.json이 없습니다.' },
    { path: 'mcp/wiki/', reason: 'README.md의 ‘반영할 때 항목 만들기’ 절이 비어 있습니다.' },
  ]);
});

test('warnings 는 server.json 과 반영할 때 항목 만들기 절이 함께 있으면 경고한다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'mcp/gitlab/server.json', JSON.stringify({ type: 'http', url: 'https://gitlab.example.com/api/v4/mcp' }));
  write(root, 'mcp/gitlab/README.md', BUILD_README);
  write(root, 'mcp/broken/server.json', '{');
  write(root, 'mcp/broken/README.md', BUILD_README);
  assert.deepEqual(mcpServers(root), [{ name: 'gitlab', envVars: [] }]);
  assert.deepEqual(ignored(root), [{ path: 'mcp/broken/', reason: 'server.json을 읽을 수 없습니다.' }]);
  const both = 'server.json과 README.md의 ‘반영할 때 항목 만들기’ 절이 함께 있습니다. 하나만 남기세요.';
  assert.deepEqual(warnings(root), [
    { path: 'mcp/broken/', message: both },
    { path: 'mcp/gitlab/', message: both },
  ]);
});

test('stackTiers 는 한 스택의 지침 파일마다 칸을 돌려주고 경고 대상은 load·when 을 null 로 둔다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/base/02-gamma.md', '# gamma\n');
  assert.deepEqual(stackTiers('base', root), [
    { path: 'rules/base/00-alpha.md', load: 'always', when: null },
    { path: 'rules/base/01-beta.md', load: 'reference', when: '베타 작업을 할 때' },
    { path: 'rules/base/02-gamma.md', load: null, when: null, warning: 'frontmatter에 load가 없습니다.' },
  ]);
});

test('warnings 는 칸 경고 다섯 종류를 지침 파일 경로로 모으고 MCP 경고와 경로순으로 섞는다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/web/00-none.md', '# 없음\n');
  write(root, 'rules/web/01-value.md', '---\nload: sometimes\n---\n');
  write(root, 'rules/web/02-no-when.md', '---\nload: reference\n---\n');
  write(root, 'rules/web/03-when.md', `${ALWAYS.replace('always', 'always\nwhen: 늘')}`);
  write(root, 'rules/web/04-yaml.md', '---\nload: reference\nwhen: 검토: diff 를 볼 때\n---\n');
  write(root, 'rules/web/05-ok.md', `${reference('검토: diff 를 볼 때')}# ok\n`);
  write(root, 'rules/web/06-ok.md', `${ALWAYS}# ok\n`);
  write(root, 'rules/skeleton/README.md', '뼈대\n');
  write(root, 'mcp/db/server.json', JSON.stringify({ type: 'stdio', command: 'npx', env: { PW: 'x' } }));
  assert.deepEqual(warnings(root), [
    { path: 'mcp/db/server.json', message: 'env.PW 값이 변수 참조가 아닙니다.' },
    { path: 'rules/web/00-none.md', message: 'frontmatter에 load가 없습니다.' },
    { path: 'rules/web/01-value.md', message: 'load 값이 always나 reference가 아닙니다.' },
    { path: 'rules/web/02-no-when.md', message: 'load가 reference이면 when이 필요합니다.' },
    { path: 'rules/web/03-when.md', message: 'load가 always이면 when을 쓸 수 없습니다.' },
    { path: 'rules/web/04-yaml.md', message: 'load나 when을 YAML 문자열로 읽을 수 없습니다. 값을 따옴표로 감싸세요.' },
  ]);
});

test('warnings 는 always 파일이 없는 스택에 경고하지 않는다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/ref-only/00-a.md', `${reference('A 할 때')}# a\n`);
  write(root, 'rules/ref-only/01-b.md', `${reference('B 할 때')}# b\n`);
  assert.deepEqual(warnings(root), []);
});

/** base/00-alpha.md 에 「기본 절」, orca 스택에 always 05-switch.md(「바꾸는 절」)와 reference 00-ref.md 를 둔다. */
function withOrca(root, rows) {
  write(root, 'rules/base/00-alpha.md', `${ALWAYS}# alpha\n\n## 기본 절\n\nA1\n`);
  write(root, 'rules/orca/00-ref.md', `${reference('orca 로 할 때')}# ref\n\n## 참조 절\n`);
  write(root, 'rules/orca/05-switch.md', `${ALWAYS}# switch\n\n## 바꾸는 절\n\n본문\n`);
  const table = rows.length ? `## 다른 스택을 바꾸는 것\n\n| 이 스택의 절 | 바꾸는 절 |\n| --- | --- |\n${rows.join('\n')}\n` : '';
  write(root, 'rules/orca/README.md', `# orca 스택\n\n${table}`);
}

test('stackOverrides 는 README 표의 행을 from·to 경로와 절 제목으로 돌려주고 경고가 없다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  withOrca(root, ['| `05-switch.md` 「바꾸는 절」 | `base/00-alpha.md` 「기본 절」 |']);
  assert.deepEqual(stackOverrides('orca', root), {
    overrides: [{ from: { path: 'rules/orca/05-switch.md', title: '바꾸는 절' }, to: { path: 'rules/base/00-alpha.md', title: '기본 절' } }],
    warnings: [],
  });
  assert.deepEqual(warnings(root), []);
});

test('stackOverrides 는 표나 README 가 없는 스택에 빈 배열을 돌려준다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  withOrca(root, []);
  assert.deepEqual(stackOverrides('orca', root), { overrides: [], warnings: [] });
  assert.deepEqual(stackOverrides('base', root), { overrides: [], warnings: [] });
});

test('warnings 는 바꿈 표의 틀린 행 다섯 종류를 README 경로로 내고 그 행은 overrides 에서 뺀다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  withOrca(root, [
    '| `09-none.md` 「바꾸는 절」 | `base/00-alpha.md` 「기본 절」 |',
    '| `05-switch.md` 「바꾸는 절」 | `base/09-none.md` 「기본 절」 |',
    '| `05-switch.md` 「없는 절」 | `base/00-alpha.md` 「기본 절」 |',
    '| `05-switch.md` 「바꾸는 절」 | `base/00-alpha.md` 「없는 절」 |',
    '| `00-ref.md` 「참조 절」 | `base/00-alpha.md` 「기본 절」 |',
    '| `05-switch.md` 「바꾸는 절」 | `orca/00-ref.md` 「참조 절」 |',
    '| 05-switch.md 「바꾸는 절」 | `base/00-alpha.md` 「기본 절」 |',
    '| `05-switch.md` 「바꾸는 절」 | `base/00-alpha.md` 「기본 절」 |',
  ]);
  const path = 'rules/orca/README.md';
  assert.deepEqual(warnings(root), [
    { path, message: '`09-none.md` 파일이 없습니다.' },
    { path, message: '`base/09-none.md` 파일이 없습니다.' },
    { path, message: '`05-switch.md` 파일에 ‘없는 절’ 절이 없습니다.' },
    { path, message: '`base/00-alpha.md` 파일에 ‘없는 절’ 절이 없습니다.' },
    { path, message: '`00-ref.md` 파일에 load: always가 필요합니다.' },
    { path, message: '`orca/00-ref.md` ‘참조 절’ 절은 같은 스택에 있어 바꿀 수 없습니다.' },
    { path, message: '| 05-switch.md 「바꾸는 절」 | `base/00-alpha.md` 「기본 절」 |: 형식이 올바르지 않습니다. `<파일>` 「<절 제목>」 형식으로 쓰세요.' },
  ]);
  assert.equal(stackOverrides('orca', root).overrides.length, 1);
});

test('stackOverrides 는 자손 스택을 가리키는 행을 경고로 빼고, 자기 스택·조상·형제 행은 그대로 둔다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/base/00-alpha.md', `${ALWAYS}# alpha\n\n## 기본 절\n\nA1\n`);
  write(root, 'rules/browser/00-tool.md', `${ALWAYS}# tool\n\n## 도구 절\n\n본문\n`);
  write(root, 'rules/browser/neo/00-neo.md', `${ALWAYS}# neo\n\n## 네오 절\n\n본문\n`);
  write(root, 'rules/browser/neo/deep/00-deep.md', `${ALWAYS}# deep\n\n## 깊은 절\n\n본문\n`);
  write(root, 'rules/browser/other/00-o.md', `${ALWAYS}# o\n\n## 다른 절\n\n본문\n`);
  const rows = [
    '| `00-tool.md` 「도구 절」 | `browser/neo/00-neo.md` 「네오 절」 |',
    '| `00-tool.md` 「도구 절」 | `browser/neo/deep/00-deep.md` 「깊은 절」 |',
    '| `00-tool.md` 「도구 절」 | `base/00-alpha.md` 「기본 절」 |',
  ];
  write(root, 'rules/browser/README.md', `## 다른 스택을 바꾸는 것\n\n| 이 스택의 절 | 바꾸는 절 |\n| --- | --- |\n${rows.join('\n')}\n`);
  const r = stackOverrides('browser', root);
  assert.deepEqual(r.overrides.map(o => o.to.path), ['rules/base/00-alpha.md']);
  assert.deepEqual(r.warnings, [
    { path: 'rules/browser/README.md', message: 'browser 스택은 하위 스택 browser/neo의 절을 바꿀 수 없습니다.' },
    { path: 'rules/browser/README.md', message: 'browser 스택은 하위 스택 browser/neo/deep의 절을 바꿀 수 없습니다.' },
  ]);
  // 하위 스택이 조상·형제 스택을 가리키는 것은 허용
  write(root, 'rules/browser/neo/README.md', `## 다른 스택을 바꾸는 것\n\n| 이 스택의 절 | 바꾸는 절 |\n| --- | --- |\n| \`00-neo.md\` 「네오 절」 | \`browser/00-tool.md\` 「도구 절」 |\n| \`00-neo.md\` 「네오 절」 | \`browser/other/00-o.md\` 「다른 절」 |\n`);
  const n = stackOverrides('browser/neo', root);
  assert.deepEqual(n.warnings, []);
  assert.deepEqual(n.overrides.map(o => [o.from.path, o.to.path]), [
    ['rules/browser/neo/00-neo.md', 'rules/browser/00-tool.md'],
    ['rules/browser/neo/00-neo.md', 'rules/browser/other/00-o.md'],
  ]);
});

test('stackSetup 은 rules/<스택>/SETUP.md 가 있는지 본다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/base/SETUP.md', '# base 세팅\n');
  assert.equal(stackSetup('base', root), true);
  assert.equal(stackSetup('demo', root), false);
});

test('elementCategories 는 요소마다 자기 분류를 모으고 형식이 틀리면 경고를 낸다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/base/README.md', '---\ncategories: [공통]\n---\n\n# base\n');
  write(root, 'rules/demo/00-rules.md', '---\nload: always\ncategories: 데모\n---\n\n# demo\n');
  write(root, 'agents/reviewer.md', '---\nname: reviewer\ndescription: 검토\ncategories: [리뷰]\n---\n');
  write(root, 'mcp/context7/server.json', JSON.stringify({ type: 'stdio', command: 'npx' }));
  const r = elementCategories(root);
  assert.deepEqual(r.categories, { 'rules/base': ['공통'], 'agents/reviewer.md': ['리뷰'] });
  assert.deepEqual(r.warnings, [{ path: 'rules/demo/00-rules.md', message: 'categories가 [a, b] 형식이 아닙니다.' }]);
  assert.ok(warnings(root).some(w => w.path === 'rules/demo/00-rules.md' && w.message === 'categories가 [a, b] 형식이 아닙니다.'));
});

test('fileCategories 는 스택 분류와 파일 분류를 합친다', () => {
  assert.deepEqual(fileCategories({ 'rules/base': ['a', 'b'], 'rules/base/00-x.md': ['b', 'c'] }, 'rules/base/00-x.md'), ['a', 'b', 'c']);
  assert.deepEqual(fileCategories({}, 'rules/base/00-x.md'), []);
});

test('warnings 는 도메인 모양이 아닌 __ 스택을 rules/<스택>/ 경로로 내고 스택은 그대로 둔다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/deploy__nodomain/00-a.md', `${ALWAYS}# a\n`);
  write(root, 'rules/deploy__gitlab.example.com/00-a.md', `${ALWAYS}# a\n`);
  assert.ok(stacks(root).includes('deploy__nodomain'));
  assert.deepEqual(warnings(root).map(w => w.path), ['rules/deploy__nodomain/']);
});

test('stacks 는 하위 스택과 묶음 스택을 경로로 돌려준다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/browser/browseros-neo/00-switch.md', `${ALWAYS}# a\n`);
  write(root, 'rules/group/child/00-a.md', `${ALWAYS}# a\n`);
  write(root, 'rules/group/README.md', '묶음\n');
  write(root, 'rules/skeleton/README.md', '뼈대\n');
  assert.deepEqual(stacks(root), ['base', 'browser', 'browser/browseros-neo', 'demo', 'group', 'group/child']);
  assert.deepEqual(stackFiles('browser', root), []);
  assert.deepEqual(stackFiles('browser/browseros-neo', root), ['rules/browser/browseros-neo/00-switch.md']);
  assert.deepEqual(stackTiers('browser/browseros-neo', root).map(f => f.load), ['always']);
});

test('stacks 는 부모 바로 뒤에 자손을 두고 이름이 비슷한 형제는 그 뒤로 보낸다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/web/00-a.md', `${ALWAYS}# a\n`);
  write(root, 'rules/web/neo/00-a.md', `${ALWAYS}# a\n`);
  write(root, 'rules/web-extra/00-a.md', `${ALWAYS}# a\n`);
  assert.deepEqual(stacks(root), ['base', 'demo', 'web', 'web/neo', 'web-extra']);
});

test('stackWhen 은 스택 README 의 when 을 읽는다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/browser/browseros-neo/00-a.md', `${ALWAYS}# a\n`);
  write(root, 'rules/browser/browseros-neo/README.md', '---\nwhen: "neo 를 쓰는 작업자"\n---\n\n설명\n');
  write(root, 'rules/browser/README.md', '---\nlabel: 브라우저\n---\n');
  assert.equal(stackWhen('browser/browseros-neo', root), 'neo 를 쓰는 작업자');
  assert.equal(stackWhen('browser', root), null);
  assert.equal(stackWhen('base', root), null);
});

test('catalogSummary 와 catalogView 의 스택에 parent·when 이 있다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/browser/browseros-neo/00-a.md', `${ALWAYS}# a\n`);
  write(root, 'rules/browser/browseros-neo/README.md', '---\nwhen: "neo 를 쓰는 작업자"\n---\n');
  for (const stack of [catalogSummary(root), catalogView(root)].map(c => Object.fromEntries(c.stacks.map(s => [s.name, s])))) {
    assert.equal(stack['browser/browseros-neo'].parent, 'browser');
    assert.equal(stack['browser/browseros-neo'].when, 'neo 를 쓰는 작업자');
    assert.equal(stack.browser.parent, null);
    assert.equal(stack.browser.when, null);
    assert.equal(stack.base.parent, null);
  }
});

test('ignored 는 하위 스택의 이름 규칙 위반 파일도 경로 그대로 보고한다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/browser/x/00-a.md', `${ALWAYS}# a\n`);
  write(root, 'rules/browser/x/bad.md', '규칙 아님\n');
  write(root, 'rules/browser/x/deeper/oops.md', '규칙 아님\n');
  assert.deepEqual(ignored(root).map(i => i.path), ['rules/browser/x/bad.md', 'rules/browser/x/deeper/oops.md']);
});

test('점이 든 하위 폴더는 블록 키가 파일로 읽으므로 스택으로 잡지 않고 이유와 함께 ignored 에 보고한다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/browser/v1.2/00-a.md', `${ALWAYS}# a\n`);
  write(root, 'rules/browser/v1.2/deep/00-a.md', `${ALWAYS}# a\n`);
  write(root, 'rules/browser/.cache/note.txt', 'x\n');
  write(root, 'rules/browser/00-a.md', `${ALWAYS}# a\n`);
  write(root, 'rules/browser/plain.d/README.md', '뼈대\n');
  write(root, 'rules/deploy__gitlab.example.com/00-a.md', `${ALWAYS}# a\n`);
  assert.deepEqual(stacks(root), ['base', 'browser', 'demo', 'deploy__gitlab.example.com']);
  assert.deepEqual(ignored(root), [{ path: 'rules/browser/v1.2/', reason: '이름에 .이 있으면 <도구>__<도메인> 형식이어야 합니다.' }]);
});

test('점 든 최상위 폴더(next.js)는 블록 키가 스택으로 읽으므로 스택으로 잡고 ignored 에 올리지 않는다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/next.js/00-a.md', `${ALWAYS}# a\n`);
  write(root, 'rules/next.js/v1.2/00-a.md', `${ALWAYS}# a\n`);
  assert.deepEqual(stacks(root), ['base', 'demo', 'next.js']);
  assert.deepEqual(stackFiles('next.js', root), ['rules/next.js/00-a.md']);
  assert.deepEqual(ignored(root), [{ path: 'rules/next.js/v1.2/', reason: '이름에 .이 있으면 <도구>__<도메인> 형식이어야 합니다.' }]);
});

test('도메인 스택이 부모여도 스택 이름 경고는 조각마다 검사한다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/deploy__gitlab.example.com/00-a.md', `${ALWAYS}# a\n`);
  write(root, 'rules/deploy__gitlab.example.com/child__bad/00-a.md', `${ALWAYS}# a\n`);
  assert.deepEqual(warnings(root).filter(w => w.path.endsWith('/')).map(w => w.path), ['rules/deploy__gitlab.example.com/child__bad/']);
});

test('하위 스택의 분류·표시 이름·블록 키는 스택 경로로 읽고 부모 분류를 물려받지 않는다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/browser/README.md', '---\ncategories: [웹]\nlabel: 브라우저\n---\n');
  write(root, 'rules/browser/00-a.md', `${ALWAYS}# a\n`);
  write(root, 'rules/browser/browseros-neo/README.md', '---\ncategories: [neo]\nlabel: Neo\n---\n');
  write(root, 'rules/browser/browseros-neo/00-b.md', `${ALWAYS}# b\n`);
  write(root, 'rules/browser/plain/00-c.md', `${ALWAYS}# c\n`);
  const { categories } = elementCategories(root);
  assert.deepEqual(categories['rules/browser'], ['웹']);
  assert.deepEqual(categories['rules/browser/browseros-neo'], ['neo']);
  assert.equal(elementLabels(root).labels['rules/browser/browseros-neo'], 'Neo');
  assert.ok(blockKeys(root).has('rules/browser/browseros-neo'));
  assert.deepEqual(fileCategories(categories, 'rules/browser/00-a.md'), ['웹']);
  assert.deepEqual(fileCategories(categories, 'rules/browser/browseros-neo/00-b.md'), ['neo']);
  assert.deepEqual(fileCategories(categories, 'rules/browser/plain/00-c.md'), []);
});

test('expandBlocks 는 스택을 지침 파일과 세팅 문서로 펼친다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'rules/base/SETUP.md', '# base 세팅\n');
  write(root, 'rules/base/web/00-w.md', `${ALWAYS}# w\n`);
  assert.deepEqual(expandBlocks(root, ['rules/base']), ['rules/base/00-alpha.md', 'rules/base/01-beta.md', 'rules/base/SETUP.md']);
  // 하위 스택 파일은 부모에 들어가지 않는다
  assert.deepEqual(expandBlocks(root, ['rules/base/web']), ['rules/base/web/00-w.md']);
  // SETUP.md 가 없으면 지침 파일만
  assert.deepEqual(expandBlocks(root, ['rules/demo']), ['rules/demo/00-rules.md']);
});

test('expandBlocks 는 스택이 아닌 키와 원본에 없는 스택 키를 그대로 두고 중복 없이 정렬한다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(
    expandBlocks(root, ['skills/demo-skill', 'rules/gone', 'rules/demo', 'rules/demo', 'agents/a.md', 'mcp/c7']),
    ['agents/a.md', 'mcp/c7', 'rules/demo/00-rules.md', 'rules/gone', 'skills/demo-skill'],
  );
  assert.deepEqual(expandBlocks(root, ['not-a-key']), ['not-a-key']);
  assert.deepEqual(expandBlocks(root, []), []);
});

test('expandBlocks 는 rules/ 로 시작하지 않는 키를 스택 이름으로 읽지 않는다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // 'mcp/base' 에서 앞 6글자를 떼면 'se' — 이런 이름의 스택이 있어도 mcp 키는 그대로여야 한다
  write(root, 'rules/se/00-x.md', `${ALWAYS}# x\n`);
  assert.deepEqual(expandBlocks(root, ['mcp/base']), ['mcp/base']);
});

test('expandBlocks 는 부모 폴더만 있는 스택을 아무 파일도 내지 않고 날 키도 남기지 않는다', t => {
  const root = makeDocsRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // rules/a 에는 자기 지침 파일이 없고 하위 스택 rules/a/b 만 있다 — stacks() 는 rules/a 를 스택으로 센다
  write(root, 'rules/a/b/00-x.md', `${ALWAYS}# x\n`);
  assert.ok(stacks(root).includes('a'));
  assert.deepEqual(expandBlocks(root, ['rules/a', 'rules/a/b']), ['rules/a/b/00-x.md']);
  assert.deepEqual(expandBlocks(root, ['rules/a']), []);
  // 부모에 SETUP.md 만 있어도 그 문서는 부모 키의 몫이다
  write(root, 'rules/a/SETUP.md', '# a 세팅\n');
  assert.deepEqual(expandBlocks(root, ['rules/a', 'rules/a/b']), ['rules/a/SETUP.md', 'rules/a/b/00-x.md']);
  // 스택이 아닌 폴더(뼈대: README 만 있음)와 아예 없는 키는 원본에 없는 것이라 그대로 둔다
  assert.deepEqual(expandBlocks(root, ['rules/empty', 'rules/gone']), ['rules/empty', 'rules/gone']);
});
