// 떠 있는 서버에 CLI 를 붙여 끝까지 돌린다: 로그인, 폼을 제출하는 pick, update, status, propose, proposals.
//   ADMIN=<관리자 토큰> node scripts/core-loop.js <서버 주소> [guideline.js 의 경로]
// 빈 서버나 시험용 서버에만 쓴다. 원본에 rules/loop-* 스택을 더한다. 0 이 아니면 어느 단계에서 멈췄는지 낸다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [base, cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../cli/bin/guideline.js')] = process.argv.slice(2);
const admin = process.env.ADMIN;
if (!base || !admin) {
  console.error('사용법: ADMIN=<관리자 토큰> node scripts/core-loop.js <서버 주소> [guideline.js 의 경로]');
  process.exit(2);
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guideline-loop-'));
const project = path.join(dir, 'demo');
const stack = `loop-${Date.now().toString(36)}-${process.pid}`;
const env = { PATH: process.env.PATH, HOME: path.join(dir, 'home'), XDG_CONFIG_HOME: path.join(dir, 'config'), GUIDELINE_LANG: 'en', GIT_CONFIG_GLOBAL: '/dev/null' };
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
const rule = title => `---\nload: always\n---\n\n# ${title}\n\ntext\n`;
const fill = async changes => {
  const r = await send('/api/v1/proposals', { title: 'fill', apply: true, changes }, { Authorization: `Bearer ${admin}` });
  must(r.status === 201, '원본 저장', await r.text());
};

/** 브라우저 대신 폼을 열어 모두 고르고 제출한다. */
async function submitForm(url) {
  const opened = await fetch(url, { redirect: 'manual' });
  const page = new URL(opened.headers.get('location'), url);
  const headers = { Cookie: opened.headers.get('set-cookie').split(';')[0], Origin: new URL(base).origin };
  const html = await (await fetch(page, { headers })).text();
  const { data } = JSON.parse(/id="ui-data">([\s\S]*?)<\/script>/.exec(html)[1]).props;
  must((await send(`${page.pathname}/ping`, {}, headers)).status === 200, '폼 ping');
  const choices = Object.fromEntries(data.items.map(i => [`${i.kind}:${i.id}`, { checked: true }]));
  const r = await send(`${page.pathname}/submit`, { choices, chosen: { agents: ['claude'] }, required: [], force: true }, headers);
  must(r.status === 200, '폼 제출', await r.text());
}

try {
  fs.mkdirSync(path.join(project, '.ruler'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ruler/ruler.toml'), 'default_agents = ["claude"]\n');
  git('init', '-q');
  commit();
  await fill([{ path: `rules/${stack}/00-a.md`, text: rule('A'), base: null }]);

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

  await fill([{ path: `rules/${stack}/01-b.md`, text: rule('B'), base: null }]);
  const updated = await run(['update']);
  must(updated.code === 0 && fs.existsSync(path.join(path.dirname(copy), '01-b.md')), 'update', updated.err);
  commit();

  // 원본을 바로 바꾸는 범위의 토큰으로 로그인한다.
  const login = await send('/login', `token=${encodeURIComponent(admin)}&next=/`, { 'Content-Type': 'application/x-www-form-urlencoded', Origin: new URL(base).origin });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const issued = await send('/tokens', `name=${stack}&scope=propose`, { 'Content-Type': 'application/x-www-form-urlencoded', Origin: new URL(base).origin, Cookie: cookie });
  const token = /glt_[A-Za-z0-9_-]+/.exec(await issued.text())[0];
  const logged = await run(['login', '--server', base, '--token-stdin'], { input: token });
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
