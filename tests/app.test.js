// 2단계 시험: 로그인·비밀번호·권한·첫 화면 (Firestore 에뮬레이터 + 진짜 브라우저)
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { doc, setDoc, getDoc, updateDoc, getDocs, collection } from 'firebase/firestore';
import { startServer, newPage, clearEmulator, adminDb, closeAdmin, EMU } from './helpers.js';
import * as S from '../js/schema.js';

let server, browser, base, db;
const PC = { viewport: { width: 1280, height: 800 } };

before(async () => {
  ({ server, base } = await startServer());
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); await closeAdmin(); });

beforeEach(async () => {
  await clearEmulator();
  db = await adminDb();
  await setDoc(doc(db, 'settings/app'), S.defaultSettings(2027));
  await setDoc(doc(db, 'staff/admin1'), S.newStaff({ name: '김교무', position: '교무부장', role: 'admin', pw: '1111' }));
  await setDoc(doc(db, 'staff/u1'), S.newStaff({ name: '한결', position: '6학년 담임', grade: 6 }));   // 처음 비밀번호 0000
  await setDoc(doc(db, 'staff/u2'), { ...S.newStaff({ name: '이하나', position: '1학년 담임', grade: 1, pw: '2222' }), mustChangePw: false });
});

async function openApp(opts = PC, hash = '') {
  const ctx = await browser.newContext(opts);
  const { page, errors } = await newPage(ctx);
  await page.goto(`${base}/index.html?emu=${EMU}${hash}`);
  return { ctx, page, errors };
}
async function login(page, name, pw) {
  await page.fill('#loginName', name);
  await page.fill('#loginPw', pw);
  await page.click('#loginBtn');
}

test('없는 이름·틀린 비밀번호는 알려 주고 들어가지 않아요', async () => {
  const { ctx, page, errors } = await openApp();
  await login(page, '홍길동', '1234');
  await page.locator('#loginErr').filter({ hasText: '등록되지 않은 이름' }).waitFor();
  await login(page, '김교무', '9999');
  await page.locator('#loginErr').filter({ hasText: '비밀번호가 맞지 않아요' }).waitFor();
  await login(page, '김교무', '12');
  await page.locator('#loginErr').filter({ hasText: '숫자 4자리' }).waitFor();
  assert.equal(await page.locator('.app').count(), 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('처음 비밀번호(0000)면 바꾸기 창이 떠요 → 바꾸면 이력에 남아요', async () => {
  const { ctx, page, errors } = await openApp();
  await login(page, '한결', '0000');
  await page.locator('#pwModal').waitFor();
  assert.equal(await page.locator('#pwCancel').count(), 0);           // 닫을 수 없어요 (로그아웃만)
  await page.fill('#newPw', '0000'); await page.fill('#newPw2', '0000'); await page.click('#pwSave');
  await page.locator('#pwErr').filter({ hasText: '0000이 아닌' }).waitFor();
  await page.fill('#newPw', '1234'); await page.fill('#newPw2', '1235'); await page.click('#pwSave');
  await page.locator('#pwErr').filter({ hasText: '달라요' }).waitFor();
  await page.fill('#newPw2', '1234'); await page.click('#pwSave');
  await page.locator('#pwModal').waitFor({ state: 'detached' });
  await page.locator('#toast').filter({ hasText: '비밀번호를 바꿨어요' }).waitFor();

  const d = (await getDoc(doc(db, 'staff/u1'))).data();
  assert.equal(d.pw, '1234'); assert.equal(d.pwVer, 1); assert.equal(d.mustChangePw, false);
  const log = (await getDocs(collection(db, 'auditLog'))).docs.map(x => x.data());
  assert.equal(log.length, 1);
  assert.equal(log[0].summary, '한결 비밀번호 변경');
  assert.deepEqual(log[0].changes, { pw: { from: '****', to: '****' } });
  assert.ok(!JSON.stringify(log[0]).includes('1234'));

  // 기기에는 비밀번호를 저장하지 않아요
  const saved = await page.evaluate(() => localStorage.getItem('bg_user'));
  assert.ok(saved && !saved.includes('1234') && !saved.includes('"pw"'));
  // 최근 접속이 기록돼요
  assert.equal((await getDoc(doc(db, 'staff/u1'))).data().lastSeen.device, 'PC');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('PC 첫 화면은 달력, 일반 교사에게는 관리자 메뉴가 없어요', async () => {
  const { ctx, page, errors } = await openApp();
  await login(page, '이하나', '2222');
  await page.locator('.side').waitFor();
  await page.locator('#content .cal-title').waitFor();                 // 달력 화면 (제목은 "2027년 3월" 같은 달)
  assert.equal(await page.title(), '달력 · 봉강초 교무일정');
  assert.equal(await page.locator('.menu a[aria-current="page"]').innerText(), '달력');
  assert.equal(await page.locator('.menu a', { hasText: '관리자' }).count(), 0);
  assert.match(await page.locator('.me-name').innerText(), /이하나 선생님[\s\S]*1학년 · 일반/);
  assert.equal(await page.locator('.tabs').isVisible(), false);
  // 주소로 들어가도 막혀요
  await page.evaluate(() => { location.hash = 'admin'; });
  await page.locator('#content').filter({ hasText: '관리자만 볼 수 있어요' }).waitFor();
  // 새로고침해도 로그인이 유지돼요
  await page.reload();
  await page.locator('.side').waitFor();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('관리자는 관리자 메뉴가 보여요', async () => {
  const { ctx, page } = await openApp(PC, '#admin');
  await login(page, '김교무', '1111');
  await page.locator('.menu a', { hasText: '관리자' }).waitFor();
  assert.equal(await page.locator('#content .page-title').innerText(), '관리자');
  await page.locator('[data-tab="staff"][aria-selected="true"]').waitFor();
  await page.locator('[data-rows] tr', { hasText: '한결' }).waitFor();
  await ctx.close();
});

test('휴대폰 첫 화면은 이번 주 일정, 아래 탭과 더보기', async () => {
  const { ctx, page, errors } = await openApp({ ...devices['iPhone 13'] });
  await login(page, '이하나', '2222');
  await page.locator('.tabs').waitFor();
  assert.equal(await page.locator('.side').isVisible(), false);
  assert.equal(await page.locator('#topTitle').innerText(), '이번 주 일정');
  assert.equal(await page.locator('.tabs a[aria-current="page"]').innerText(), '일정');
  await page.locator('.tabs a', { hasText: '더보기' }).click();
  await page.locator('#content .more-list').first().waitFor();
  assert.ok(await page.locator('#content a', { hasText: '달력' }).isVisible());
  assert.equal(await page.locator('#content a', { hasText: '관리자' }).count(), 0);
  // 로그아웃
  await page.locator('#content button', { hasText: '로그아웃' }).click();
  await page.locator('#loginForm').waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('bg_user')), null);
  assert.equal((await getDoc(doc(db, 'staff/u2'))).data().lastSeen.device, '휴대폰');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('관리자가 권한을 바꾸면 열려 있는 화면에 바로 반영돼요', async () => {
  const { ctx, page } = await openApp();
  await login(page, '이하나', '2222');
  await page.locator('.side').waitFor();
  await updateDoc(doc(db, 'staff/u2'), { role: 'admin' });
  await page.locator('.menu a', { hasText: '관리자' }).waitFor();
  await page.locator('#toast').filter({ hasText: "'관리자'" }).waitFor();
  await updateDoc(doc(db, 'staff/u2'), { role: 'editor' });
  await page.locator('.menu a', { hasText: '관리자' }).waitFor({ state: 'detached' });
  assert.match(await page.locator('.me-name').innerText(), /편집 권한자/);
  await ctx.close();
});

test('다른 기기에서 비밀번호를 바꾸면 이 기기는 로그아웃돼요', async () => {
  const a = await openApp(), b = await openApp();
  await login(a.page, '이하나', '2222');
  await login(b.page, '이하나', '2222');
  await a.page.locator('.side').waitFor(); await b.page.locator('.side').waitFor();
  await a.page.locator('.me-actions button', { hasText: '비밀번호' }).click();
  await a.page.fill('#newPw', '5678'); await a.page.fill('#newPw2', '5678'); await a.page.click('#pwSave');
  await a.page.locator('#pwModal').waitFor({ state: 'detached' });
  await b.page.locator('#loginForm .msg-notice').filter({ hasText: '비밀번호가 바뀌어서' }).waitFor();
  assert.ok(await a.page.locator('.side').isVisible());              // 바꾼 기기는 그대로
  await login(b.page, '이하나', '5678');
  await b.page.locator('.side').waitFor();
  await a.ctx.close(); await b.ctx.close();
});

test('명단에서 빠지면(active=false) 로그아웃되고 다시 들어올 수 없어요', async () => {
  const { ctx, page } = await openApp();
  await login(page, '이하나', '2222');
  await page.locator('.side').waitFor();
  await updateDoc(doc(db, 'staff/u2'), { active: false });
  await page.locator('#loginForm .msg-notice').filter({ hasText: '명단에서 빠져서' }).waitFor();
  await login(page, '이하나', '2222');
  await page.locator('#loginErr').filter({ hasText: '등록되지 않은 이름' }).waitFor();
  await ctx.close();
});

test('관리자가 비밀번호를 초기화(0000, 번호 올림)하면 로그아웃되고, 다시 들어오면 바꾸기 창', async () => {
  const { ctx, page } = await openApp();
  await login(page, '이하나', '2222');
  await page.locator('.side').waitFor();
  await updateDoc(doc(db, 'staff/u2'), { pw: '0000', pwVer: 1, mustChangePw: true });
  await page.locator('#loginForm').waitFor();
  await login(page, '이하나', '0000');
  await page.locator('#pwModal').waitFor();
  await ctx.close();
});
