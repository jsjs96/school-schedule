// 6단계 시험: 특별실 활용 (하루 표, 겹침, 비어 있는 곳, 이용률, 직접 예약·반복·고치기·지우기, 일정 예약, 한 주 보기)
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { doc, setDoc, getDocs, collection } from 'firebase/firestore';
import { startServer, newPage, clearEmulator, adminDb, closeAdmin, EMU } from './helpers.js';
import * as S from '../js/schema.js';

let server, browser, base, db;
const PC = { viewport: { width: 1440, height: 900 } };
const NOW = new Date('2027-03-11T13:30:00+09:00');            // 목요일 5교시

before(async () => { ({ server, base } = await startServer()); browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); await closeAdmin(); });

beforeEach(async () => {
  await clearEmulator();
  db = await adminDb();
  await setDoc(doc(db, 'settings/app'), S.defaultSettings(2027));
  const rooms = S.defaultRooms();
  await setDoc(doc(db, 'rooms/hall'), rooms[0]);                          // 강당 1~8
  await setDoc(doc(db, 'rooms/sci'), rooms[1]);                           // 과학실 1~6
  await setDoc(doc(db, 'rooms/lib'), { ...rooms[4], order: 3 });          // 도서실
  await setDoc(doc(db, 'staff/u1'), { ...S.newStaff({ name: '한결', position: '6학년 담임', grade: 6, pw: '1111' }), mustChangePw: false });
  await setDoc(doc(db, 'staff/u2'), { ...S.newStaff({ name: '박서윤', position: '교과(과학)', pw: '2222' }), mustChangePw: false });
});

async function openAs(name, pw, opts = PC) {
  const ctx = await browser.newContext({ ...opts, timezoneId: 'Asia/Seoul' });
  const { page, errors } = await newPage(ctx);
  await page.clock.setFixedTime(NOW);
  await page.goto(`${base}/index.html?emu=${EMU}#rooms`);
  await page.fill('#loginName', name); await page.fill('#loginPw', pw); await page.click('#loginBtn');
  await page.locator('.rgrid').waitFor();
  return { ctx, page, errors };
}
const all = async (col) => (await getDocs(collection(db, col))).docs.map(d => ({ id: d.id, ...d.data() }));
const until = async (fn, ms = 5000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('시간 초과'); await new Promise(r => setTimeout(r, 100)); } };
const book = (id, o) => setDoc(doc(db, 'roomBookings', id), { roomId: 'sci', roomName: '과학실', date: '2027-03-11', p1: 5, p2: 5, title: '실험', grades: [], memo: '', eventId: null, groupId: null, createdBy: 'u2', createdByName: '박서윤', ...o });
const cell = (page, room, p) => page.locator(`.rg-cell[data-room="${room}"][data-p="${p}"]`);
const sheet = (page) => page.locator('[data-sheet-form]');
const answer = (page, label) => page.locator('[data-ask] button', { hasText: label }).click();

test('하루 표: 예약·겹침·예약 안 되는 교시, 지금 비어 있는 곳, 이번 주 이용률', async () => {
  await book('a', { title: '4학년 실험', grades: [4] });
  await book('b', { title: '5학년 발명', p2: 6, grades: [5], createdBy: 'u1', createdByName: '한결' });
  await book('c', { roomId: 'hall', roomName: '강당', p1: 3, p2: 4, title: '6학년 체육', grades: [6] });
  const ev = S.normalizeEvent({ title: '학부모 총회', date: '2027-03-11', time: { type: 'period', p1: 7, p2: 7 }, place: { type: 'room', roomId: 'hall' } });
  await setDoc(doc(db, 'events/e1'), { ...ev, createdBy: 'u2', createdByName: '박서윤' });
  await book('ev_e1', { roomId: 'hall', roomName: '강당', p1: 7, p2: 7, title: '학부모 총회', eventId: 'e1' });

  const { ctx, page, errors } = await openAs('한결', '1111');
  assert.equal(await page.locator('[data-title]').innerText(), '3월 11일 (목)');
  await cell(page, 'sci', 5).locator('.bk').nth(1).waitFor();
  assert.deepEqual(await page.locator('.rg-room b').allInnerTexts(), ['강당', '과학실', '도서실']);
  assert.match(await cell(page, 'sci', 5).getAttribute('class'), /conflict/);
  assert.equal(await cell(page, 'sci', 5).locator('.clash').innerText(), '겹침');
  assert.deepEqual(await cell(page, 'sci', 5).locator('.bk .t').allInnerTexts(), ['4학년 실험', '5학년 발명']);
  assert.equal(await cell(page, 'sci', 6).locator('.bk .o').innerText(), '한결 · 나');
  assert.match(await cell(page, 'sci', 7).getAttribute('class'), /\bno\b/);
  assert.equal(await cell(page, 'sci', 7).innerText(), '예약 안 됨');
  assert.equal(await cell(page, 'hall', 7).locator('.bk .t').innerText(), '학부모 총회');
  // 지금(5교시) 비어 있는 곳
  assert.equal(await page.locator('[data-free-title]').innerText(), '5교시에 비어 있는 곳 (지금)');
  assert.deepEqual(await page.locator('[data-free] .free-chip').allInnerTexts(), ['강당', '도서실']);
  await page.locator('[data-pickp="3"]').click();
  assert.deepEqual(await page.locator('[data-free] .free-chip').allInnerTexts(), ['과학실', '도서실']);
  // 이용률: 강당 3칸/40, 과학실 2칸/30
  assert.deepEqual(await page.locator('.use-row .pct').allInnerTexts(), ['8%', '7%', '0%']);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('직접 예약: 빈 칸 + 예약 → 비어 있는지 보여 주고 저장, 겹치면 물어봐요', async () => {
  await book('a', { title: '4학년 실험' });
  const { ctx, page, errors } = await openAs('한결', '1111');
  await cell(page, 'hall', 2).locator('[data-new]').click();
  const f = sheet(page);
  assert.equal(await f.locator('[name=room]').inputValue(), 'hall');
  assert.equal(await f.locator('[name=p1]').inputValue(), '2');
  await f.locator('[data-room-msg].msg-ok', { hasText: '강당 3/11 2교시 비어 있어요' }).waitFor();
  await f.locator('[name=title]').fill('6학년 피구');
  await f.locator('[data-g="6"]').click();
  await f.locator('[name=p2]').selectOption('3');
  await f.locator('[data-save]').click();
  await f.waitFor({ state: 'detached' });
  await cell(page, 'hall', 3).locator('.bk .t', { hasText: '6학년 피구' }).waitFor();
  const b = (await until(async () => (await all('roomBookings')).find(x => x.title === '6학년 피구')));
  assert.deepEqual([b.roomId, b.roomName, b.p1, b.p2, b.grades, b.eventId, b.createdBy], ['hall', '강당', 2, 3, [6], null, 'u1']);
  await until(async () => (await all('auditLog')).some(a => a.summary === '특별실 예약 강당 3/11 2~3교시 6학년 피구'));

  // 과학실 5교시: 겹침 → 물어봄 → 그래도 예약
  await page.click('[data-add]');
  await f.locator('[name=room]').selectOption('sci');
  await f.locator('[name=p1]').selectOption('5');
  await f.locator('[data-room-msg].msg-err', { hasText: '겹쳐요: 5교시 4학년 실험' }).waitFor();
  await f.locator('[name=p2]').selectOption('6');
  await f.locator('[name=p1]').selectOption('6');
  await f.locator('[data-room-msg].msg-ok').waitFor();
  await f.locator('[name=p1]').selectOption('5');
  await f.locator('[name=title]').fill('6학년 과학');
  await f.locator('[data-save]').click();
  await page.locator('[data-ask]', { hasText: '특별실 예약이 겹쳐요' }).waitFor();
  await answer(page, '그래도 예약');
  await f.waitFor({ state: 'detached' });
  await cell(page, 'sci', 5).locator('.clash').waitFor();
  // 예약 안 되는 교시
  await page.click('[data-add]');
  await f.locator('[name=room]').selectOption('sci');
  await f.locator('[name=p2]').selectOption('7');
  await f.locator('[name=title]').fill('늦은 실험');
  await f.locator('[data-room-msg].msg-err', { hasText: '7교시에 예약할 수 없어요' }).waitFor();
  await f.locator('[data-save]').click();
  await f.locator('[data-err]', { hasText: '과학실은(는) 7교시에 예약할 수 없어요' }).waitFor();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('매주 반복(휴일은 빼요) → 고치기 → 이 날만·모두 지우기', async () => {
  const hol = S.normalizeEvent({ kind: 'holiday', title: '개교기념일', date: '2027-03-18' });
  await setDoc(doc(db, 'events/h1'), { ...hol, createdBy: 'u2', createdByName: '박서윤' });
  const { ctx, page, errors } = await openAs('한결', '1111');
  await cell(page, 'lib', 1).locator('[data-new]').click();
  const f = sheet(page);
  await f.locator('[name=title]').fill('6학년 독서');
  await f.locator('[name=repeat]').selectOption('4');
  await f.locator('[data-save]').click();
  await f.waitFor({ state: 'detached' });
  await page.locator('#toast', { hasText: '도서실 3주 예약했어요' }).waitFor();
  const list = await until(async () => { const l = await all('roomBookings'); return l.length === 3 && l; });
  assert.deepEqual(list.map(b => b.date).sort(), ['2027-03-11', '2027-03-25', '2027-04-01']);
  assert.equal(new Set(list.map(b => b.groupId)).size, 1);

  // 고치기: 2교시까지
  await cell(page, 'lib', 1).locator('.bk').click();
  await answer(page, '고치기');
  await f.locator('[name=p2]').selectOption('2');
  await f.locator('[data-save]').click();
  await f.waitFor({ state: 'detached' });
  await cell(page, 'lib', 2).locator('.bk').waitFor();
  // 이 날만 지우기
  await cell(page, 'lib', 1).locator('.bk').click();
  await answer(page, '지우기');
  await page.locator('[data-ask]', { hasText: '3주 반복 예약이에요' }).waitFor();
  await answer(page, '이 날만 지우기');
  await cell(page, 'lib', 1).locator('[data-new]').waitFor();
  await until(async () => (await all('roomBookings')).length === 2);
  // 한 주 보기 → 다음 주로 → 다다음 주의 예약에서 모두 지우기
  await page.locator('[data-view="week"]').click();
  assert.equal(await page.locator('[data-title]').innerText(), '3월 8일 – 12일');
  await page.locator('[data-nav="1"]').click();
  await page.locator('.rg-ph.hol', { hasText: '목' }).waitFor();                  // 3/18 휴일
  await page.locator('[data-hol]', { hasText: '휴일 · 3/18 개교기념일' }).waitFor();
  await page.locator('[data-nav="1"]').click();
  await page.locator('.wk-cell[data-room="lib"][data-day="2027-03-25"] .bk', { hasText: '6학년 독서' }).click();
  await answer(page, '지우기');
  await answer(page, '2개 모두 지우기');
  await until(async () => (await all('roomBookings')).length === 0);
  assert.equal((await all('auditLog')).filter(a => a.col === 'roomBookings').length, 3 + 1 + 1 + 2);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('권한: 남의 직접 예약은 못 고치고, 일정 예약은 일정으로 열어요', async () => {
  await book('a', { title: '4학년 실험' });                                     // 박서윤
  const ev = S.normalizeEvent({ title: '6학년 진단평가 안내', date: '2027-03-11', time: { type: 'period', p1: 2, p2: 2 }, place: { type: 'room', roomId: 'hall' } });
  await setDoc(doc(db, 'events/e1'), { ...ev, createdBy: 'u1', createdByName: '한결' });
  await book('ev_e1', { roomId: 'hall', roomName: '강당', p1: 2, p2: 2, title: ev.title, eventId: 'e1', createdBy: 'u1', createdByName: '한결' });
  const { ctx, page, errors } = await openAs('한결', '1111');
  await cell(page, 'sci', 5).locator('.bk').click();
  await page.locator('[data-ask]', { hasText: '예약한 사람과 편집 권한자만 고칠 수 있어요' }).waitFor();
  assert.equal(await page.locator('[data-ask] button').count(), 1);
  await answer(page, '닫기');
  await cell(page, 'hall', 2).locator('.bk').click();
  await page.locator('[data-ask]', { hasText: '일정에서 만든 예약은 일정에서' }).waitFor();
  await answer(page, '일정 보기');
  await page.locator('.sheet input[name=title]').waitFor();
  assert.equal(await page.locator('.sheet input[name=title]').inputValue(), '6학년 진단평가 안내');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('휴대폰: 표를 옆으로 밀어 보고, 예약 버튼이 위에 있어요', async () => {
  await book('a', { title: '4학년 실험' });
  const { ctx, page, errors } = await openAs('박서윤', '2222', devices['iPhone 13']);
  await cell(page, 'sci', 5).locator('.bk').waitFor();
  const w = await page.locator('.rgrid-wrap').evaluate(e => [e.scrollWidth > e.clientWidth, getComputedStyle(e).overflowX]);
  assert.deepEqual(w, [true, 'auto']);
  assert.ok(await page.locator('[data-add]').isVisible());
  assert.deepEqual(errors, []);
  await ctx.close();
});
