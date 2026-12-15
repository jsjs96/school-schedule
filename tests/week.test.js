// 4단계 시험: 휴대폰 이번 주 일정(날짜 띠, 날짜별 일정, 펼치기, 변경 알림 띠, + 버튼), PWA(manifest·아이콘·서비스 워커)
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { doc, setDoc, addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { startServer, newPage, clearEmulator, adminDb, closeAdmin, EMU } from './helpers.js';
import * as S from '../js/schema.js';

let server, browser, base, db;
const PHONE = devices['iPhone 13'];
const TODAY = new Date('2027-03-09T09:00:00+09:00');      // 화요일

before(async () => { ({ server, base } = await startServer()); browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); await closeAdmin(); });

beforeEach(async () => {
  await clearEmulator();
  db = await adminDb();
  await setDoc(doc(db, 'settings/app'), S.defaultSettings(2027));
  const rooms = S.defaultRooms();
  await setDoc(doc(db, 'rooms/hall'), rooms[0]);
  await setDoc(doc(db, 'staff/u1'), { ...S.newStaff({ name: '한결', position: '6학년 담임', grade: 6, pw: '1111', dept: '교무부' }), mustChangePw: false });
  await setDoc(doc(db, 'staff/u2'), { ...S.newStaff({ name: '이하나', position: '1학년 담임', grade: 1, pw: '2222' }), mustChangePw: false });
});

async function openAs(name, pw, { opts = PHONE, realClock = false, hash = '' } = {}) {
  const ctx = await browser.newContext({ ...opts, timezoneId: 'Asia/Seoul' });
  const { page, errors } = await newPage(ctx);
  if (!realClock) await page.clock.setFixedTime(TODAY);
  await page.goto(`${base}/index.html?emu=${EMU}${hash}`);
  await page.fill('#loginName', name); await page.fill('#loginPw', pw); await page.click('#loginBtn');
  await page.locator('.app').waitFor();
  return { ctx, page, errors };
}
async function seedEvent(id, o) {
  const ev = S.normalizeEvent({ title: '협의회', date: '2027-03-09', time: { type: 'period', p1: 7, p2: 7 }, ...o });
  await setDoc(doc(db, 'events', id), { ...ev, createdBy: o.createdBy || 'u2', createdByName: o.createdByName || '이하나' });
}
const sec = (page, d) => page.locator(`.wk-sec[data-date="${d}"]`);

test('휴대폰 첫 화면: 주 머리, 날짜 띠, 날짜별 일정, 펼치기, 수정 권한', async () => {
  await seedEvent('a', { title: '학부모 총회', time: { type: 'period', p1: 6, p2: 7 }, place: { type: 'room', roomId: 'hall' } });
  await seedEvent('b', { title: '6학년 진단평가', time: { type: 'period', p1: 1, p2: 3 }, scope: 'grade', grades: [6], createdBy: 'u1', createdByName: '한결' });
  await seedEvent('c', { kind: 'duty', dutyStaffId: 'u2', dutyStaffName: '박서윤', dutyType: '출장', time: { type: 'period', p1: 5, p2: 8 } });
  await seedEvent('d', { title: '3학년 생존수영', date: '2027-03-10', time: { type: 'period', p1: 1, p2: 4 }, scope: 'grade', grades: [3], place: { type: 'text', text: '순천 실내수영장' } });
  await seedEvent('e', { title: '교육과정 협의회', date: '2027-03-12', scope: 'dept', dept: '교무부' });
  await seedEvent('x', { title: '다음 주 일정', date: '2027-03-15' });

  const { ctx, page, errors } = await openAs('한결', '1111');
  await page.locator('.wk-title', { hasText: '3월 8일 – 12일' }).waitFor();
  assert.equal(await page.locator('.wk-sub').innerText(), '3월 2주 · 1학기 2주');
  assert.equal(await page.locator('.topbar').isVisible(), false);            // 휴대폰은 주 머리가 위 막대 대신
  assert.equal(await page.locator('.tabs a[aria-current="page"]').innerText(), '일정');
  assert.equal(await page.locator('[data-today]').isVisible(), false);       // 이번 주면 "이번 주" 버튼 없음

  // 날짜 띠: 월~금, 오늘(화) 선택, 일정 있는 날 점
  const days = page.locator('.wk-day');
  assert.equal(await days.count(), 5);
  assert.equal(await page.locator('.wk-day.on .dn').innerText(), '9');
  assert.deepEqual(await days.evaluateAll(b => b.map(x => !x.querySelector('.dot').hidden)), [false, true, true, false, true]);

  // 일정 있는 날만(+ 고른 날): 3/9, 3/10, 3/12 — 3/11은 없음
  await sec(page, '2027-03-09').waitFor();
  assert.deepEqual(await page.locator('.wk-sec').evaluateAll(s => s.map(x => x.dataset.date)), ['2027-03-09', '2027-03-10', '2027-03-12']);
  assert.equal(await page.locator('.wk-date').first().innerText(), '3/9 (화) · 오늘');
  const rows = sec(page, '2027-03-09').locator('.wk-item');
  assert.deepEqual(await rows.locator('.t').allInnerTexts(), ['6학년 진단평가', '학부모 총회', '박서윤 출장']);   // 시간순, 근무상황은 뒤
  assert.equal(await rows.nth(0).locator('.m').innerText(), '09:00~11:30 (1~3교시) · 6학년 · 내가 등록');
  assert.equal(await rows.nth(2).locator('.m').innerText(), '13:20~16:30 (5~8교시) · 근무상황');
  assert.equal(await rows.nth(1).locator('.m').innerText(), '14:10~15:40 (6~7교시) · 강당 · 전교');
  assert.equal(await sec(page, '2027-03-10').locator('.m').innerText(), '09:00~12:20 (1~4교시) · 순천 실내수영장 · 3학년 · 학년');
  // 수정은 내 것만
  assert.equal(await rows.nth(0).locator('.wk-edit').count(), 1);
  assert.equal(await rows.nth(1).locator('.wk-edit').count(), 0);

  // 줄을 누르면 자세히(일정 카드)가 펼쳐져요
  await rows.nth(1).locator('[data-toggle]').click();
  const card = rows.nth(1).locator('.ev-card');
  await card.waitFor();
  assert.match(await card.innerText(), /강당 · 등록 이하나[\s\S]*작성자와 편집 권한자만 수정할 수 있어요/);
  assert.equal(await rows.nth(1).locator('[data-toggle]').getAttribute('aria-expanded'), 'true');

  // 수정 → 입력 화면이 그 일정으로 열려요
  await rows.nth(0).locator('.wk-edit').click();
  await page.locator('.sheet input[name=title]').waitFor();
  assert.equal(await page.locator('.sheet input[name=title]').inputValue(), '6학년 진단평가');
  await page.keyboard.press('Escape');
  await page.locator('.sheet').waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('날짜 띠·+ 버튼·이전·다음 주', async () => {
  await seedEvent('a', { title: '학부모 총회' });
  await seedEvent('x', { title: '다음 주 회의', date: '2027-03-16' });
  const { ctx, page, errors } = await openAs('한결', '1111');
  await sec(page, '2027-03-09').waitFor();

  // 일정 없는 목요일을 누르면 그 날 칸이 생기고 바로 추가할 수 있어요
  await page.locator('.wk-day[data-day="2027-03-11"]').click();
  await sec(page, '2027-03-11').locator('.wk-empty', { hasText: '일정이 없어요' }).waitFor();
  assert.equal(await page.locator('.wk-day.on .dn').innerText(), '11');
  // + 버튼 → 고른 날짜로 입력 화면
  await page.locator('.fab').click();
  await page.locator('.sheet input[name=date]').waitFor();
  assert.equal(await page.locator('.sheet input[name=date]').inputValue(), '2027-03-11');
  await page.locator('.sheet input[name=title]').fill('독서 행사');
  await page.locator('.sheet [data-save]').click();
  await page.locator('.sheet').waitFor({ state: 'detached' });
  await sec(page, '2027-03-11').locator('.t', { hasText: '독서 행사' }).waitFor();

  // 다음 주 → 월요일이 골라지고, "이번 주"로 돌아와요
  await page.locator('[data-nav="1"]').click();
  await page.locator('.wk-title', { hasText: '3월 15일 – 19일' }).waitFor();
  assert.equal(await page.locator('.wk-sub').innerText(), '3월 3주 · 1학기 3주');
  await sec(page, '2027-03-16').locator('.t', { hasText: '다음 주 회의' }).waitFor();
  assert.equal(await page.locator('.wk-day.on .dn').innerText(), '15');
  await page.locator('[data-today]').click();
  await page.locator('.wk-title', { hasText: '3월 8일 – 12일' }).waitFor();
  assert.equal(await page.locator('.wk-day.on .dn').innerText(), '9');

  // 일정이 없는 주
  await page.locator('[data-nav="-1"]').click();
  await page.locator('[data-nav="-1"]').click();
  await page.locator('.wk-title', { hasText: '2월 22일 – 26일' }).waitFor();
  assert.equal(await page.locator('.wk-sub').innerText(), '2월 4주');     // 학년도 전이면 학기 주 없음
  await sec(page, '2027-02-22').locator('.wk-empty').waitFor();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('변경 알림 띠: 이번 주 일정이 최근에 바뀌면 보여 줘요', async () => {
  // 실제 시계 (이력 시각이 서버 시각이라서)
  const now = new Date();
  const ymd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const mon = S.mondayOf(ymd);
  const wed = S.addDays(mon, 2), tue = S.addDays(mon, 1);
  await seedEvent('a', { title: '학부모 총회', date: tue });
  const before = { title: '학부모 총회', date: wed }, after2 = { title: '학부모 총회', date: tue };
  await addDoc(collection(db, 'auditLog'), { ...S.auditEntry({ user: { id: 'u2', name: '이하나' }, action: 'update', col: 'events', docId: 'a', label: '학부모 총회', before, after: after2 }), at: serverTimestamp() });
  await addDoc(collection(db, 'auditLog'), { ...S.auditEntry({ user: { id: 'u2', name: '이하나' }, action: 'update', col: 'events', docId: 'z', label: '먼 일정', before: { date: '2030-01-01', title: '먼 일정' }, after: { date: '2030-01-01', title: '먼 일정 바꿈' } }), at: serverTimestamp() });

  const { ctx, page, errors } = await openAs('한결', '1111', { realClock: true });
  const n = page.locator('.wk-notice');
  await n.first().waitFor();
  assert.equal(await n.count(), 1);                                           // 다른 주 일정은 빼요
  assert.match(await n.innerText(), new RegExp(`일정 변경 · 학부모 총회가 ${+wed.slice(5, 7)}/${+wed.slice(8)} → ${+tue.slice(5, 7)}/${+tue.slice(8)}(으)?로 바뀌었어요`));
  assert.match(await n.innerText(), /이하나 · 오늘 \d\d:\d\d/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('PC에서도 #week로 열 수 있어요', async () => {
  await seedEvent('a', { title: '학부모 총회' });
  const { ctx, page, errors } = await openAs('한결', '1111', { opts: { viewport: { width: 1280, height: 800 } }, hash: '#week' });
  await sec(page, '2027-03-09').locator('.t', { hasText: '학부모 총회' }).waitFor();
  assert.ok(await page.locator('.side').isVisible());
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('PWA: manifest·아이콘이 있고, 서비스 워커가 화면 파일을 저장해 둬요', async () => {
  const ctx = await browser.newContext();
  const { page } = await newPage(ctx);
  await page.goto(`${base}/index.html`);                     // ?emu= 가 없을 때만 서비스 워커를 등록해요
  const v = await page.evaluate(() => window.APP_V);
  const href = await page.locator('link[rel=manifest]').getAttribute('href');
  const man = await (await page.request.get(`${base}/${href}`)).json();
  assert.equal(man.name, '봉강초 교무일정');
  assert.equal(man.display, 'standalone');
  assert.ok(man.icons.some(i => i.sizes === '512x512' && i.purpose === 'maskable'));
  for (const i of [...man.icons.map(x => x.src), 'icons/apple-touch-icon.png', 'icons/favicon-32.png']) {
    const r = await page.request.get(`${base}/${i}`);
    assert.equal(r.status(), 200, i);
  }
  await page.evaluate(() => navigator.serviceWorker.ready);
  const keys = await page.evaluate(async () => {
    const names = await caches.keys();
    const c = await caches.open(names[0]);
    return { names, urls: (await c.keys()).map(r => new URL(r.url).pathname + new URL(r.url).search) };
  });
  assert.deepEqual(keys.names, [`bonggang-v${v}`]);
  for (const u of ['/index.html', `/js/app.js?v=${v}`, `/js/week.js?v=${v}`, `/css/app.css?v=${v}`, '/icons/icon-192.png']) {
    assert.ok(keys.urls.includes(u), u);
  }
  await ctx.close();
});
