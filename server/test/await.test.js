import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Promise 는 언제나 참이라, await 를 빠뜨린 `if (!found)` 는 오류 없이 지나간다. 저장 계층과 비동기 함수를 부르는 자리를 글자로 본다.
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const files = fs.readdirSync(SRC, { recursive: true }).filter(f => /\.(js|ts)$/.test(f)).map(f => [f, fs.readFileSync(path.join(SRC, f), 'utf8')]);
/** 앞에 await 나 return 이 있거나, 콜백이 그대로 돌려주면 된다. */
const WAITED = /(?:\bawait |\breturn |=> |^export (?:default )?|\bfunction )$/;

/** 기다리지 않고 부른 자리. */
function missed(text, call) {
  const out = [];
  for (const m of text.matchAll(call)) {
    const line = text.slice(text.lastIndexOf('\n', m.index) + 1, text.indexOf('\n', m.index));
    if (/^\s*(\/\/|\*|\/\*\*)/.test(line)) continue;
    if (!WAITED.test(text.slice(Math.max(0, m.index - 30), m.index))) out.push(line.trim());
  }
  return out;
}
const ORG = /(?:\w+\.)?\borg\.(?:(?:store|tokens|proposals|forms)\.\w+|head|snapshot)\(/g;

test('조직의 데이터를 읽고 쓰는 자리마다 await 가 있다', () => {
  let calls = 0;
  for (const [f, text] of files) {
    calls += [...text.matchAll(ORG)].length;
    assert.deepEqual(missed(text, ORG), [], f);
  }
  assert.ok(calls > 50, `부르는 자리를 ${calls}곳만 찾았다`);
});

test('서버의 비동기 함수를 부르는 자리마다 await 가 있다', () => {
  let names = 0;
  for (const [f, text] of files) {
    for (const [, exported, name] of text.matchAll(/(\bexport )?\basync function (\w+)\(/g)) {
      names++;
      // 같은 이름의 다른 함수가 있을 수 있어, 자기 파일과 그것을 불러온 파일만 본다.
      const from = new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from '[^']*/${path.basename(f).replace('.', '\\.')}'`);
      for (const [g, other] of files) {
        if (g === f || (exported && from.test(other))) assert.deepEqual(missed(other, new RegExp(`(?<![\\w.])${name}\\(`, 'g')), [], `${g}: ${name}`);
      }
    }
  }
  assert.ok(names > 20, `비동기 함수를 ${names}개만 찾았다`);
});

test('이 시험은 빠뜨린 자리를 잡아낸다', () => {
  assert.equal(missed('  const f = ctx.org.forms.load(id);\n', ORG).length, 1);
  assert.equal(missed('  if (!ctx.org.store.revision(rev)) x();\n', ORG).length, 1);
  assert.equal(missed('  const f = await ctx.org.forms.load(id);\n', ORG).length, 0);
});
