import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpDir } from '../../cli/test/helpers.js';
import { stamp, backupNow, pruneBackups, scheduleBackups } from '../src/backup.js';

/** 내용이 'x' 인 파일을 쓰는 백업. 실제로 내는 것은 sqlite-file.test.js 가 본다. */
function setup(t) {
  const dir = tmpDir('guideline-backup-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const written = [];
  const write = async file => {
    written.push(file);
    fs.writeFileSync(file, 'x');
  };
  return { dir, write, written, backups: path.join(dir, 'backups') };
}

test('stamp 는 UTC 의 YYYYMMDD-HHmmss', () => {
  assert.equal(stamp(new Date('2026-10-07T03:04:05.678Z')), '20261007-030405');
});

test('backupNow 는 시각을 이름으로 하고, 같은 이름이면 다시 만들지 않고, 쓰다 만 파일을 치운다', async t => {
  const { write, written, backups } = setup(t);
  const now = new Date('2026-10-07T03:04:05Z');
  fs.mkdirSync(backups);
  fs.writeFileSync(path.join(backups, 'guideline-20261001-000000.db.part'), '');
  const file = await backupNow(write, backups, now);
  assert.equal(path.basename(file), 'guideline-20261007-030405.db');
  assert.equal(await backupNow(write, backups, now), file);
  assert.equal(written.length, 1);
  assert.deepEqual(fs.readdirSync(backups), ['guideline-20261007-030405.db']);
});

test('pruneBackups 는 자동 백업만 오래된 것부터 지우고 옮기기 전과 복원 전의 백업은 남긴다', async t => {
  const { write, backups } = setup(t);
  for (let d = 1; d <= 4; d++) await backupNow(write, backups, new Date(`2026-10-0${d}T00:00:00Z`));
  const kept = ['guideline-before-postgres-0123456789ab.db', 'guideline-before-restore-20260901-000000.db', 'guideline-pre-v2-20260901-000000.db'];
  for (const n of kept) fs.writeFileSync(path.join(backups, n), '');
  assert.deepEqual(pruneBackups(backups, 2), ['guideline-20261001-000000.db', 'guideline-20261002-000000.db']);
  assert.deepEqual(fs.readdirSync(backups).sort(), [
    'guideline-20261003-000000.db', 'guideline-20261004-000000.db', ...kept,
  ]);
});

test('scheduleBackups 는 바로 한 번 백업하고, 실패는 로그로만 남긴다', async t => {
  const { dir, write, backups } = setup(t);
  const stop = await scheduleBackups(write, backups, 3, { now: () => new Date('2026-10-07T00:00:00Z') });
  await stop();
  assert.deepEqual(fs.readdirSync(backups), ['guideline-20261007-000000.db']);
  const blocked = path.join(dir, 'not-a-dir');
  fs.writeFileSync(blocked, '');
  const logs = [];
  await (await scheduleBackups(write, blocked, 3, { log: m => logs.push(m) }))();
  assert.equal(logs.length, 1);
  assert.match(logs[0], /^backup failed: /);
});
