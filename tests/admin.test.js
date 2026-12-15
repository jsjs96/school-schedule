// 5단계 시험: 관리자 화면 (교직원·권한, 엑셀 붙여 넣기, 특별실·교시, 학년도 설정, 학사일정 일괄 입력, 수정 이력)
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { doc, setDoc, getDoc, getDocs, collection } from 'firebase/firestore';
import { startServer, newPage, clearEmulator, adminDb, closeAdmin, EMU } from './helpers.js';
import * as S from '../js/schema.js';

let server, browser, base, db;
const PC = { viewport: { width: 1360, height: 900 } };

before(async () => { ({ server, base } = await startServer()); browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); await closeAdmin(); });

beforeEach(async () => {
  await clearEmulator();
  db = await adminDb();
  await setDoc(doc(db, 'settings/app'), S.defaultSettings(2027));
  const rooms = S.defaultRooms();
  await setDoc(doc(db, 'rooms/hall'), rooms[0]);
  await setDoc(doc(db, 'rooms/sci'), rooms[1]);
  await setDoc(doc(db, 'staff/admin1'), { ...S.newStaff({ name: '김교무', position: '교무부장', role: 'admin', pw: '1111', order: 1 }), mustChangePw: false });
  await setDoc(doc(db, 'staff/u1'), { ...S.newStaff({ name: '한결', position: '6학년 담임', grade: 6, pw: '2222', order: 2 }), mustChangePw: false });
  await setDoc(doc(db, 'staff/u2'), { ...S.newStaff({ name: '박서윤', position: '교과(과학)', pw: '3333', order: 3 }), mustChangePw: false });
});

async function openAdmin(tab) {
  const ctx = await browser.newContext({ ...PC, timezoneId: 'Asia/Seoul' });
  const { page, errors } = await newPage(ctx);
  await page.goto(`${base}/index.html?emu=${EMU}#admin`);
  await page.fill('#loginName', '김교무'); await page.fill('#loginPw', '1111'); await page.click('#loginBtn');
  await page.locator('.admin-tabs').waitFor();
  if (tab) await page.locator(`[data-tab="${tab}"]`).click();
  return { ctx, page, errors };
}
const all = async (col) => (await getDocs(collection(db, col))).docs.map(d => ({ id: d.id, ...d.data() }));
const data = async (path) => (await getDoc(doc(db, path))).data();
const sheet = (page) => page.locator('[data-sheet-form]');
const until = async (fn, ms = 5000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('시간 초과'); await new Promise(r => setTimeout(r, 100)); } };
const audits = async () => (await all('auditLog')).map(a => a.summary).sort();
const okAnswer = (page, label) => page.locator('[data-ask] button', { hasText: label }).click();

test('교직원: 명단, 추가, 권한 바꾸기, 비밀번호 초기화, 명단에서 빼기·되살리기', async () => {
  const { ctx, page, errors } = await openAdmin();
  const rows = page.locator('[data-rows] tr');
  await rows.nth(2).waitFor();
  assert.equal(await page.locator('[data-count]').innerText(), '교직원 3명');
  assert.deepEqual(await rows.locator('th').allInnerTexts(), ['김교무 (나)', '한결', '박서윤']);
  assert.ok(await rows.nth(0).locator('select').isDisabled());                    // 내 권한은 못 바꿔요
  assert.equal(await rows.nth(1).locator('td').nth(1).innerText(), '6학년');

  // 추가
  await page.click('[data-act="add"]');
  await sheet(page).locator('[name=name]').fill('이하나');
  await sheet(page).locator('[name=position]').fill('1학년 담임');
  await sheet(page).locator('[name=grade]').selectOption('1');
  await sheet(page).locator('[name=dept]').selectOption('교무부');
  await sheet(page).locator('[data-save]').click();
  await sheet(page).waitFor({ state: 'detached' });
  await rows.filter({ hasText: '이하나' }).waitFor();
  const added = (await all('staff')).find(s => s.name === '이하나');
  assert.deepEqual([added.pw, added.mustChangePw, added.grade, added.dept, added.role, added.active], ['0000', true, 1, '교무부', 'user', true]);
  assert.match(await rows.filter({ hasText: '이하나' }).innerText(), /처음\(0000\)/);

  // 같은 이름 → 물어봐요
  await page.click('[data-act="add"]');
  await sheet(page).locator('[name=name]').fill('한결');
  await sheet(page).locator('[data-save]').click();
  await page.locator('[data-ask]', { hasText: '같은 이름이 있어요' }).waitFor();
  await okAnswer(page, '돌아가기');
  assert.ok(await sheet(page).isVisible());
  await page.keyboard.press('Escape');
  await sheet(page).waitFor({ state: 'detached' });

  // 권한 바꾸기
  await rows.filter({ hasText: '한결' }).locator('select').selectOption('editor');
  await until(async () => (await data('staff/u1')).role === 'editor');

  // 비밀번호 초기화
  await rows.filter({ hasText: '박서윤' }).locator('[data-act="reset"]').click();
  await okAnswer(page, '초기화');
  await until(async () => (await data('staff/u2')).pw === '0000');
  const u2 = await data('staff/u2');
  assert.deepEqual([u2.mustChangePw, u2.pwVer], [true, 1]);

  // 명단에서 빼기 → 되살리기
  await rows.filter({ hasText: '박서윤' }).locator('[data-act="edit"]').click();
  await sheet(page).locator('[data-off-staff]').click();
  await okAnswer(page, '빼기');
  await sheet(page).waitFor({ state: 'detached' });
  await page.locator('[data-act="toggle-off"]', { hasText: '명단에서 뺀 사람 1명' }).click();
  assert.equal((await data('staff/u2')).active, false);
  await page.locator('.tbl-off [data-act="restore"]').click();
  await until(async () => (await data('staff/u2')).active === true);

  // 정보 고치기
  await rows.filter({ hasText: '한결' }).locator('[data-act="edit"]').click();
  await sheet(page).locator('[name=position]').fill('6학년 담임·연구부장');
  await sheet(page).locator('[data-save]').click();
  await sheet(page).waitFor({ state: 'detached' });
  await until(async () => (await data('staff/u1')).position === '6학년 담임·연구부장');

  await until(async () => (await all('auditLog')).length === 6);
  assert.deepEqual(await audits(), ['박서윤 비밀번호 초기화', '박서윤 선생님 명단에 되살림', '박서윤 선생님 명단에서 뺌', '이하나 선생님 명단에 추가', '한결 권한 변경 일반 → 편집 권한자', '한결 소속 수정']);
  // 오른쪽 최근 수정 이력
  await page.locator('[data-recent] .rec-item', { hasText: '한결 소속 수정' }).waitFor();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('권한을 바꾸면 그 선생님 화면에 바로 반영되고, 빼면 로그아웃돼요', async () => {
  const { ctx, page } = await openAdmin();
  const ctx2 = await browser.newContext(PC);
  const { page: p2 } = await newPage(ctx2);
  await p2.goto(`${base}/index.html?emu=${EMU}`);
  await p2.fill('#loginName', '한결'); await p2.fill('#loginPw', '2222'); await p2.click('#loginBtn');
  await p2.locator('.app').waitFor();
  await page.locator('[data-rows] tr', { hasText: '한결' }).locator('select').selectOption('admin');
  await p2.locator('.menu a', { hasText: '관리자' }).waitFor();
  await page.locator('[data-rows] tr', { hasText: '한결' }).locator('[data-act="edit"]').click();
  await sheet(page).locator('[data-off-staff]').click();
  await okAnswer(page, '빼기');
  await p2.locator('#loginForm').waitFor();
  await ctx2.close(); await ctx.close();
});

test('엑셀에서 붙여 넣기: 미리 보고, 이미 있는 이름은 건너뛰어요', async () => {
  const { ctx, page, errors } = await openAdmin();
  await page.locator('[data-rows] tr').nth(2).waitFor();
  await page.click('[data-act="paste"]');
  await sheet(page).locator('[name=text]').fill('이름\t소속\t학년\t부서\n이하나\t1학년 담임\t1\t교무부\n최민수\t생활인권부장\t\t생활인권부\n한결\t6학년 담임\t6');
  await sheet(page).locator('[data-preview]', { hasText: '2명을 추가해요: 이하나, 최민수' }).waitFor();
  assert.match(await sheet(page).locator('.err-list').innerText(), /'한결'은\(는\) 이미 명단에 있어요/);
  await sheet(page).locator('[data-save]').click();
  await sheet(page).waitFor({ state: 'detached' });
  await page.locator('[data-count]', { hasText: '교직원 5명' }).waitFor();
  const s = (await all('staff')).filter(x => ['이하나', '최민수'].includes(x.name));
  assert.deepEqual(s.map(x => x.pw), ['0000', '0000']);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('특별실: 추가, 순서, 숨기기, 수정, 지우기(예약 있으면 막기)', async () => {
  await setDoc(doc(db, 'roomBookings/b1'), { roomId: 'sci', roomName: '과학실', date: '2027-03-09', p1: 1, p2: 1, title: '실험', eventId: null });
  const { ctx, page, errors } = await openAdmin('rooms');
  const rows = page.locator('[data-rows] tr');
  await rows.nth(1).waitFor();
  assert.equal(await page.locator('[data-count]').innerText(), '특별실 2곳');
  assert.equal(await rows.nth(1).locator('td').nth(2).innerText(), '1~6교시');

  // 추가: 5~8교시 빼기
  const add = page.locator('[data-add-room]');
  await add.locator('[name=name]').fill('미술실');
  await add.locator('[name=location]').fill('별관 2층');
  for (const p of [5, 6, 7, 8]) await add.locator(`[data-p="${p}"]`).click();
  await add.locator('button[type=submit]').click();
  await rows.nth(2).filter({ hasText: '미술실' }).waitFor();
  const art = await until(async () => (await all('rooms')).find(r => r.name === '미술실'));
  assert.deepEqual([art.periods, art.order, art.active, art.location], [[1, 2, 3, 4], 3, true, '별관 2층']);
  // 같은 이름은 안 돼요
  await add.locator('[name=name]').fill('강당');
  await add.locator('button[type=submit]').click();
  await add.locator('[data-err]', { hasText: '같은 이름의 특별실이 있어요' }).waitFor();

  // 순서: 미술실 위로
  await rows.filter({ hasText: '미술실' }).locator('[data-act="up"]').click();
  await rows.nth(1).filter({ hasText: '미술실' }).waitFor();
  await until(async () => (await all('rooms')).sort((a, b) => a.order - b.order).map(r => r.name).join() === '강당,미술실,과학실');

  // 숨기기 (까닭)
  await rows.filter({ hasText: '미술실' }).locator('[data-act="active"]').click();
  await sheet(page).locator('[name=note]').fill('공사 중');
  await sheet(page).locator('[data-save]').click();
  await sheet(page).waitFor({ state: 'detached' });
  await rows.filter({ hasText: '미술실' }).locator('[data-act="active"]', { hasText: '숨김 · 공사 중' }).waitFor();
  // 수정: 교시 바꾸기
  await rows.filter({ hasText: '강당' }).locator('[data-act="edit"]').click();
  await sheet(page).locator('[data-p="8"]').click();
  await sheet(page).locator('[data-save]').click();
  await sheet(page).waitFor({ state: 'detached' });
  await rows.filter({ hasText: '강당' }).locator('td', { hasText: '1~7교시' }).waitFor();

  // 지우기: 예약 있는 과학실은 안 되고, 미술실은 돼요
  await rows.filter({ hasText: '과학실' }).locator('[data-act="delete"]').click();
  await page.locator('[data-ask]', { hasText: '예약 기록이 있어요' }).waitFor();
  await okAnswer(page, '알겠어요');
  await rows.filter({ hasText: '미술실' }).locator('[data-act="delete"]').click();
  await okAnswer(page, '지우기');
  await page.locator('[data-count]', { hasText: '특별실 2곳' }).waitFor();
  await until(async () => (await all('rooms')).length === 2);
  await until(async () => (await all('auditLog')).length === 5);
  assert.deepEqual(await audits(), ['특별실 미술실 삭제', '특별실 미술실 숨김', '특별실 미술실 추가', '특별실 강당 교시 수정', '특별실 순서 변경 (미술실 2번째)'].sort());
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('교시 시각: 고치면 일정 입력 시각이 바뀌고, 잘못 넣으면 알려 줘요', async () => {
  const { ctx, page, errors } = await openAdmin('rooms');
  await page.locator('[data-periods] .per-grid').waitFor();
  await page.click('[data-act="periods"]');
  const f = sheet(page);
  await f.locator('[name=s1]').fill('09:10');
  await f.locator('[name=e1]').fill('09:05');
  await f.locator('[data-save]').click();
  await f.locator('[data-err]', { hasText: '1교시는 끝나는 시각이 시작보다 늦어야 해요' }).waitFor();
  await f.locator('[name=e1]').fill('09:50');
  await f.locator('[data-more-p]').click();                                  // 9교시 추가
  assert.equal(await f.locator('[name=s9]').inputValue(), '16:40');
  await f.locator('[name=allDay]').selectOption('5');
  await f.locator('[data-save]').click();
  await f.waitFor({ state: 'detached' });
  await page.locator('[data-periods]', { hasText: '1교시 09:10~09:50' }).waitFor();
  const st = await until(async () => { const d = await data('settings/app'); return d.periods.length === 9 && d; });
  await until(async () => (await all('auditLog')).length === 1);
  assert.deepEqual([st.periods.length, st.periods[0], st.allDayPeriods], [9, { no: 1, start: '09:10', end: '09:50' }, 5]);
  assert.deepEqual(await audits(), ['교시 시각 교시·종일 교시 수정']);
  // 특별실 추가 칸도 9교시까지
  await page.locator('[data-add-room] [data-p="9"]').waitFor();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('학년도 설정: 검사, 교과 담당 추가, 다음 학년도로 넘기기', async () => {
  const { ctx, page, errors } = await openAdmin('year');
  const f = page.locator('[data-year-form]');
  await f.locator('[name=firstMonday]').waitFor();
  await f.locator('[name=firstMonday]').fill('2027-03-02');
  await f.locator('[data-save]').click();
  await f.locator('[data-err]', { hasText: '1학기 첫 주는 월요일 날짜로 골라 주세요' }).waitFor();
  await f.locator('[name=firstMonday]').fill('2027-03-01');
  // 과목 추가 + 담당
  await f.locator('[data-add-sub]').click();
  await f.locator('[name=sn5]').fill('미술');
  await f.locator('[name=st0]').selectOption('u2');                         // 과학 = 박서윤
  await f.locator('[name=depts]').fill('교무부, 연구부, 생활인권부, 방과후부, 행정실');
  await f.locator('[data-save]').click();
  const st = await until(async () => { const d = await data('settings/app'); return d.subjects.length === 6 && d; });
  assert.equal(await page.locator('[data-dirty]').innerText(), '');
  assert.deepEqual(st.subjects.map(s => s.name), ['과학', '영어', '체육', '음악', '도덕', '미술']);
  assert.equal(st.subjects[0].teacherId, 'u2');
  assert.equal(st.subjects[5].id, 's6');
  assert.equal(st.depts.at(-1), '행정실');
  // 다음 학년도
  await f.locator('[data-next-year]').click();
  await okAnswer(page, '채우기');
  assert.equal(await f.locator('[name=year]').inputValue(), '2028');
  assert.equal(await f.locator('[name=firstMonday]').inputValue(), '2028-02-28');
  assert.equal(await f.locator('[name=vs1]').inputValue(), '2029-01-08');
  assert.equal((await data('settings/app')).year, 2027);                    // 저장 전에는 그대로
  await f.locator('[data-save]').click();
  await until(async () => (await data('settings/app')).year === 2028);
  await page.locator('.side [data-year]', { hasText: '2028학년도' }).waitFor();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('학사일정 일괄 입력: 공휴일 채우기 → 넣기, 두 번 넣어도 겹치지 않아요', async () => {
  const { ctx, page, errors } = await openAdmin('holidays');
  await page.click('[data-preset]');
  await page.locator('[data-preview]', { hasText: '19일을 넣어요' }).waitFor();
  await page.locator('#holText').fill(S.HOLIDAY_PRESET[2027] + '\n5/6 재량휴업일');
  await page.locator('[data-preview]', { hasText: '20일을 넣어요' }).waitFor();
  await page.click('[data-save]');
  await page.locator('#toast', { hasText: '휴일 20일을 넣었어요' }).waitFor();
  const ev = await all('events');
  assert.equal(ev.length, 20);
  assert.ok(ev.every(e => e.kind === 'holiday' && e.time.type === 'allDay' && e.createdBy === 'admin1'));
  assert.equal(ev.find(e => e.date === '2027-05-06').holidayType, '재량휴업일');
  assert.equal((await all('auditLog')).length, 20);
  // 다시
  await page.click('[data-preset]');
  await page.click('[data-save]');
  await page.locator('#toast', { hasText: '휴일 0일을 넣었어요. 이미 있던 19일은 건너뛰었어요' }).waitFor();
  assert.equal((await all('events')).length, 20);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('수정 이력: 모든 변경이 보이고, 종류로 거를 수 있어요', async () => {
  const { ctx, page, errors } = await openAdmin();
  await page.locator('[data-rows] tr', { hasText: '한결' }).locator('select').selectOption('editor');
  await until(async () => (await all('auditLog')).length === 1);
  await page.locator('[data-tab="rooms"]').click();
  await page.locator('[data-rows] tr', { hasText: '과학실' }).locator('[data-act="up"]').click();
  await until(async () => (await all('auditLog')).length === 2);
  await page.locator('[data-tab="audit"]').click();
  const items = page.locator('.audit-item');
  await items.nth(1).waitFor();
  assert.match(await items.nth(0).innerText(), /특별실[\s\S]*김교무 · 특별실 순서 변경/);
  assert.match(await items.nth(1).innerText(), /교직원[\s\S]*한결 권한 변경 일반 → 편집 권한자[\s\S]*권한: 일반 → 편집 권한자/);
  await page.locator('[data-f="staff"]').click();
  assert.equal(await items.count(), 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});
