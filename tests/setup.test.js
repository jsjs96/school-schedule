// setup.html 시험: 진짜 브라우저로 초기 설정 화면을 열어 에뮬레이터에 넣어 봐요.
// - gstatic의 Firebase SDK는 npm의 같은 버전 파일로 바꿔서 줘요 (인터넷 없이 돌아가게)
// - firebase-config.js는 가짜 프로젝트 값으로 바꿔서 줘요
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startServer, newPage, clearEmulator, EMU } from './helpers.js';

let server, browser, base;
before(async () => {
  await clearEmulator();
  ({ server, base } = await startServer());
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

async function open() {
  const { page, errors } = await newPage(browser);
  await page.goto(`${base}/setup.html?emu=${EMU}`);
  return { page, errors };
}

test('처음 열면 입력 화면 → 넣기 → 이미 설정됨', async () => {
  const { page, errors } = await open();
  await page.locator('#formBox').waitFor({ state: 'visible' });
  assert.match(await page.locator('#preview').innerText(), /특별실 8곳/);
  await page.fill('#name', '김교무');
  await page.fill('#position', '교무부장');
  await page.click('#go');
  await page.locator('#result .ok').waitFor();
  await page.locator('#status.ok').waitFor();
  const status = await page.locator('#status').innerText();
  assert.match(status, /이미 초기 설정/);
  assert.match(status, /교직원\s*1명/);
  assert.match(status, /특별실\s*8곳/);
  assert.deepEqual(errors, []);
  await page.close();

  // 다시 열어도 입력 화면이 나오지 않아요
  const again = await open();
  await again.page.locator('#status.ok').waitFor();
  assert.equal(await again.page.locator('#formBox').isVisible(), false);
  await again.page.close();
});

test('에뮬레이터 안의 데이터 확인', async () => {
  const url = (p) => `http://${EMU}/v1/projects/demo-bonggang/databases/(default)/documents/${p}`;
  const app = await (await fetch(url('settings/app'))).json();
  assert.equal(app.fields.year.integerValue, '2027');
  assert.equal(app.fields.allDayPeriods.integerValue, '6');
  const staff = await (await fetch(url('staff'))).json();
  const admin = staff.documents[0].fields;
  assert.equal(admin.name.stringValue, '김교무');
  assert.equal(admin.role.stringValue, 'admin');
  assert.equal(admin.mustChangePw.booleanValue, true);
  const log = await (await fetch(url('auditLog'))).json();
  assert.equal(log.documents.length, 1);
  assert.match(log.documents[0].fields.summary.stringValue, /2027학년도 초기 설정 등록/);
});
