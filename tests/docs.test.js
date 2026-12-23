// 8단계 시험: 구글 문서 연동 (앱스 스크립트는 가짜 주소로 흉내 내요)
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { doc, setDoc, getDoc, getDocs, collection } from 'firebase/firestore';
import { startServer, newPage, clearEmulator, adminDb, closeAdmin, EMU } from './helpers.js';
import * as S from '../js/schema.js';

let server, browser, base, db;
const PC = { viewport: { width: 1440, height: 900 } };
const NOW = new Date('2027-03-09T10:00:00+09:00');
const GAS = 'https://script.google.com/macros/s/TEST/exec';
const DOC1 = 'A'.repeat(30), DOC3 = 'B'.repeat(30);

before(async () => { ({ server, base } = await startServer()); browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); await closeAdmin(); });

beforeEach(async () => {
  await clearEmulator();
  db = await adminDb();
  await setDoc(doc(db, 'settings/app'), S.defaultSettings(2027));
  await setDoc(doc(db, 'settings/docs'), { ...S.defaultDocSettings(), gasUrl: GAS, weeklyDocIds: { 3: DOC3 } });
  await setDoc(doc(db, 'staff/u1'), { ...S.newStaff({ name: '한결', dept: '교무부', pw: '1111' }), mustChangePw: false });
  await setDoc(doc(db, 'staff/e1'), { ...S.newStaff({ name: '김교무', role: 'admin', pw: '3333' }), mustChangePw: false });
  await setDoc(doc(db, 'rooms/hall'), { name: '강당', location: '', periods: [1, 2, 3, 4, 5, 6, 7, 8], active: true, order: 1 });
  const ev = (id, o) => setDoc(doc(db, 'events', id), { ...S.normalizeEvent(o), createdBy: 'e1', createdByName: '김교무' });
  await ev('h', { kind: 'holiday', title: '임시공휴일', date: '2027-03-10', holidayType: '공휴일', time: { type: 'allDay' } });
  await ev('a', { title: '교직원 협의회', date: '2027-03-09', time: { type: 'period', p1: 7, p2: 7 }, docSync: { weekly: true, monthly: false } });
});

/* 가짜 앱스 스크립트: 받은 요청을 모아 두고, answer(req)로 답해요 */
async function openAs(name, pw, route, answer) {
  const ctx = await browser.newContext({ ...PC, timezoneId: 'Asia/Seoul' });
  const { page, errors } = await newPage(ctx);
  const calls = [];
  await ctx.route('https://script.google.com/**', async (r) => {
    const req = JSON.parse(r.request().postData() || '{}');
    calls.push(req);
    const body = answer ? answer(req) : defaultAnswer(req);
    await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  });
  await page.clock.setFixedTime(NOW);
  await page.goto(`${base}/index.html?emu=${EMU}#${route}`);
  await page.fill('#loginName', name); await page.fill('#loginPw', pw); await page.click('#loginBtn');
  return { ctx, page, errors, calls };
}
function defaultAnswer(req) {
  if (req.action === 'write') return { ok: true, results: Object.fromEntries(req.days.map(d => [d.date, { weekly: 'done', monthly: 'nodoc' }])) };
  if (req.action === 'check') return { ok: true, issues: [{ doc: '3월 주간', tab: '3월 5주', text: '3/31(수) 칸이 없어요' }] };
  if (req.action === 'scan') return { ok: true, found: 2 };
  return { ok: true, triggers: 1 };
}
const until = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('시간 초과'); await new Promise(r => setTimeout(r, 100)); } };
const sheet = (page) => page.locator('.sheet');
const audits = async () => (await getDocs(collection(db, 'auditLog'))).docs.map(d => d.data());

test('일정 저장 → 앱스 스크립트에 그 날 칸을 보내고 반영 상태를 남겨요', async () => {
  const { ctx, page, errors, calls } = await openAs('한결', '1111', 'calendar');
  await page.locator('.cal-title').filter({ hasText: '2027년 3월' }).waitFor();
  await page.click('[data-add]');
  const f = sheet(page);
  await f.locator('input[name=title]').fill('학부모 총회');
  await f.locator('[data-p="6"]').click();
  await f.locator('[data-p="7"]').click();
  await f.locator('select[name=place]').selectOption('room:hall');
  await f.locator('[data-more]').click();
  await f.locator('input[name=docMonthly]').check();
  await f.locator('[data-save]').click();
  await f.waitFor({ state: 'detached' });
  const w = await until(() => calls.find(c => c.action === 'write'));
  assert.equal(w.clean, false);
  assert.equal(w.config.weeklyDocIds[3], DOC3);
  assert.deepEqual(w.days[0].weekly, { on: true, act: ['14:10~15:40(6~7교시) 학부모 총회(강당)', '15:00~15:40(7교시) 교직원 협의회'], duty: [] });
  assert.deepEqual(w.days[0].monthly, { on: true, event: ['14:10~15:40(6~7교시) 학부모 총회(강당)'], owner: ['교무부'] });
  // 새 일정: 주간 반영됨, 월간은 문서가 없어 실패 / 원래 일정: 주간 반영됨
  const evs = await until(async () => { const l = (await getDocs(collection(db, 'events'))).docs.map(d => d.data()); return l.every(e => e.kind === 'holiday' || e.docState) && l; });
  const neu = evs.find(e => e.title === '학부모 총회');
  assert.equal(neu.docState.weekly, 'done'); assert.equal(neu.docState.monthly, 'error');
  assert.equal(evs.find(e => e.title === '교직원 협의회').docState.weekly, 'done');
  const ls = (await getDoc(doc(db, 'settings/docs'))).data().lastSync;
  assert.equal(ls.ok, true); assert.equal(ls.label, '3/9(화)');
  await page.locator('.ev-card', { hasText: '학부모 총회' }).filter({ hasText: '주간계획 반영됨' }).waitFor();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('앱스 스크립트 오류 → 반영 실패로 남고 일정은 그대로', async () => {
  const { ctx, page, calls } = await openAs('한결', '1111', 'calendar', (req) => ({ ok: false, error: '문서를 열 수 없어요' }));
  await page.locator('.cal-title').filter({ hasText: '2027년 3월' }).waitFor();
  await page.click('[data-add]');
  await sheet(page).locator('input[name=title]').fill('독서 행사');
  await sheet(page).locator('[data-save]').click();
  await until(() => calls.length);
  const ev = await until(async () => (await getDocs(collection(db, 'events'))).docs.map(d => d.data()).find(e => e.title === '독서 행사' && e.docState));
  assert.equal(ev.docState.weekly, 'error');
  assert.match(ev.docState.error, /문서를 열 수 없어요/);
  const ls = (await getDoc(doc(db, 'settings/docs'))).data().lastSync;
  assert.equal(ls.ok, false);
  await ctx.close();
});

test('관리자 › 문서 연동: 설정 저장·연결 확인·문서 검사·다시 보내기·지금 읽기', async () => {
  const { ctx, page, errors, calls } = await openAs('김교무', '3333', 'admin');
  await page.locator('[data-tab="docs"]').click();
  const form = page.locator('[data-form]');
  await until(async () => (await form.locator('#gasUrl').inputValue()) === GAS);
  await form.locator('#monthlyDoc').fill(`https://docs.google.com/document/d/${DOC1}/edit?tab=t.0`);
  await form.locator('[name=w4]').fill('잘못된 주소');
  await form.locator('[data-save]').click();
  await form.locator('[data-err]', { hasText: '4월 주간계획 문서 주소를 알아볼 수 없어요' }).waitFor();
  await form.locator('[name=w4]').fill(DOC1);
  await form.locator('[data-save]').click();
  await page.locator('#toast', { hasText: '문서 연동 설정을 저장했어요' }).waitFor();
  const d = (await getDoc(doc(db, 'settings/docs'))).data();
  assert.equal(d.monthlyDocId, DOC1);
  assert.deepEqual(d.weeklyDocIds, { 3: DOC3, 4: DOC1 });
  assert.ok((await audits()).some(a => a.summary === '문서 연동 설정 수정 (월간계획 문서·주간계획 문서)'));
  await page.locator('[data-docs]', { hasText: '2개 연결' }).waitFor();

  await page.locator('[data-ping]').click();
  await page.locator('#toast', { hasText: '연결됐어요' }).waitFor();
  await page.locator('[data-check]').click();
  await page.locator('[data-check-out]', { hasText: '3월 5주' }).waitFor();
  assert.match(await page.locator('[data-check-out]').innerText(), /1곳[\s\S]*3\/31\(수\) 칸이 없어요/);
  await page.locator('[data-resync]').click();
  await page.locator('#toast', { hasText: '3월을 문서에 다시 썼어요' }).waitFor();
  const w = calls.filter(c => c.action === 'write').at(-1);
  assert.equal(w.days[0].date, '2027-03-01');
  assert.equal(w.days.length, 23);                     // 3월 평일 23일
  await page.locator('[data-scan]').click();
  await page.locator('#toast', { hasText: '문서에서 바뀐 것 2건' }).waitFor();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('주간 교육활동 계획: 문서 모양 표, 문서에서 바뀐 것 → 일정으로 넣기·무시·반영 끝', async () => {
  await setDoc(doc(db, 'docChanges/weekly_act_2027-03-09'), { date: '2027-03-09', docKind: 'weekly', field: 'act', appLines: ['15:00~15:40(7교시) 교직원 협의회'], docLines: ['15:00~15:40(7교시) 교직원 협의회', '13:20~14:00(5교시) 학교 폭력 예방 교육(강당)'], fromApp: true, status: 'new' });
  await setDoc(doc(db, 'docChanges/weekly_act_2027-03-11'), { date: '2027-03-11', docKind: 'weekly', field: 'act', appLines: [], docLines: ['방과후 설명회'], fromApp: false, status: 'new' });

  // 일반 선생님: 보기만
  const u = await openAs('한결', '1111', 'weekly');
  await u.page.locator('.chg').first().waitFor();
  assert.equal(await u.page.locator('[data-done]').count(), 0);
  assert.equal(await u.page.locator('[data-notice]', { hasText: '문서에서 바뀐 것' }).count(), 0);
  await u.ctx.close();

  const { ctx, page, errors, calls } = await openAs('김교무', '3333', 'calendar');
  await page.locator('[data-notice]', { hasText: '문서에서 바뀐 것 2건' }).waitFor();
  await page.locator('[data-notice] a', { hasText: '확인하기' }).click();
  await page.locator('[data-rows] tr').nth(4).waitFor();
  const rows = await page.locator('[data-rows] tr').allInnerTexts();
  assert.match(rows[1], /3\/9\(화\)[\s\S]*15:00~15:40\(7교시\) 교직원 협의회/);
  assert.match(rows[2], /3\/10\(수\)[\s\S]*\*임시공휴일/);
  assert.equal(await page.locator('[data-link] a').getAttribute('href'), S.docUrl(DOC3));
  assert.equal(await page.locator('[data-notice]', { hasText: '문서에서 바뀐 것' }).count(), 0);   // 이 화면에서는 띠를 숨겨요

  const c1 = page.locator('.chg', { hasText: '3/9(화)' });
  assert.match(await c1.innerText(), /\+ 13:20~14:00\(5교시\) 학교 폭력 예방 교육\(강당\)/);
  await c1.locator('[data-take]').click();
  const f = sheet(page);
  await f.waitFor();
  assert.equal(await f.locator('h2').innerText(), '새 일정');
  assert.equal(await f.locator('input[name=title]').inputValue(), '학교 폭력 예방 교육');
  assert.equal(await f.locator('input[name=date]').inputValue(), '2027-03-09');
  assert.equal(await f.locator('[name=p1]').inputValue(), '5');
  assert.equal(await f.locator('select[name=place]').inputValue(), 'room:hall');
  await f.locator('[data-save]').click();
  await f.waitFor({ state: 'detached' });
  await until(async () => (await getDocs(collection(db, 'events'))).docs.some(d => d.data().title === '학교 폭력 예방 교육'));

  await c1.locator('[data-done]').click();
  await page.locator('[data-ask] button', { hasText: '반영 끝' }).click();
  await until(async () => (await getDoc(doc(db, 'docChanges/weekly_act_2027-03-09'))).data().status === 'applied');
  await until(() => calls.some(c => c.action === 'write' && c.clean === true && c.days[0].date === '2027-03-09'));

  await page.locator('.chg', { hasText: '3/11(목)' }).locator('[data-ignore]').click();
  await until(async () => (await getDoc(doc(db, 'docChanges/weekly_act_2027-03-11'))).data().status === 'ignored');
  await page.locator('[data-chg]', { hasText: '새로 바뀐 것이 없어요' }).waitFor();
  const sums = (await audits()).map(a => a.summary);
  assert.ok(sums.includes('문서에서 가져옴 · 3/9(화) 주간계획 · 주요 교육 활동'));
  assert.ok(sums.includes('문서 변경 무시 · 3/11(목) 주간계획 · 주요 교육 활동'));
  assert.deepEqual(errors, []);
  await ctx.close();
});
