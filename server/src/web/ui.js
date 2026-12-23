// React 화면(server/ui). WEB_UI=react 일 때만 쓰고, 아직 옮기지 않은 화면은 layout.js 로 나간다.
// 서버가 HTML 을 다 그려 보내고 브라우저가 이어받는다. 폼과 링크는 스크립트가 없어도 된다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { HttpError, sendBody } from '../http.js';
import { currentLocale, messageKeys, t } from '../../../cli/src/i18n.js';
import { packageVersion } from '../../../cli/src/paths.js';
import { html, raw } from './layout.js';
import { frameFor } from './frame.js';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../ui/dist');
const TYPES = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };

/**
 * 스타일은 묶은 파일에서만 받는다. 해시 하나는 iPhone 에서 창을 열 때 react-aria 가 넣는 <style> 이다(@develma/ui README 「엄격한 CSP」).
 * react-aria 를 올리면 바뀔 수 있다. 그때는 브라우저 콘솔이 새 값을 알려 준다.
 */
export const UI_CSP = "default-src 'self'; style-src 'self' 'sha256-gYiS/BvZvRcK27JIXTuwhZ3hs2+VJ1X+2gUlE+farlg='; frame-ancestors 'none'";

/**
 * 빌드한 화면을 읽는다. 빌드하지 않았으면 이유를 던진다.
 * @returns {Promise<{ render: Function, js: string, css: string, files: Map<string, { body: Buffer, gzip: Buffer, type: string }> }>}
 */
export async function loadUi() {
  if (!fs.existsSync(path.join(DIST, 'manifest.json'))) throw new Error('WEB_UI is react but server/ui is not built. Run: pnpm --filter guideline-server-ui build');
  const { render } = await import(path.join(DIST, 'server.js'));
  const files = new Map(fs.readdirSync(path.join(DIST, 'static')).map(name => {
    const body = fs.readFileSync(path.join(DIST, 'static', name));
    return [name, { body, gzip: zlib.gzipSync(body), type: TYPES[path.extname(name)] }];
  }));
  return { render, files, ...JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf8')) };
}

// script 블록 안의 JSON. < 를 바꿔 블록을 닫지 못하게 한다.
const json = v => raw(JSON.stringify(v).replace(/</g, '\\u003c'));

/**
 * 화면을 그려 보낸다. props 는 브라우저로도 가므로 화면에 보이는 값만 필드를 골라 넣는다.
 * 문구는 그리면서 쓴 것과 prefix 로 시작하는 것만 싣는다. 눌러야 나오는 문구가 있는 화면은 prefix 를 준다.
 * @param {{ screen: string, title: string, props: object, slots?: Record<string, string>, prefix?: string[], headers?: Record<string, string> }} opts
 *   slots 는 이스케이프를 끝낸 HTML 이다(server/ui/src/slots.tsx)
 */
export function sendUi(ctx, status, { screen, title, props, slots = {}, prefix = [], headers = {} }) {
  const used = new Set(prefix.flatMap(p => messageKeys(p)));
  const body = ctx.ui.render(screen, props, (key, params) => {
    used.add(key);
    return t(key, params);
  }, slots);
  const page = html`<!doctype html>
<html lang="${currentLocale().lang}" data-ui-density="regular" data-ui-theme="system">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta id="react-aria-pressable-style">
<title>${title}</title>
<link rel="icon" type="image/png" sizes="32x32" href="/static/favicon-32.png">
<link rel="icon" type="image/svg+xml" sizes="any" href="/static/favicon.svg">
<link rel="apple-touch-icon" href="/static/apple-touch-icon.png">
<link rel="alternate" type="text/markdown" href="/llms.txt" title="llms.txt">
<link rel="stylesheet" href="/static/ui/${ctx.ui.css}">
<script type="module" src="/static/ui/${ctx.ui.js}"></script>
</head>
<body class="ui-root">
<div id="app">${raw(body)}</div>
<script type="application/json" id="ui-data">${json({ screen, props, messages: Object.fromEntries([...used].map(k => [k, t(k)])) })}</script>
</body>
</html>
`.toString();
  sendBody(ctx.res, status, page, 'text/html; charset=utf-8', { 'Cache-Control': 'no-store', 'Content-Security-Policy': UI_CSP, ...headers });
}

/**
 * 상단 틀의 데이터. 인자는 frame.js 의 frameFor 와 같다.
 * @param {string | null} tab 켜진 탭
 * @param {string | null} [on] 탭 대신 켤 상단 링크
 */
export const frameProps = (ctx, tab, on = null) => ({ ...frameFor(ctx, tab, on), version: packageVersion() });

/** 묶은 파일. 해시가 든 이름은 오래 저장하게 하고, 미리 압축한 것을 낸다. */
export function registerUi(router, ui) {
  router.add('GET', '/static/ui/:name', ctx => {
    const f = ui.files.get(ctx.params.name);
    if (!f) throw new HttpError(404, t('api.noFile'));
    const gz = /\bgzip\b/.test(String(ctx.req.headers['accept-encoding'] ?? ''));
    sendBody(ctx.res, 200, gz ? f.gzip : f.body, f.type, {
      'Cache-Control': /-[A-Z0-9]{8}\./.test(ctx.params.name) ? 'public, max-age=31536000, immutable' : 'no-cache',
      Vary: 'Accept-Encoding', ...(gz ? { 'Content-Encoding': 'gzip' } : {}),
    });
  });
}
