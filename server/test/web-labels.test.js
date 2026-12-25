import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, META } from './helpers.js';
import { read, blockPanel } from './page.js';

const DEPLOY = 'deploy-agent__deploy.kbrainc.dev';
const FILES = {
  [`rules/${DEPLOY}/README.md`]: '---\nlabel: 사내 개발서버 배포\n---\n# 배포\n',
  [`rules/${DEPLOY}/00-a.md`]: '---\nload: always\n---\n# a\n',
  'rules/base/00-a.md': '---\nload: always\n---\n# a\n',
  'rules/xss/README.md': '---\nlabel: <b>x</b>\n---\n# x\n',
  'rules/xss/00-a.md': '---\nload: always\n---\n# a\n',
  'skills/s/SKILL.md': '---\nname: s\ndescription: 스킬\nlabel: 배포 스킬\n---\n',
};

async function setup(t) {
  const s = await startApp(t);
  await s.store.commit({ ...META, changes: FILES });
  return s;
}

const SHOWN = '사내 개발서버 배포 deploy-agent deploy.kbrainc.dev';

test('표시 이름이 있으면 카드·상세 제목·왼쪽 목록에 표시 이름과 작은 실제 이름이 함께 보인다', async t => {
  const s = await setup(t);
  const card = read((await s.req('/')).text).link(`/s/${DEPLOY}`);
  assert.ok(card.text.startsWith(SHOWN), '카드');
  assert.ok(card.find(n => n.attrs.title === DEPLOY), '전체 이름은 title 로');
  const detail = read((await s.req(`/s/${DEPLOY}`)).text);
  assert.equal(detail.get('main').all('heading')[0].name, SHOWN, '상세 제목');
  assert.ok(blockPanel(detail).link(`/s/${DEPLOY}`).text.startsWith(SHOWN), '왼쪽 목록');
});

test('표시 이름이 없으면 이름만 한 번 보이고, HTML 은 이스케이프된다', async t => {
  const s = await setup(t);
  const { text } = await s.req('/');
  assert.ok(!text.includes('<b>x</b>'));
  const home = read(text);
  assert.match(home.link('/s/base').text, /^base 지침 1개/);
  assert.match(home.link('/s/xss').text, /^<b>x<\/b> xss/);
});

test('스킬도 표시 이름을 쓴다', async t => {
  const s = await setup(t);
  assert.match(read((await s.req('/skills')).text).link('/skills/s').text, /^배포 스킬 s /);
  assert.equal(read((await s.req('/skills/s')).text).get('main').all('heading')[0].name, '배포 스킬 s');
});
