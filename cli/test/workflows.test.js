import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// 릴리스 워크플로는 태그를 밀어야 끝까지 돈다. 공개되면 되돌릴 수 없는 조건을 여기서 글자로 지킨다.

const read = p => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const release = read('.github/workflows/release.yml');
/** `jobs:` 아래 잡 이름 → 그 잡의 글(주석 뺌). */
const jobs = Object.fromEntries(
  release.slice(release.indexOf('\njobs:\n') + 7).replace(/^\s*#.*\n/gm, '').split(/^ {2}(?=[a-z-]+:\n)/m).filter(Boolean)
    .map(text => [text.slice(0, text.indexOf(':')), text]),
);

test('릴리스: 게시 신원은 태그 push 에서만 도는 publish 잡에만 있고, 그 잡은 checkout 하지 않는다', () => {
  assert.deepEqual(Object.keys(jobs), ['pack', 'dry-run', 'publish']);
  assert.deepEqual(Object.keys(jobs).filter(n => jobs[n].includes('id-token: write')), ['publish']);
  assert.match(jobs.publish, /^ {4}if: github\.event_name == 'push' && startsWith\(github\.ref, 'refs\/tags\/v'\)$/m);
  assert.doesNotMatch(jobs.publish, /actions\/checkout/);
});

test('릴리스: dry-run 잡은 태그가 아닐 때만 돌고, --dry-run 없이 게시하지 않는다', () => {
  assert.match(jobs['dry-run'], /^ {4}if: github\.event_name != 'push'$/m);
  assert.match(jobs['dry-run'], /^ {10}args=\(--dry-run\)$/m);
  assert.doesNotMatch(jobs['dry-run'].replace('args=(--dry-run)', ''), /\bargs=/);
  const publishLine = job => job.match(/^ *npm publish .*$/m)[0].trim();
  assert.equal(publishLine(jobs['dry-run']), publishLine(jobs.publish));
  assert.match(publishLine(jobs.publish), /"\$\{args\[@\]\}"$/);
});

test('CI 와 릴리스는 Node 버전을 mise.toml 에서 읽는다', () => {
  assert.match(read('mise.toml'), /^node = "\d+\.\d+\.\d+"$/m);
  for (const f of ['ci.yml', 'release.yml']) {
    const text = read(`.github/workflows/${f}`);
    assert.match(text, /node-version-file: mise\.toml/, f);
    assert.doesNotMatch(text, /node-version: ["']?\d/, f);
  }
});
