import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_ORG_ID } from '@sillplate/config';
import { safeError } from '@sillplate/telemetry/error';
import { readInstance } from './accounts/instance.ts';
import { createLogin } from './accounts/login.ts';
import { carryOver } from './accounts/previous-admin-token.ts';
import { settlePublicRead } from './accounts/public-read.ts';
import { check } from './config.ts';
import { scheduleBackups } from './backup.js';
import { openDatabase } from './pg/database.ts';
import { scheduleSweep } from './sweep.js';
import { exportFile } from './sqlite-file/export.ts';
import { hasOrgData } from './sqlite-file/transfer.ts';
import { createApp } from './app.js';
import { errorLine } from './error-line.ts';
import { createI18n, setLocale } from '../../cli/src/i18n.js';
import { seedIfEmpty } from './seed.js';
import { loadUi } from './web/ui.js';

/** 0.35 까지의 관리자 토큰을 어떻게 했는지 알린다. 조용히 지나가면 그 토큰을 쓰던 것이 왜 끊겼는지, 언제 끊길지 알 수 없다. */
function tellAboutAdminToken(result, { previousAdminToken, publicUrl }, { log, error }) {
  if (result.kind === 'carried') {
    log(`the admin token in GUIDELINE_ADMIN_TOKEN keeps working until ${result.expiresAt.slice(0, 10)}. Before then, create new tokens at ${new URL('/tokens', publicUrl).href}. The variable is not read again`);
  } else if (result.kind === 'missing') {
    error('GUIDELINE_ADMIN_TOKEN is empty, so CLIs and agents that use the admin token are refused. To keep it working for 90 days, put its old value back and start again before you create an account');
  } else if (previousAdminToken) {
    error('GUIDELINE_ADMIN_TOKEN is no longer used. Delete it when you are sure you will not go back to 0.35');
  }
}

/** Docker 는 종료 신호를 보내고 10초 뒤에 죽인다. */
const CLOSE_MS = 8000;

/**
 * 설정을 읽고 DB·백업·HTTP 를 띄운다. 띄우지 못하면 이유를 error 로 내고 code 1.
 * @param {{ env: Record<string, string | undefined>, port?: number, log?: (m: string) => void, error?: (m: string) => void, print?: (m: string) => void, onError?: (e: unknown) => void }} opts
 *   port 는 시험이 빈 포트(0)를 줄 때 쓴다. 운영은 설정의 PORT 다. print 는 첫 설정의 키를 내는 곳이다. 로거를 주면 키가 로그를 모으는 곳과 트레이스로 나간다
 * @returns {Promise<{ code: number, port?: number, close?: () => Promise<void> }>}
 */
export async function start({ env, port: listenOn, log = console.log, error = console.error, print = line => process.stdout.write(`${line}\n`), onError = e => console.error(safeError(e)) }) {
  const { config, problems, warnings } = check(env);
  for (const line of [...warnings, ...problems]) error(line);
  if (!config) return { code: 1 };

  // 언어는 프로세스 하나에 하나다. 사용자 언어팩은 GUIDELINE_LOCALES_DIR 이나 GUIDELINE_DATA_DIR/locales.
  const i18n = createI18n({ env, dataDir: config.dataDir });
  setLocale(i18n);
  for (const w of i18n.warnings) error(w);

  // 0.32 의 WEB_UI=classic 은 없어졌다. 설정에 남아 있어도 띄운다.
  if (env.WEB_UI) error('WEB_UI is no longer used. The previous web pages were removed, so you can delete the setting');

  let ui;
  try {
    ui = await loadUi();
  } catch (e) {
    error(e.message);
    return { code: 1 };
  }

  const backups = path.join(config.dataDir, 'backups');
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.accessSync(config.dataDir, fs.constants.W_OK);
  } catch {
    error(`cannot write to ${config.dataDir}. Make DATA_HOST_DIR writable by uid 1000 (chown 1000:1000)`);
    return { code: 1 };
  }

  let database;
  try {
    database = await openDatabase(config.database, e => error(`lost a database connection: ${e.message}`));
  } catch (e) {
    error(`could not open the DB: ${errorLine(e)}`);
    return { code: 1 };
  }

  const instance = await readInstance(database.pg.pool);
  const auth = createLogin({ config, pg: database.pg, adopted: instance.adopted, lang: i18n.lang, log: line => log(`[auth] ${line}`), onWarning: error });
  // 둘 다 듣기 전에 정한다. 닫아 둔 서버가 잠깐이라도 열리거나, 쓰던 토큰이 잠깐이라도 막히면 안 된다.
  const tenant = database.tenant(DEFAULT_ORG_ID);
  await settlePublicRead(tenant, config.publicRead, instance);
  tellAboutAdminToken(await carryOver(database.pg.db, config.previousAdminToken, instance), config, { log, error });

  const app = createApp({ config, database, auth, log, onError, ui });
  const stopSweep = await scheduleSweep(app.org.forms, { log: error });
  if (env.GUIDELINE_SEED !== 'off') {
    const rev = await seedIfEmpty({ org: app.org, lang: i18n.lang });
    if (rev !== null) log(`seeded the empty server with ${i18n.lang} guidelines (r${rev})`);
  }
  // 빈 서버는 백업하지 않는다. 백업이 있는 폴더에 빈 DB 가 붙으면 DB 를 잃은 것으로 보기 때문이다.
  const write = file => tenant.run(async tx => {
    if (await hasOrgData(tx.trx, tx.orgId)) await exportFile(tx, file);
  });
  const stopBackups = await scheduleBackups(write, backups, config.backupKeep, { log: error });
  const { server } = app;
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(listenOn ?? config.port, config.host, resolve);
    });
  } catch (e) {
    stopSweep();
    await stopBackups();
    await database.close();
    error(`could not listen on port ${config.port}: ${e.message}`);
    return { code: 1 };
  }

  const { port } = server.address();
  log(`guideline-server listening on port ${port} (revision r${(await app.org.head()).rev}, ${config.publicUrl.origin})`);
  await auth.announceSetup(print);
  /** @type {Promise<void> | null} */
  let closed = null;
  /** 도는 요청에 답하고 닫는다. CLOSE_MS 안에 끝나지 않은 연결은 끊는다. 거듭 불러도 한 번만 닫는다. */
  const close = () => closed ??= new Promise(resolve => {
    stopSweep();
    app.stopping.now = true;
    // close() 는 부르는 순간의 쉬는 연결만 끊는다. 답한 뒤 쉬게 된 연결도 거듭 끊는다.
    const idle = setInterval(() => server.closeIdleConnections(), 50);
    const force = setTimeout(() => server.closeAllConnections(), CLOSE_MS);
    server.close(async () => {
      clearInterval(idle);
      clearTimeout(force);
      await stopBackups();
      await database.close();
      resolve();
    });
  });
  return { code: 0, port, close };
}
