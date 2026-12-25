import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeDocsRepo, tmpDir } from './helpers.js';

// npm 에는 CLI 만 나간다. 서버의 의존성은 server/package.json 에 있고, 서버가 cli/src 를 읽는다. 반대 방향은 없다.
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pkg = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'));

test('npm 패키지에는 의존성이 없다', () => {
  for (const k of ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies']) assert.equal(pkg[k], undefined, k);
});

test('CLI 는 node 내장 모듈과 자기 파일만 불러온다', () => {
  let seen = 0;
  for (const dir of ['cli/bin', 'cli/src']) {
    for (const f of fs.readdirSync(path.join(repo, dir), { recursive: true })) {
      const file = path.join(repo, dir, f);
      if (!fs.statSync(file).isFile()) continue;
      assert.ok(file.endsWith('.js'), `${f}: Node 는 node_modules 안의 .ts 를 돌리지 않는다`);
      for (const [, name] of fs.readFileSync(file, 'utf8').matchAll(/(?:^|[\s;])(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/gm)) {
        if (name === undefined) continue;
        seen++;
        if (name.startsWith('node:')) continue;
        const target = path.resolve(path.dirname(file), name);
        assert.ok(name.startsWith('.') && target.startsWith(path.join(repo, 'cli') + path.sep), `${f}: ${name}`);
      }
    }
  }
  assert.ok(seen > 100, `불러오는 문장을 ${seen}개만 찾았다`);
});

test('묶음에는 CLI 와 언어팩만 있고, 의존성 없이 돈다', t => {
  const dir = tmpDir('guideline-pack-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // --ignore-scripts: prepack 은 이 시험을 다시 부른다.
  execFileSync('npm', ['pack', '--ignore-scripts', '--silent', '--pack-destination', dir], { cwd: repo, stdio: 'pipe', env: { ...process.env, npm_config_cache: path.join(dir, 'cache') } });
  const tgz = fs.readdirSync(dir).find(f => f.endsWith('.tgz'));
  execFileSync('tar', ['-xzf', path.join(dir, tgz), '-C', dir]);
  const files = fs.readdirSync(path.join(dir, 'package'), { recursive: true }).filter(f => fs.statSync(path.join(dir, 'package', f)).isFile());
  const extra = files.filter(f => !/^(cli\/(bin|src)\/.+\.js|locales\/.+|LICENSE|README(\.\w+)?\.md|package\.json)$/.test(f.split(path.sep).join('/')));
  assert.deepEqual(extra, []);
  const env = { PATH: process.env.PATH, HOME: dir, GUIDELINE_LANG: 'en' };
  const run = args => execFileSync(process.execPath, [path.join(dir, 'package/cli/bin/guideline.js'), ...args], { cwd: dir, env, stdio: 'pipe' }).toString();
  assert.match(run(['help']), /guideline <command>/i);
  const docs = makeDocsRepo();
  t.after(() => fs.rmSync(docs, { recursive: true, force: true }));
  assert.deepEqual(JSON.parse(run(['list', docs, '--json'])).stacks.map(s => s.name), ['base', 'demo']);
});
