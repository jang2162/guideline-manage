// 화면을 묶는다. dist/server.js 는 서버가 HTML 을 그릴 때 부르고, dist/static/ 은 브라우저가 받는다.
// React 와 @develma/ui 까지 묶으므로 서버를 돌릴 때는 node_modules 가 필요 없다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, 'dist');
fs.rmSync(dist, { recursive: true, force: true });

const common = {
  absWorkingDir: root, bundle: true, format: 'esm', jsx: 'automatic', minify: true, legalComments: 'none', metafile: true, logLevel: 'warning',
  define: { 'process.env.NODE_ENV': '"production"' },
};
// 이름에 내용의 해시가 들어 있어 브라우저가 오래 저장해도 된다. 화면을 나눠 묶지 않는다. 대부분이 React 라 나눠도 거의 줄지 않는다.
const client = await build({
  ...common, entryPoints: { client: 'src/client.tsx', style: 'src/style.css' }, outdir: 'dist/static', entryNames: '[name]-[hash]',
  platform: 'browser', target: ['chrome111', 'firefox128', 'safari16.4'], banner: { js: '/*! licenses: /static/ui/NOTICE.txt */' },
});
await build({
  ...common, entryPoints: ['src/server.tsx'], outfile: 'dist/server.js', platform: 'node', target: 'node24',
  // react-dom/server 는 CommonJS 라 node 내장 모듈을 require 로 부른다.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});

/** 묶음에 든 패키지마다 라이선스와 고지 파일을 모은다. 파일이 없는 패키지는 package.json 의 license 를 적는다. */
function notices(inputs) {
  const dirs = new Set(Object.keys(inputs).map(f => /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(f)?.[1]).filter(Boolean).map(d => fs.realpathSync(path.join(root, d))));
  return [...dirs].map(dir => {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const files = fs.readdirSync(dir).filter(f => /^(licen[cs]e|notice)/i.test(f)).sort();
    const texts = files.map(f => fs.readFileSync(path.join(dir, f), 'utf8').trim());
    return { id: `${pkg.name}@${pkg.version}`, text: texts.length ? texts.join('\n\n') : `License: ${pkg.license}` };
  }).sort((a, b) => a.id.localeCompare(b.id)).map(n => `${n.id}\n${'='.repeat(n.id.length)}\n\n${n.text}\n`).join('\n\n');
}
fs.writeFileSync(path.join(dist, 'static/NOTICE.txt'), notices(client.metafile.inputs));

const outputs = Object.entries(client.metafile.outputs);
const named = entry => path.basename(outputs.find(([, info]) => info.entryPoint === entry)[0]);
fs.writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify({ js: named('src/client.tsx'), css: named('src/style.css') }));
