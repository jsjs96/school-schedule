// 7단계 시험: 시간표 대조 (주간 보기, 내 과목 시간표 주별 입력·기초시간표·시수 현황, 권한)
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { doc, setDoc, getDoc, getDocs, collection } from 'firebase/firestore';
import { startServer, newPage, clearEmulator, adminDb, closeAdmin, EMU } from './helpers.js';
import * as S from '../js/schema.js';

let server, browser, base, db;
const PC = { viewport: { width: 1440, height: 900 } };
const NOW = new Date('2027-03-11T10:00:00+09:00');            // 2주(3/8~3/12) 목요일

before(async () => { ({ server, base } = await startServer()); browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); await closeAdmin(); });

beforeEach(async () => {
  await clearEmulator();
  db = await adminDb();
  const st = S.defaultSettings(2027);
  st.subjects = [{ id: 'sci', name: '과학', teacherId: 't1' }, { id: 'pe', name: '체육', teacherId: 't2' }];
  await setDoc(doc(db, 'settings/app'), st);
  await setDoc(doc(db, 'staff/t1'), { ...S.newStaff({ name: '박서윤', position: '교과(과학)', pw: '1111' }), mustChangePw: false });
  await setDoc(doc(db, 'staff/t2'), { ...S.newStaff({ name: '강민호', position: '교과(체육)', pw: '2222' }), mustChangePw: false });
  await setDoc(doc(db, 'staff/a0'), { ...S.newStaff({ name: '김교무', role: 'admin', pw: '3333' }), mustChangePw: false });
  await setDoc(doc(db, 'timetableBase/2027_sci'), { year: 2027, subjectId: 'sci', sem1: { '0-1': '3과학', '2-3': '3과학', '3-6': '5과학' }, sem2: {}, targets: { 3: 60 } });
  await setDoc(doc(db, 'timetableBase/2027_pe'), { year: 2027, subjectId: 'pe', sem1: { '3-3': '5체육', '4-3': '4체육', '0-4': '1,2체육' }, sem2: {}, targets: {} });
  await setDoc(doc(db, 'timetableWeeks/2027_pe'), { year: 2027, subjectId: 'pe', weeks: { 2: { cells: { '1-6': '6체육' }, closed: [], memo: '6체육 보강' } } });
  const ev = (id, o) => setDoc(doc(db, 'events', id), { ...S.normalizeEvent(o), createdBy: 'a0', createdByName: '김교무' });
  await ev('h', { kind: 'holiday', title: '삼일절', date: '2027-03-01', holidayType: '공휴일', time: { type: 'allDay' } });
  await ev('c', { title: '3학년 생존수영', date: '2027-03-10', time: { type: 'period', p1: 1, p2: 4 }, scope: 'grade', grades: [3], classImpact: 'drop' });
  await ev('d', { title: '4학년 안전교육', date: '2027-03-12', time: { type: 'period', p1: 3, p2: 3 }, scope: 'grade', grades: [4], classImpact: 'keep' });
});

async function openAs(name, pw, route, opts = PC) {
  const ctx = await browser.newContext({ ...opts, timezoneId: 'Asia/Seoul' });
  const { page, errors } = await newPage(ctx);
  await page.clock.setFixedTime(NOW);
  await page.goto(`${base}/index.html?emu=${EMU}#${route}`);
  await page.fill('#loginName', name); await page.fill('#loginPw', pw); await page.click('#loginBtn');
  return { ctx, page, errors };
}
const until = async (fn, ms = 5000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('시간 초과'); await new Promise(r => setTimeout(r, 100)); } };
const cell = (page, d, p) => page.locator(`.tt-cell[data-cell="${d}-${p}"]`);
const inp = (page, d, p) => page.locator(`.ig-in[data-k$="|${d}-${p}"]`);
const out = (page, d, p) => page.locator(`[data-out-cell="${d}-${p}"]`);
const audits = async () => (await getDocs(collection(db, 'auditLog'))).docs.map(d => d.data());

test('주간 보기: 수업·행사, 행사로 빠짐, 겹침, 시수, 메모, 학년 거르기, 휴일', async () => {
  const { ctx, page, errors } = await openAs('박서윤', '1111', 'timetable');
  await page.locator('.tt-grid').waitFor();
  await page.locator('[data-ccount]', { hasText: '건' }).waitFor();
  assert.equal(await page.locator('[data-title]').innerText(), '2주차 · 3/8(월) ~ 3/12(금)');
  assert.deepEqual(await cell(page, 0, 1).locator('.tt-it').allInnerTexts(), ['3과학']);
  assert.match(await cell(page, 2, 3).locator('.tt-it.drop').innerText(), /3과학/);
  assert.match(await cell(page, 1, 6).locator('.tt-it.chg').innerText(), /6체육/);
  assert.match(await cell(page, 4, 3).getAttribute('class'), /conflict/);
  assert.equal(await cell(page, 4, 3).locator('.clash').innerText(), '겹침 · 4학년');
  assert.doesNotMatch(await cell(page, 3, 3).getAttribute('class'), /conflict/);
  assert.equal(await page.locator('[data-ccount]').innerText(), '1건');
  assert.match(await page.locator('[data-conf]').innerText(), /4체육 강민호 ↔ 행사 4학년 안전교육 \(행사만\)/);
  assert.equal(await page.locator('[data-dcount]').innerText(), '1시간');
  assert.match(await page.locator('[data-drop]').innerText(), /3\/10 3교시 3과학 · 3학년 생존수영/);
  assert.deepEqual(await page.locator('.tt-hr').allInnerTexts(), ['과학\n2', '체육\n5']);       // 과학: 3/8, 3/11 / 체육: 1,2체육(2)+5체육+4체육+6체육
  assert.match(await page.locator('[data-memo]').innerText(), /체육 6체육 보강/);
  // 5학년만 보기
  await page.locator('[data-g="5"]').click();
  assert.equal(await page.locator('[data-ccount]').innerText(), '0건');
  assert.equal(await cell(page, 0, 1).locator('.tt-it').count(), 0);
  assert.deepEqual(await page.locator('.tt-hr').allInnerTexts(), ['과학\n1', '체육\n1']);
  await page.locator('[data-g="0"]').click();
  // 이전 주: 3/1 삼일절은 쉬는 날
  await page.locator('[data-nav="-1"]').click();
  await page.locator('[data-title]', { hasText: '1주차' }).waitFor();
  await page.locator('.tt-cell.off .off-txt', { hasText: '삼일절' }).waitFor();
  assert.ok(await page.locator('[data-nav="-1"]').isDisabled());
  await page.locator('[data-this]').click();
  await page.locator('[data-title]', { hasText: '2주차' }).waitFor();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('내 과목 시간표: 주별 입력 → 실제 수업·겹침 상대 미리 보기, 잘못된 칸, 저장·이력, 지우기', async () => {
  const { ctx, page, errors } = await openAs('박서윤', '1111', 'mysubject');
  await inp(page, 0, 1).waitFor();
  assert.equal(await page.locator('[data-h1]').innerText(), '내 과목 시간표');
  assert.deepEqual(await page.locator('[data-sub][aria-pressed="true"]').evaluateAll(l => l.map(b => b.dataset.sub)), ['sci']);
  assert.equal(await inp(page, 0, 1).getAttribute('placeholder'), '3과학');
  assert.equal(await page.locator('[data-partner]').innerText().then(t => t.includes('겹치는 곳이 없어요')), true);
  // 5과학을 목 6교시 → 3교시로 (5체육과 겹침)
  await inp(page, 3, 3).fill('5과학');
  await inp(page, 3, 6).fill('x');
  assert.match(await inp(page, 3, 3).getAttribute('class'), /chg/);
  assert.match(await out(page, 3, 3).getAttribute('class'), /conflict/);
  assert.equal(await out(page, 3, 6).innerText(), '');
  assert.match(await page.locator('[data-partner]').innerText(), /3\/11\(목\) 3교시 · 5학년\n5과학 박서윤 \(바뀜\) ↔ 5체육 강민호/);
  assert.equal(await page.locator('[data-dirty]').innerText(), '저장하지 않은 입력이 있어요');
  // 잘못된 칸은 저장 안 돼요
  await inp(page, 4, 1).fill('체육');
  assert.match(await page.locator('[data-cell-err]').innerText(), /금 1교시 "체육": 학년 숫자를 맨 앞에/);
  await page.locator('[data-save]').click();
  await page.locator('#toast', { hasText: '고칠 칸이 있어요' }).waitFor();
  await inp(page, 4, 1).fill('');
  assert.ok(await page.locator('[data-cell-err]').isHidden());
  // 월 휴업 + 메모 → 저장
  await page.locator('[data-closed$="|0"]').check();
  assert.match(await out(page, 0, 1).locator('.tt-it').getAttribute('class'), /closed/);
  await page.fill('textarea[data-memo]', '과학실 점검');
  await page.locator('[data-save]').click();
  await page.locator('#toast', { hasText: '저장했어요.' }).waitFor();
  const w = await until(async () => (await getDoc(doc(db, 'timetableWeeks/2027_sci'))).data());
  assert.deepEqual(w.weeks['2'], { cells: { '3-3': '5과학', '3-6': 'x' }, closed: [0], memo: '과학실 점검' });
  assert.equal(w.updatedByName, '박서윤');
  const a = await until(async () => (await audits()).find(x => x.col === 'timetableWeeks'));
  assert.equal(a.summary, '과학 시간표 2주(3/8~3/12) 바뀐 칸 2개 · 휴업 월 · 메모');
  assert.equal(await page.locator('[data-dirty]').innerText(), '');
  // 주간 보기에도 바로
  await page.goto(`${base}/index.html?emu=${EMU}#timetable`);
  await page.locator('[data-ccount]', { hasText: '2건' }).waitFor();
  assert.match(await page.locator('[data-memo]').innerText(), /과학 과학실 점검/);
  // 다시 와서 모두 지우면 그 주 입력이 없어져요
  await page.goto(`${base}/index.html?emu=${EMU}#mysubject`);
  await inp(page, 3, 3).waitFor();
  assert.equal(await inp(page, 3, 3).inputValue(), '5과학');
  await inp(page, 3, 3).fill(''); await inp(page, 3, 6).fill('');
  await page.locator('[data-closed$="|0"]').uncheck();
  await page.fill('textarea[data-memo]', '');
  await page.locator('[data-save]').click();
  await until(async () => !(await getDoc(doc(db, 'timetableWeeks/2027_sci'))).data().weeks['2']);
  await until(async () => (await audits()).some(x => x.summary === '과학 시간표 2주(3/8~3/12) 입력 지움'));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('내 과목 시간표: 저장 안 하고 다른 주로 가면 물어봐요, 기초시간표·목표 시수·시수 현황', async () => {
  const { ctx, page, errors } = await openAs('박서윤', '1111', 'mysubject');
  await inp(page, 0, 1).waitFor();
  await page.locator('.hours-tbl').waitFor();
  // 시수 현황: 3과학 오늘까지 = 3/3, 3/8 (3/1 삼일절, 3/10 생존수영 빠짐), 3/11은 5과학
  const row3 = page.locator('.hours-tbl tbody tr', { hasText: '3과학' });
  assert.deepEqual((await row3.locator('td').allInnerTexts()).slice(0, 2), ['60', '2']);
  assert.equal(await page.locator('.hours-tbl tbody tr', { hasText: '5과학' }).locator('.st').innerText(), '목표 없음');
  await inp(page, 1, 1).fill('4과학');
  await page.locator('[data-nav="1"]').click();
  await page.locator('[data-ask]').waitFor();
  await page.locator('[data-ask] button', { hasText: '돌아가기' }).click();
  assert.equal(await page.locator('[data-title]').innerText(), '2주차 · 3/8(월) ~ 3/12(금)');
  assert.equal(await inp(page, 1, 1).inputValue(), '4과학');
  await page.locator('[data-nav="1"]').click();
  await page.locator('[data-ask] button', { hasText: '저장하지 않고 넘어가기' }).click();
  await page.locator('[data-title]', { hasText: '3주차' }).waitFor();
  assert.equal(await inp(page, 1, 1).inputValue(), '');
  // 기초시간표
  await page.locator('[data-tab="base"]').click();
  await page.locator('.ig-in[data-k$="|sem1:0-1"]').waitFor();
  assert.equal(await page.locator('.ig-in[data-k$="|sem1:0-1"]').inputValue(), '3과학');
  await page.locator('.ig-in[data-k$="|sem1:1-2"]').fill('x');
  assert.match(await page.locator('[data-cell-err]').innerText(), /기초시간표에는 'x'를 쓰지 않아요/);
  await page.locator('.ig-in[data-k$="|sem1:1-2"]').fill('1,2과학');
  assert.equal(await page.locator('[data-count]').innerText(), '주당 1학년 1시간 · 2학년 1시간 · 3학년 2시간 · 5학년 1시간');
  await page.fill('[data-target$="|5"]', '34');
  await page.locator('[data-sem="sem2"]').click();
  await page.locator('[data-copy]').click();
  assert.equal(await page.locator('.ig-in[data-k$="|sem2:1-2"]').inputValue(), '1,2과학');
  await page.locator('[data-save]').click();
  await page.locator('#toast', { hasText: '저장했어요.' }).waitFor();
  const b = await until(async () => { const x = (await getDoc(doc(db, 'timetableBase/2027_sci'))).data(); return x.targets['5'] ? x : null; });
  assert.deepEqual(b.sem1, { '0-1': '3과학', '1-2': '1,2과학', '2-3': '3과학', '3-6': '5과학' });
  assert.deepEqual(b.sem2, b.sem1);
  assert.deepEqual(b.targets, { 3: 60, 5: 34 });
  const a = await until(async () => (await audits()).find(x => x.col === 'timetableBase'));
  assert.equal(a.summary, '과학 기초시간표 수정 (1학기 기초시간표·2학기 기초시간표·목표 시수)');
  await page.locator('.hours-tbl tbody tr', { hasText: '1과학' }).waitFor();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('권한: 다른 과목은 보기만, 관리자는 모든 과목 고치기, 휴대폰 화면', async () => {
  let { ctx, page, errors } = await openAs('강민호', '2222', 'mysubject');
  await inp(page, 0, 1).waitFor();
  assert.equal(await page.locator('[data-sub="pe"]').getAttribute('aria-pressed'), 'true');
  assert.ok(await page.locator('[data-save]').isVisible());
  // 과학도 함께 고르면: 체육은 고치고 과학은 보기만
  await page.locator('[data-sub="sci"]').click();
  await page.locator('[data-ro]', { hasText: '보기만 할 수 있어요: 과학' }).waitFor();
  assert.ok(await page.locator('.ig-in[data-k="sci|0-1"]').isDisabled());
  assert.ok(!(await page.locator('.ig-in[data-k="pe|0-1"]').isDisabled()));
  assert.ok(await page.locator('[data-save]').isVisible());
  // 체육을 빼면 과학만 → 저장 단추 없음
  await page.locator('[data-sub="pe"]').click();
  await page.locator('.ig-in[data-k="pe|0-1"]').waitFor({ state: 'detached' });
  assert.ok(await page.locator('[data-save]').isHidden());
  assert.deepEqual(errors, []);
  await ctx.close();
  ({ ctx, page, errors } = await openAs('김교무', '3333', 'mysubject'));
  await inp(page, 0, 1).waitFor();
  assert.ok(!(await inp(page, 0, 1).isDisabled()));
  assert.ok(await page.locator('[data-ro]').isHidden());
  await ctx.close();
  ({ ctx, page, errors } = await openAs('박서윤', '1111', 'timetable', devices['iPhone 13']));
  await page.locator('.tt-grid').waitFor();
  assert.ok(await page.locator('[data-mine-link]').isVisible());
  await page.locator('[data-mine-link]').click();
  await inp(page, 0, 1).waitFor();
  const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert.ok(w[0] <= w[1], `옆으로 넘치지 않아요 ${w}`);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('수업 장소: 과목 기본 특별실·칸의 @장소 → 특별실 활용에 들어가고 겹침 표시', async () => {
  await setDoc(doc(db, 'rooms/lab'), { name: '과학실', location: '', periods: [1, 2, 3, 4, 5, 6, 7, 8], active: true, order: 1 });
  await setDoc(doc(db, 'rooms/hall'), { name: '강당', location: '', periods: [1, 2, 3, 4, 5, 6, 7, 8], active: true, order: 2 });
  await setDoc(doc(db, 'roomBookings/b1'), { roomId: 'lab', roomName: '과학실', date: '2027-03-08', p1: 1, p2: 1, title: '실험 연수', grades: [], eventId: null, createdBy: 'a0', createdByName: '김교무' });
  const { ctx, page, errors } = await openAs('박서윤', '1111', 'mysubject');
  await page.locator('[data-tab="base"]').click();
  await page.locator('select[data-room]').selectOption('lab');
  await page.locator('.ig-in[data-k$="|sem1:2-3"]').fill('3과학@없는곳');
  await page.locator('[data-cell-err]', { hasText: '특별실 목록에 없어요' }).waitFor();
  await page.locator('.ig-in[data-k$="|sem1:2-3"]').fill('3과학@강당');
  await page.locator('[data-save]').click();
  await page.locator('#toast', { hasText: '저장했어요.' }).waitFor();
  const b = (await getDoc(doc(db, 'timetableBase/2027_sci'))).data();
  assert.equal(b.roomId, 'lab');
  assert.ok((await audits()).some(a => /수업 장소/.test(a.summary)));
  // 주간 보기: 장소 표시 + 과학실 겹침
  await page.goto(page.url().replace('#mysubject', '#timetable'));
  await page.locator('[data-ccount]', { hasText: '건' }).waitFor();
  assert.match(await cell(page, 0, 1).innerText(), /3과학\s*과학실/);
  assert.match(await page.locator('[data-conf]').innerText(), /과학실 특별실 겹침[\s\S]*실험 연수 ↔ 3과학 수업/);
  // 특별실 활용: 3/8 과학실 1교시에 수업과 예약, 3/10 3교시 강당은 행사로 빠져서 없음
  await page.goto(page.url().replace('#timetable', '#rooms'));
  for (let i = 0; i < 3; i++) await page.locator('[data-nav="-1"]').click();       // 3/11 → 3/8
  await page.locator('[data-title]', { hasText: '8' }).waitFor();
  const c = page.locator('.rg-cell[data-room="lab"][data-p="1"]');
  await c.locator('.bk-lesson .t', { hasText: '3과학 수업' }).waitFor();
  assert.deepEqual((await c.locator('.bk .t').allInnerTexts()).sort(), ['3과학 수업', '실험 연수']);
  await c.locator('.bk-lesson').click();
  await page.locator('[data-ask]', { hasText: '시간표에서 온 수업이에요' }).waitFor();
  assert.deepEqual(errors, []);
  await ctx.close();
});
