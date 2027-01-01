// 갓 띄운 서버에 첫 계정을 만들고 CLI 를 붙여 끝까지 돌린다: 브라우저 승인 로그인, 폼을 제출하는 pick, update, status, propose, proposals.
//   SETUP="$(docker compose exec -T server guideline-server setup key)" node scripts/core-loop.js <서버 주소> [guideline.js 의 경로]
// 시험용 빈 서버에만 쓴다. 첫 설정을 써 버리고 원본에 rules/loop-* 스택을 더한다. 0 이 아니면 어느 단계에서 멈췄는지 낸다.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [base, cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../cli/bin/guideline.js')] = process.argv.slice(2);
const key = /#([0-9A-Z-]{20,})/.exec(process.env.SETUP ?? '')?.[1];
if (!base || !key) {
  console.error('사용법: SETUP=<guideline-server setup key 의 출력> node scripts/core-loop.js <서버 주소> [guideline.js 의 경로]');
  process.exit(2);
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guideline-loop-'));
const project = path.join(dir, 'demo');
const stack = `loop-${Date.now().toString(36)}-${process.pid}`;
// 브라우저를 여는 명령의 자리에 아무것도 하지 않는 것을 둔다. 승인은 이 파일이 대신한다.
const bin = path.join(dir, 'bin');
fs.mkdirSync(bin);
for (const name of ['open', 'xdg-open']) fs.writeFileSync(path.join(bin, name), '#!/bin/sh\n', { mode: 0o755 });
const env = { PATH: `${bin}${path.delimiter}${process.env.PATH}`, HOME: path.join(dir, 'home'), XDG_CONFIG_HOME: path.join(dir, 'config'), GUIDELINE_LANG: 'en', GIT_CONFIG_GLOBAL: '/dev/null' };
const must = (ok, what, detail = '') => {
  if (!ok) throw new Error(`${what}: ${detail}`);
  console.log(`ok  ${what}`);
};

function run(args, { input = '', onErr } = {}) {
  return new Promise(resolve => {
    const c = spawn(process.execPath, [cli, ...args], { cwd: project, env });
    let out = '';
    let err = '';
    c.stdout.on('data', d => { out += d; });
    c.stderr.on('data', d => {
      err += d;
      onErr?.(err);
    });
    c.on('exit', code => resolve({ code, out, err }));
    c.stdin.end(input);
  });
}
const git = (...args) => execFileSync('git', args, { cwd: project, env, stdio: 'pipe' }).toString();
const commit = () => {
  git('add', '-A');
  git('-c', 'user.name=loop', '-c', 'user.email=loop@example.com', 'commit', '-qm', 'loop', '--allow-empty');
};
const send = (address, body, headers = {}) => fetch(new URL(address, base), {
  method: 'POST', redirect: 'manual', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers },
});
const sendForm = (address, values, cookie) => send(address, new URLSearchParams(values).toString(), { 'Content-Type': 'application/x-www-form-urlencoded', Origin: new URL(base).origin, Cookie: cookie });
const cookiesOf = r => r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
const propsOf = html => JSON.parse(/id="ui-data">([\s\S]*?)<\/script>/.exec(html)[1]).props;
const rule = title => `---\nload: always\n---\n\n# ${title}\n\ntext\n`;
const fill = async (changes, token) => {
  const r = await send('/api/v1/proposals', { title: 'fill', apply: true, changes }, { Authorization: `Bearer ${token}` });
  must(r.status === 201, '원본 저장', await r.text());
};

/** 브라우저 대신 폼을 열어 모두 고르고 제출한다. */
async function submitForm(url) {
  const opened = await fetch(url, { redirect: 'manual' });
  const page = new URL(opened.headers.get('location'), url);
  const headers = { Cookie: opened.headers.get('set-cookie').split(';')[0], Origin: new URL(base).origin };
  const html = await (await fetch(page, { headers })).text();
  const { data } = propsOf(html);
  must((await send(`${page.pathname}/ping`, {}, headers)).status === 200, '폼 ping');
  const choices = Object.fromEntries(data.items.map(i => [`${i.kind}:${i.id}`, { checked: true }]));
  const r = await send(`${page.pathname}/submit`, { choices, chosen: { agents: ['claude'] }, required: [], force: true }, headers);
  must(r.status === 200, '폼 제출', await r.text());
}

/** 첫 계정을 만들고 그 쿠키를 준다. 공개로 답해, 로그인하지 않은 CLI 의 pick 과 update 도 본다. */
async function firstAccount() {
  const closed = await fetch(new URL('/api/v1/tree', base));
  must(closed.status === 401, '첫 설정 전에는 지침을 읽지 못한다', String(closed.status));
  const r = await send('/api/auth/setup', {
    key, username: 'loop', password: crypto.randomBytes(18).toString('base64url'), organizationName: 'loop', signInPolicy: 'password', options: { publicRead: true },
  }, { Origin: new URL(base).origin });
  must(r.status === 200, '첫 계정', await r.text());
  return cookiesOf(r);
}

const issue = async (scope, cookie) => /glt_[A-Za-z0-9_-]+/.exec(await (await sendForm('/tokens', { name: `${stack}-${scope}`, scope }, cookie)).text())[0];

/** 브라우저 대신 승인한다. 터미널과 화면의 코드가 같아야 한다. */
async function approve(err, cookie) {
  const url = /https?:\S+\/cli\/login\?request=\S+/.exec(err)[0];
  const { code, hidden } = propsOf(await (await fetch(url, { headers: { Cookie: cookie } })).text());
  must(err.includes(code), '터미널과 승인 화면의 코드가 같다', code);
  const done = await sendForm('/cli/login', { ...hidden, decision: 'approve' }, cookie);
  await fetch(done.headers.get('location'));
}

try {
  const cookie = await firstAccount();
  const admin = await issue('admin', cookie);
  fs.mkdirSync(path.join(project, '.ruler'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ruler/ruler.toml'), 'default_agents = ["claude"]\n');
  git('init', '-q');
  commit();
  await fill([{ path: `rules/${stack}/00-a.md`, text: rule('A'), base: null }], admin);

  let submitted = null;
  const picked = await run(['pick', '--server', base, '--no-browser'], { onErr: err => {
    const m = /https?:\S+\/forms\/\S+\?k=\S+/.exec(err);
    if (m && !submitted) submitted = submitForm(m[0]).catch(e => e);
  } });
  const problem = await submitted;
  must(picked.code === 0 && !problem, 'pick', `${picked.code} ${picked.err} ${problem ?? ''}`);
  const copy = path.join(project, `.guideline/rules/${stack}/00-a.md`);
  must(fs.readFileSync(copy, 'utf8') === rule('A'), '받은 사본이 원본과 같다');
  commit();

  await fill([{ path: `rules/${stack}/01-b.md`, text: rule('B'), base: null }], admin);
  const updated = await run(['update']);
  must(updated.code === 0 && fs.existsSync(path.join(path.dirname(copy), '01-b.md')), 'update', updated.err);
  commit();

  let approved = null;
  const browser = await run(['login', '--server', base], { onErr: err => {
    if (/\/cli\/login\?request=\S+\n[\s\S]*\n/.test(err)) approved ??= approve(err, cookie).catch(e => e);
  } });
  const refused = await approved;
  must(browser.code === 0 && !refused, '브라우저 승인 로그인', `${browser.err} ${refused ?? ''}`);

  // 제안까지 하는 범위의 토큰으로 바꿔 로그인한다.
  const logged = await run(['login', '--server', base, '--token-stdin'], { input: await issue('propose', cookie) });
  must(logged.code === 0, 'login', logged.err);
  const status = await run(['status']);
  must(status.code === 0, 'status', status.out + status.err);
  fs.appendFileSync(copy, '\nmore\n');
  const proposed = await run(['propose', '--title', stack]);
  must(proposed.code === 0, 'propose', proposed.err);
  const listed = await run(['proposals', '--status', 'pending']);
  must(listed.code === 0 && listed.out.includes(stack), 'proposals', listed.out + listed.err);
  const out = await run(['logout', '--server', base]);
  must(out.code === 0, 'logout', out.err);
} catch (e) {
  console.error(`실패  ${e.message}`);
  process.exitCode = 1;
} finally {
  // mkdtemp 로 만든 폴더만 지운다.
  if (path.basename(dir).startsWith('guideline-loop-')) fs.rmSync(dir, { recursive: true, force: true });
}
