// 3단계 시험: 달력, 일정 입력·수정·삭제, 특별실 예약, 변경 이력, 권한, 근무상황·내 일정 화면
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { doc, setDoc, getDoc, getDocs, collection, query, where } from 'firebase/firestore';
import { startServer, newPage, clearEmulator, adminDb, closeAdmin, EMU } from './helpers.js';
import * as S from '../js/schema.js';

let server, browser, base, db;
const PC = { viewport: { width: 1360, height: 900 } };
const TODAY = new Date('2027-03-09T09:00:00+09:00');

before(async () => { ({ server, base } = await startServer()); browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); await closeAdmin(); });

beforeEach(async () => {
  await clearEmulator();
  db = await adminDb();
  await setDoc(doc(db, 'settings/app'), S.defaultSettings(2027));
  const rooms = S.defaultRooms();
  await setDoc(doc(db, 'rooms/hall'), rooms[0]);      // 강당
  await setDoc(doc(db, 'rooms/sci'), rooms[1]);       // 과학실 (1~6교시)
  await setDoc(doc(db, 'staff/u1'), { ...S.newStaff({ name: '한결', position: '6학년 담임', grade: 6, pw: '1111', dept: '교무부' }), mustChangePw: false });
  await setDoc(doc(db, 'staff/u2'), { ...S.newStaff({ name: '이하나', position: '1학년 담임', grade: 1, pw: '2222' }), mustChangePw: false });
  await setDoc(doc(db, 'staff/e1'), { ...S.newStaff({ name: '윤재호', position: '교감', role: 'editor', pw: '3333' }), mustChangePw: false });
});

async function openAs(name, pw, opts = PC, hash = '', { realClock = false } = {}) {
  const ctx = await browser.newContext({ ...opts, timezoneId: 'Asia/Seoul' });
  const { page, errors } = await newPage(ctx);
  if (!realClock) await page.clock.setFixedTime(TODAY);
  await page.goto(`${base}/index.html?emu=${EMU}${hash}`);
  await page.fill('#loginName', name); await page.fill('#loginPw', pw); await page.click('#loginBtn');
  await page.locator('.app').waitFor();
  return { ctx, page, errors };
}
const all = async (col, ...w) => (await getDocs(w.length ? query(collection(db, col), ...w) : collection(db, col))).docs.map(d => ({ id: d.id, ...d.data() }));
const side = (page) => page.locator('[data-side]');
const sheet = (page) => page.locator('.sheet');

async function seedEvent(id, o) {
  const ev = S.normalizeEvent({ title: '협의회', date: '2027-03-09', time: { type: 'period', p1: 7, p2: 7 }, ...o });
  await setDoc(doc(db, 'events', id), { ...ev, createdBy: o.createdBy || 'u2', createdByName: o.createdByName || '이하나' });
}

test('일정 입력 → 달력·상세에 보이고, 특별실 예약·이력이 함께 저장돼요', async () => {
  const { ctx, page, errors } = await openAs('한결', '1111');
  await page.locator('.cal-title').filter({ hasText: '2027년 3월' }).waitFor();
  await side(page).locator('h2', { hasText: '3월 9일 (화)' }).waitFor();
  await page.click('[data-add]');
  const f = sheet(page);
  await f.waitFor();
  assert.equal(await f.locator('input[name=date]').inputValue(), '2027-03-09');
  await f.locator('input[name=title]').fill('학부모 총회');
  await f.locator('select[name=p1]').selectOption('6');
  await f.locator('select[name=p2]').selectOption('7');
  await f.locator('[data-time-hint]').filter({ hasText: '14:10~15:40 (6~7교시)' }).waitFor();
  assert.equal(await f.locator('[data-impact]').isVisible(), false);           // 학년이 없으면 수업 처리 숨김
  await f.locator('select[name=place]').selectOption('room:hall');
  await f.locator('[data-room-msg].msg-ok').filter({ hasText: '강당 3/9 6~7교시 비어 있어요' }).waitFor();
  assert.equal(await f.locator('select[name=dept]').inputValue(), '교무부');       // 내 부서가 기본
  await f.locator('[data-preview]').filter({ hasText: '3/9(화) 칸에 14:10~15:40(6~7교시) 학부모 총회(강당)' }).waitFor();
  await f.locator('[data-save]').click();
  await f.waitFor({ state: 'detached' });

  const card = side(page).locator('.ev-card', { hasText: '학부모 총회' });
  await card.waitFor();
  assert.match(await card.innerText(), /전교[\s\S]*14:10~15:40 \(6~7교시\)[\s\S]*강당 · 교무부 · 등록 한결[\s\S]*주간계획 반영 예정/);
  await page.locator('.cal-cell[data-date="2027-03-09"] .chip-ev', { hasText: '학부모 총회' }).waitFor();

  const [ev] = await all('events');
  assert.equal(ev.createdBy, 'u1');
  assert.deepEqual(ev.time, { type: 'period', p1: 6, p2: 7 });
  const b = (await getDoc(doc(db, 'roomBookings', `ev_${ev.id}`))).data();
  assert.deepEqual([b.roomId, b.roomName, b.date, b.p1, b.p2, b.eventId], ['hall', '강당', '2027-03-09', 6, 7, ev.id]);
  const log = await all('auditLog');
  assert.equal(log.length, 1); assert.equal(log[0].summary, '학부모 총회 등록');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('고치면 "변경" 띠·이력이 생기고, 특별실 예약도 따라가요', async () => {
  // "변경" 띠는 실제 시각 기준 14일 안의 변경만 보여 줘요. 그래서 이 시험만 진짜 오늘 날짜로 해요.
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const md = (s) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`;
  const now = new Date(), d1 = ymd(now), d2 = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() === 1 ? 2 : now.getDate() - 1));
  await seedEvent('ev1', { title: '학부모 총회', date: d1, time: { type: 'period', p1: 6, p2: 7 }, place: { type: 'room', roomId: 'hall' }, createdBy: 'u1', createdByName: '한결' });
  await setDoc(doc(db, 'roomBookings/ev_ev1'), { roomId: 'hall', roomName: '강당', date: d1, p1: 6, p2: 7, title: '학부모 총회', grades: [], eventId: 'ev1' });
  const { ctx, page, errors } = await openAs('한결', '1111', PC, '', { realClock: true });
  await page.click(`.cal-cell[data-date="${d1}"]`);
  await side(page).locator('.ev-card', { hasText: '학부모 총회' }).locator('[data-act=edit]').click();
  const f = sheet(page);
  await f.locator('h2', { hasText: '일정 고치기' }).waitFor();
  await f.locator('input[name=date]').fill(d2);
  await f.locator('[data-save]').click();
  await f.waitFor({ state: 'detached' });
  await page.locator('#toast').filter({ hasText: '고친 내용을 저장했어요' }).waitFor();

  const text = `날짜 변경 ${md(d1)} → ${md(d2)}`;
  await page.click(`.cal-cell[data-date="${d2}"]`);
  const card = side(page).locator('.ev-card', { hasText: '학부모 총회' });
  await card.locator('.ev-changed').filter({ hasText: `${text} · 한결` }).waitFor();
  assert.equal((await getDoc(doc(db, 'roomBookings/ev_ev1'))).data().date, d2);
  // 사이드바 최근 변경
  await page.locator('[data-recent]').filter({ hasText: `학부모 총회 ${text}` }).waitFor();
  // 변경 이력 펼치기
  await card.locator('[data-act=history]').click();
  await card.locator('.ev-history li', { hasText: text }).waitFor();
  // 바뀐 게 없으면 저장하지 않아요
  await card.locator('[data-act=edit]').click();
  await sheet(page).locator('[data-save]').click();
  await page.locator('#toast').filter({ hasText: '바뀐 내용이 없어요' }).waitFor();
  assert.equal((await all('auditLog')).length, 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('특별실 겹침: 미리 알려 주고, 물어본 뒤 저장해요', async () => {
  await setDoc(doc(db, 'roomBookings/x1'), { roomId: 'hall', roomName: '강당', date: '2027-03-09', p1: 7, p2: 8, title: '방과후 댄스', grades: [], eventId: null, createdByName: '한지민' });
  const { ctx, page } = await openAs('한결', '1111');
  await page.click('[data-add]');
  const f = sheet(page);
  await f.locator('input[name=title]').fill('학부모 총회');
  await f.locator('select[name=p1]').selectOption('6'); await f.locator('select[name=p2]').selectOption('7');
  await f.locator('select[name=place]').selectOption('room:hall');
  await f.locator('[data-room-msg].msg-err').filter({ hasText: '방과후 댄스' }).waitFor();
  await f.locator('[data-save]').click();
  const dlg = page.locator('[data-ask]');
  await dlg.locator('h2', { hasText: '특별실 예약이 겹쳐요' }).waitFor();
  await dlg.locator('button', { hasText: '돌아가기' }).click();
  assert.equal((await all('events')).length, 0);
  await f.locator('[data-save]').click();
  await page.locator('[data-ask] button', { hasText: '그래도 저장' }).click();
  await f.waitFor({ state: 'detached' });
  assert.equal((await all('events')).length, 1);
  // 과학실은 7교시에 예약할 수 없어요
  await page.click('[data-add]');
  await f.locator('select[name=p1]').selectOption('7'); await f.locator('select[name=p2]').selectOption('7');
  await f.locator('select[name=place]').selectOption('room:sci');
  await f.locator('[data-room-msg].msg-notice').filter({ hasText: '7교시에 예약할 수 없게' }).waitFor();
  await ctx.close();
});

test('입력 검사: 제목이 없으면 저장하지 않아요', async () => {
  const { ctx, page } = await openAs('한결', '1111');
  await page.click('[data-add]');
  await sheet(page).locator('[data-save]').click();
  await sheet(page).locator('[data-err]').filter({ hasText: '제목을 입력해 주세요' }).waitFor();
  assert.equal((await all('events')).length, 0);
  await page.keyboard.press('Escape');
  await sheet(page).waitFor({ state: 'detached' });
  await ctx.close();
});

test('권한: 남의 일정은 고칠 수 없고, 편집 권한자는 고칠 수 있어요', async () => {
  await seedEvent('ev2', { title: '1학년 학교 적응 활동', grades: [1], classImpact: 'drop', createdBy: 'u2', createdByName: '이하나' });
  const a = await openAs('한결', '1111');
  const card = side(a.page).locator('.ev-card', { hasText: '1학년 학교 적응 활동' });
  await card.waitFor();
  assert.equal(await card.locator('[data-act=edit]').count(), 0);
  assert.match(await card.innerText(), /작성자와 편집 권한자만 수정할 수 있어요/);
  assert.match(await card.innerText(), /1학년\(수업 빠짐\)/);
  assert.equal(await a.page.locator('.seg input[value=holiday]').count(), 0);   // 일반은 휴일 입력 없음
  await a.ctx.close();
  const b = await openAs('윤재호', '3333');
  await side(b.page).locator('.ev-card', { hasText: '1학년 학교 적응 활동' }).locator('[data-act=edit]').waitFor();
  await b.ctx.close();
});

test('여러 날 근무상황 → 근무상황 화면에 보이고, 묶음으로 지울 수 있어요', async () => {
  const { ctx, page, errors } = await openAs('한결', '1111', PC, '#duty');
  await page.locator('.page-title', { hasText: '근무상황' }).waitFor();
  await page.click('[data-add]');
  const f = sheet(page);
  assert.equal(await f.locator('.seg input[value=duty]').isChecked(), true);
  await f.locator('select[name=dutyType]').selectOption('출장');
  await f.locator('input[name=memo]').fill('교육청 회의');
  await f.locator('input[name=date]').fill('2027-03-12');
  await f.locator('input[name=multi]').check();
  await f.locator('input[name=end]').fill('2027-03-15');                        // 금~월, 토·일 빼면 2일
  await f.locator('.seg input[value=allDay]').check({ force: true });
  await f.locator('[data-preview]').filter({ hasText: '한결 출장(교육청 회의)' }).waitFor();
  await f.locator('[data-save]').click();
  await f.waitFor({ state: 'detached' });
  await page.locator('#toast').filter({ hasText: '2일 일정을 저장했어요' }).waitFor();
  const evs = await all('events');
  assert.deepEqual(evs.map(e => e.date).sort(), ['2027-03-12', '2027-03-15']);
  assert.ok(evs[0].groupId && evs[0].groupId === evs[1].groupId);
  assert.equal(evs[0].title, '한결 출장');
  const list = page.locator('[data-list]');
  await list.locator('.ev-card').nth(1).waitFor();
  assert.match(await list.innerText(), /3월 12일 \(금\)[\s\S]*한결 출장[\s\S]*교육청 회의[\s\S]*3월 15일 \(월\)/);
  await list.locator('.ev-card').first().locator('[data-act=delete]').click();
  await page.locator('[data-ask] button', { hasText: '2일 모두 지우기' }).click();
  await list.locator('.empty').waitFor();
  assert.equal((await all('events')).length, 0);
  assert.equal((await all('auditLog', where('action', '==', 'delete'))).length, 2);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('휴일(편집 권한자): 빨간 날짜와 *표시, 보기 범위 거르기', async () => {
  await seedEvent('d1', { kind: 'duty', dutyStaffId: 'u2', dutyStaffName: '이하나', dutyType: '연가', date: '2027-03-09', time: { type: 'allDay' } });
  await seedEvent('g1', { title: '6학년 진단평가', grades: [6], scope: 'grade' });
  const { ctx, page } = await openAs('윤재호', '3333');
  await page.click('[data-add]');
  const f = sheet(page);
  await f.locator('.seg input[value=holiday]').check({ force: true });
  assert.equal(await f.locator('fieldset.fs').first().isVisible(), false);       // 휴일은 시간 없음
  await f.locator('input[name=title]').fill('삼일절');
  await f.locator('input[name=date]').fill('2027-03-01');
  await f.locator('[data-save]').click();
  await f.waitFor({ state: 'detached' });
  const cell = page.locator('.cal-cell[data-date="2027-03-01"]');
  await cell.locator('.chip-ev', { hasText: '*삼일절' }).waitFor();
  assert.match(await cell.getAttribute('class'), /\bred\b/);
  const h = (await all('events', where('kind', '==', 'holiday')))[0];
  assert.deepEqual([h.holidayType, h.docSync.weekly, h.time.type], ['공휴일', false, 'allDay']);
  // 근무상황만 보기
  await page.click('[data-filter=duty]');
  const c9 = page.locator('.cal-cell[data-date="2027-03-09"]');
  await c9.locator('.chip-ev', { hasText: '이하나 연가' }).waitFor();
  assert.equal(await c9.locator('.chip-ev', { hasText: '진단평가' }).count(), 0);
  assert.equal(await cell.locator('.chip-ev', { hasText: '*삼일절' }).count(), 1);   // 휴일은 늘 보여요
  // 목록 보기
  await page.click('[data-filter=all]');
  await page.click('[data-view=list]');
  await page.locator('[data-list] .list-day', { hasText: '3월 1일 (월)' }).waitFor();
  assert.match(await page.locator('[data-list]').innerText(), /3월 9일 \(화\)[\s\S]*6학년 진단평가[\s\S]*이하나 연가/);
  await ctx.close();
});

test('내가 등록한 일정: 다가오는 일정과 지난 일정', async () => {
  await seedEvent('m1', { title: '지난 협의', date: '2027-03-02', createdBy: 'u1', createdByName: '한결' });
  await seedEvent('m2', { title: '다음 협의', date: '2027-03-20', createdBy: 'u1', createdByName: '한결' });
  await seedEvent('o1', { title: '남의 일정', date: '2027-03-20' });
  const { ctx, page } = await openAs('한결', '1111', PC, '#mine');
  await page.locator('.ev-card', { hasText: '다음 협의' }).waitFor();
  const txt = await page.locator('#content').innerText();
  assert.match(txt, /다가오는 일정 1개[\s\S]*다음 협의[\s\S]*지난 일정 1개[\s\S]*지난 협의/);
  assert.ok(!txt.includes('남의 일정'));
  await ctx.close();
});

test('휴대폰: 달력은 점으로, 입력 화면은 전체 화면으로', async () => {
  await seedEvent('p1', { title: '학교폭력 예방교육' });
  const { ctx, page, errors } = await openAs('한결', '1111', { ...devices['iPhone 13'] }, '#calendar');
  const cell = page.locator('.cal-cell[data-date="2027-03-09"]');
  await cell.locator('.dots i').first().waitFor();
  assert.equal(await cell.locator('.chip-ev').first().isVisible(), false);
  await cell.click();
  await side(page).locator('.ev-card', { hasText: '학교폭력 예방교육' }).waitFor();
  await page.click('[data-add]');
  const box = await sheet(page).boundingBox();
  const vp = page.viewportSize();
  assert.ok(box.width === vp.width && box.height >= vp.height - 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});
