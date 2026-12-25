import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathProblem, contentProblem, writeProblems, isTextPath, inStoreRoots, DOC_PATH, MAX_FILE_BYTES } from '../src/store-paths.js';

test('pathProblem 은 허용하는 경로에 null 을 낸다', () => {
  for (const p of ['rules/base/00-a.md', 'skills/s/assets/logo.png', 'agents/x.md', 'mcp/gitlab/server.json', 'docs/authoring.md', 'docs/deploy-notes.md', 'docs/배포.md', 'rules/한글/00-a.md']) {
    assert.equal(pathProblem(p), null, p);
  }
});

test('pathProblem 은 규칙을 어긴 경로마다 이유를 낸다', () => {
  const cases = {
    '': '경로를 입력하세요.',
    '/rules/a.md': '절대 경로는 쓸 수 없습니다.',
    'rules/a\tb.md': '제어 문자나 \\는 쓸 수 없습니다\.',
    'rules\\a.md': '제어 문자나 \\는 쓸 수 없습니다\.',
    'rules//a.md': '경로에 빈 이름이 있습니다.',
    'rules/a/': '경로에 빈 이름이 있습니다.',
    'rules/../x.md': '.이나 ..은 쓸 수 없습니다.',
    'rules/./x.md': '.이나 ..은 쓸 수 없습니다.',
    'agents/.gitkeep': '.으로 시작하는 이름은 쓸 수 없습니다.',
    'rules/.hidden/a.md': '.으로 시작하는 이름은 쓸 수 없습니다.',
    'docs/a/b.md': '경로는 rules/, skills/, agents/, mcp/ 또는 docs/<이름>.md로 시작해야 합니다.',
    'docs/x.txt': '경로는 rules/, skills/, agents/, mcp/ 또는 docs/<이름>.md로 시작해야 합니다.',
    'docs': '경로는 rules/, skills/, agents/, mcp/ 또는 docs/<이름>.md로 시작해야 합니다.',
    'package.json': '경로는 rules/, skills/, agents/, mcp/ 또는 docs/<이름>.md로 시작해야 합니다.',
    'rules': '경로는 rules/, skills/, agents/, mcp/ 또는 docs/<이름>.md로 시작해야 합니다.',
  };
  for (const [p, message] of Object.entries(cases)) assert.equal(pathProblem(p), message, JSON.stringify(p));
});

test('contentProblem 은 크기와 텍스트 파일의 UTF-8 을 본다', () => {
  assert.equal(contentProblem('rules/a/00-x.md', Buffer.from('한글')), null);
  assert.equal(contentProblem('rules/a/00-x.md', Buffer.alloc(MAX_FILE_BYTES)), null);
  assert.equal(contentProblem('rules/a/00-x.md', Buffer.alloc(MAX_FILE_BYTES + 1)), '파일이 1MB를 넘습니다.');
  assert.equal(contentProblem('rules/a/00-x.md', Buffer.from([0xff, 0xfe])), 'UTF-8 형식이 아닙니다.');
  assert.equal(contentProblem('skills/s/logo.png', Buffer.from([0xff, 0xfe])), null);
});

test('isTextPath 와 inStoreRoots', () => {
  assert.equal(isTextPath('a/B.MD'), true);
  assert.equal(isTextPath('a/x.png'), false);
  assert.equal(inStoreRoots('agents/.gitkeep'), true);
  assert.equal(inStoreRoots('docs/superpowers/x.md'), false);
});

test('writeProblems 는 경로·내용 문제와 파일·디렉터리 충돌을 모은다', () => {
  const existing = ['skills/a/SKILL.md', 'rules/x/00-a.md'];
  assert.deepEqual(writeProblems({ 'rules/x/01-b.md': Buffer.from('b') }, existing), []);
  assert.deepEqual(writeProblems({ 'skills/a': Buffer.from('x') }, existing), [
    { path: 'skills/a', message: 'skills/a 경로는 디렉터리라 파일로 저장할 수 없습니다.' },
  ]);
  assert.deepEqual(writeProblems({ 'rules/x/00-a.md/y.md': Buffer.from('y') }, existing), [
    { path: 'rules/x/00-a.md/y.md', message: 'rules/x/00-a.md 경로는 파일이라 그 아래에 저장할 수 없습니다.' },
  ]);
  // 같은 쓰기에서 파일을 지우고 그 자리를 디렉터리로 쓰면 충돌이 아니다(이름 바꾸기)
  assert.deepEqual(writeProblems({ 'rules/x/00-a.md': null, 'rules/x/00-a.md/y.md': Buffer.from('y') }, existing), []);
  assert.deepEqual(writeProblems({ 'docs/x.txt': Buffer.from('x'), 'rules/x/02.md': Buffer.from([0xff]) }, existing), [
    { path: 'docs/x.txt', message: '경로는 rules/, skills/, agents/, mcp/ 또는 docs/<이름>.md로 시작해야 합니다.' },
    { path: 'rules/x/02.md', message: 'UTF-8 형식이 아닙니다.' },
  ]);
});

test('docs/ 에는 한 단계 마크다운 문서를 둘 수 있다', () => {
  assert.equal(pathProblem('docs/management.md'), null);
  assert.equal(pathProblem('docs/other.md'), null);
  assert.ok(DOC_PATH.test('docs/other.md') && !DOC_PATH.test('docs/a/b.md') && !DOC_PATH.test('docs/x.txt'));
});
