import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../static/app.css', import.meta.url), 'utf8');
const ROOT = /:root \{([^}]*)\}/g;
const tokensOf = block => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(m => [m[1], m[2].toLowerCase()]));
const [light, dark] = [...css.matchAll(ROOT)].map(m => tokensOf(m[1]));
const THEMES = { light, dark };

const luminance = hex => [1, 3, 5]
  .map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** [앞 토큰, 바탕 토큰들]. 화면에서 실제로 겹치는 짝만 둔다. */
const TEXT = [
  ['fg', ['bg', 'side-bg', 'pre-bg', 'code-bg', 'add-bg', 'del-bg', 'line-soft']],
  ['muted', ['bg', 'side-bg', 'pill-bg', 'pre-bg']],
  ['faint', ['bg', 'side-bg']],
  ['pill-fg', ['pill-bg']],
  ['link', ['bg', 'side-bg']],
  ['accent-fg', ['accent', 'accent-hover', 'accent-press']],
  ['accent-text', ['accent-soft', 'bg']],
  ['add-fg', ['add-bg', 'accent-soft', 'bg', 'side-bg']],
  ['error-fg', ['error-bg', 'accent-soft', 'bg', 'side-bg']],
  ['warn-fg', ['warn-bg', 'bg', 'side-bg']],
];
const SHAPES = [
  ['accent', ['bg', 'side-bg']],
  ['accent-line', ['bg', 'side-bg', 'accent-soft']],
  ['control-line', ['bg', 'side-bg']],
];

test('색 토큰: 글자는 바탕과 4.5:1, 테두리·초점·켜짐 표시는 3:1 이상이다(두 테마)', () => {
  for (const [theme, tokens] of Object.entries(THEMES)) {
    for (const [pairs, min] of [[TEXT, 4.5], [SHAPES, 3]]) {
      for (const [front, backs] of pairs) {
        for (const back of backs) {
          assert.ok(tokens[front] && tokens[back], `${theme}: --${front} 나 --${back} 가 없다`);
          const got = contrast(tokens[front], tokens[back]);
          assert.ok(got >= min, `${theme}: --${front} / --${back} = ${got.toFixed(2)} (${min} 이상이어야 한다)`);
        }
      }
    }
  }
});

test('색 토큰: 색은 :root 에서만 정하고, 쓰는 토큰은 두 테마에 모두 있다', () => {
  assert.doesNotMatch(css.replace(ROOT, ''), /#[0-9a-f]{3,8}\b(?=[^{}]*\})|rgba?\(|hsla?\(/i);
  assert.deepEqual(Object.keys(dark).sort(), Object.keys(light).sort());
  const defined = new Set([...css.matchAll(/--([\w-]+):/g)].map(m => m[1]));
  for (const [, name] of css.matchAll(/var\(--([\w-]+)\)/g)) assert.ok(defined.has(name), `--${name} 를 정한 곳이 없다`);
});
