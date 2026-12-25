import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// 화면의 색(server/ui/src/brand.css). 앱의 강조색과 바탕으로 만든 파일이라 다시 만들면 대비를 여기서 본다.
const css = fs.readFileSync(new URL('../ui/src/brand.css', import.meta.url), 'utf8');
const tokensAt = selector => {
  const from = css.indexOf('{', css.indexOf(selector));
  return Object.fromEntries([...css.slice(from, css.indexOf('}', from)).matchAll(/--ui-([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(m => [m[1], m[2].toLowerCase()]));
};
const THEMES = { light: tokensAt('[data-ui-theme="light"]'), dark: tokensAt(':root:not([data-ui-theme])') };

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
  ['fg', ['bg', 'card', 'sunken']],
  ['muted', ['bg', 'card', 'sunken']],
  ['accent-text', ['bg', 'card', 'accent-soft']],
  ['on-accent', ['accent', 'accent-hover', 'accent-press']],
  ['on-danger', ['danger-fill', 'danger-fill-hover', 'danger-fill-press']],
  ['danger-text', ['bg', 'card', 'danger-soft']],
  ['warn-text', ['bg', 'card', 'warn-soft']],
  ['success-text', ['bg', 'card', 'success-soft']],
];
const SHAPES = [
  ['control', ['bg', 'card']],
  ['focus', ['bg', 'card', 'sunken']],
];

test('색 토큰: 글자는 바탕과 4.5:1, 입력칸의 테두리와 초점은 3:1 이상이다(두 테마)', () => {
  for (const [theme, tokens] of Object.entries(THEMES)) {
    for (const [pairs, min] of [[TEXT, 4.5], [SHAPES, 3]]) {
      for (const [front, backs] of pairs) {
        for (const back of backs) {
          assert.ok(tokens[front] && tokens[back], `${theme}: --ui-${front} 나 --ui-${back} 가 없다`);
          const got = contrast(tokens[front], tokens[back]);
          assert.ok(got >= min, `${theme}: --ui-${front} / --ui-${back} = ${got.toFixed(2)} (${min} 이상이어야 한다)`);
        }
      }
    }
  }
});

test('색 토큰: 앱의 스타일은 색을 직접 적지 않고, 쓰는 토큰은 두 테마에 모두 있다', () => {
  const style = fs.readFileSync(new URL('../ui/src/style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(style, /#[0-9a-f]{3,8}\b(?=[^{}]*\})|rgba?\(|hsla?\(/i);
  assert.deepEqual(Object.keys(THEMES.dark).sort(), Object.keys(THEMES.light).sort());
});
