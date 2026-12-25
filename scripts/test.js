// 시험을 돌린다: node scripts/test.js [node --test 의 옵션과 시험 파일…]. 파일이 없으면 모두 돌린다.
// 서버의 시험은 PostgreSQL 이 있어야 한다. TEST_DATABASE_URL(슈퍼유저의 주소)이 있으면 그 서버를 쓰고, 없으면 Docker 로 컨테이너를 하나 띄웠다가 지운다.
import crypto from 'node:crypto';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { cleanup, prepare } from '../server/test/pg-setup.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const files = args.some(a => !a.startsWith('--')) ? args : [...args, 'cli/test/*.test.js', 'server/test/*.test.js', 'server/ui/test/*.test.js'];
const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();

/** compose.yaml 과 같은 버전이다. 버릴 DB 라 메모리에 두고 디스크에 내려쓰기를 기다리지 않는다. */
function startPostgres() {
  const name = `guideline-test-${crypto.randomBytes(4).toString('hex')}`;
  const password = crypto.randomBytes(12).toString('hex');
  try {
    docker('run', '-d', '--rm', '--name', name, '-p', '127.0.0.1::5432', '-e', `POSTGRES_PASSWORD=${password}`, '--tmpfs', '/var/lib/postgresql/data', 'postgres:17',
      '-c', 'fsync=off', '-c', 'full_page_writes=off', '-c', 'synchronous_commit=off', '-c', 'max_connections=400');
  } catch {
    console.error('시험용 PostgreSQL 을 띄우지 못했다. Docker 를 켜거나 TEST_DATABASE_URL 에 슈퍼유저의 주소를 적는다');
    process.exit(1);
  }
  const port = docker('port', name, '5432/tcp').split('\n')[0].split(':').at(-1);
  return { url: `postgres://postgres:${password}@127.0.0.1:${port}/postgres`, stop: () => docker('rm', '-f', '-v', name) };
}

/** 빈 DB 를 만드는 동안 서버가 한 번 꺼졌다 켜진다. */
async function prepareWhenReady(url) {
  for (let i = 0; ; i++) {
    try {
      return await prepare(url);
    } catch (e) {
      if (i >= 100 || !['ECONNREFUSED', 'ECONNRESET', '57P03', undefined].includes(e.code)) throw e;
      await sleep(200);
    }
  }
}

const server = process.env.TEST_DATABASE_URL ? { url: process.env.TEST_DATABASE_URL, stop: () => {} } : startPostgres();
let code = 1;
let names;
try {
  names = await prepareWhenReady(server.url);
  const child = spawn(process.execPath, ['--import', './scripts/test-env.js', '--test', ...files], {
    cwd: repo, stdio: 'inherit', env: { ...process.env, GUIDELINE_TEST_PG: JSON.stringify(names) },
  });
  // 끊어도 컨테이너를 치우고 끝난다. 자식은 같은 신호를 터미널에서 받는다.
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
  code = await new Promise(resolve => child.on('exit', c => resolve(c ?? 1)));
} finally {
  if (names && process.env.TEST_DATABASE_URL) await cleanup(names);
  server.stop();
}
process.exit(code);
