// 시험마다 쓰고 버리는 DB. scripts/test.js 가 준비한 본을 복제한다.
import crypto from 'node:crypto';
import pg from 'pg';

const names = () => {
  if (!process.env.GUIDELINE_TEST_PG) throw new Error('시험용 PostgreSQL 이 없다. node scripts/test.js [시험 파일…] 로 돌린다');
  return JSON.parse(process.env.GUIDELINE_TEST_PG);
};
const at = (url, database, login) => {
  const next = new URL(url);
  next.pathname = `/${database}`;
  if (login) next.username = next.password = login;
  return next.toString();
};

export const MODES = ['roles', 'single'];

async function admin(work) {
  const client = new pg.Client({ connectionString: names().adminUrl });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/** 시험마다의 정리: DB 를 모두 치운 다음에 검사를 돌린다. 훅이 던지면 뒤의 훅이 돌지 않아, 던질 수 있는 검사는 맨 뒤여야 한다. */
const endings = new WeakMap();
function endingOf(t) {
  let ending = endings.get(t);
  if (!ending) {
    ending = { drops: [], checks: [] };
    endings.set(t, ending);
    t.after(async () => {
      for (const f of [...ending.drops, ...ending.checks]) await f();
    });
  }
  return ending;
}
/** 시험이 쓴 서버와 DB 를 모두 닫은 뒤에 돌릴 검사. 던지면 시험이 떨어진다. */
export const checkAtEnd = (t, check) => endingOf(t).checks.push(check);

/**
 * 시험이 끝나면 지워지는 DB. 이것을 부른 뒤에 연 연결은 먼저 닫힌다(t.after 는 늦게 단 것부터 돌지 않으므로, 여는 쪽이 이 함수의 `onClose` 에 단다).
 * @param {import('node:test').TestContext} t
 * @param {{ mode?: 'roles' | 'single', migrated?: boolean, account?: boolean }} [opts] migrated 가 false 면 아무것도 올리지 않은 빈 DB, account 가 false 면 새로 설치해 계정이 없는 서버
 */
export async function testDb(t, { mode = 'roles', migrated = true, account = true } = {}) {
  const { id, adminUrl, app, single, templates, cookies } = names();
  const name = `${id}_t${crypto.randomBytes(6).toString('hex')}`;
  await admin(c => c.query(`CREATE DATABASE ${name} TEMPLATE ${migrated ? templates[account ? mode : 'fresh'] : 'template0'}${mode === 'single' ? ` OWNER ${single}` : ''}`));
  const closers = [];
  endingOf(t).drops.push(async () => {
    for (const close of closers.reverse()) await close();
    await admin(c => c.query(`DROP DATABASE ${name} WITH (FORCE)`));
  });
  return {
    mode, name, app,
    /** 계정 `admin` 으로 로그인한 세션. 계정이 없는 DB 면 통하지 않는다. */
    cookie: cookies[mode],
    /** 슈퍼유저. RLS 와 권한을 모두 무시하므로 준비와 확인에만 쓴다. */
    adminUrl: at(adminUrl, name),
    /** migrate 가 쓰는 로그인. */
    ownerUrl: mode === 'single' ? at(adminUrl, name, single) : at(adminUrl, name),
    /** 서버가 쓰는 로그인. */
    appUrl: mode === 'single' ? at(adminUrl, name, single) : at(adminUrl, name, app),
    onClose: fn => closers.push(fn),
    /** 슈퍼유저로 SQL 하나를 돌린다. */
    async sql(text, params) {
      const client = new pg.Client({ connectionString: at(adminUrl, name) });
      await client.connect();
      try {
        return (await client.query(text, params)).rows;
      } finally {
        await client.end();
      }
    },
  };
}
