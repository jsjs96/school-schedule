// gas/Code.gs 시험: 구글 문서·스크립트 속성·Firestore REST를 흉내 내서 Node에서 돌려요 (node --test gas.test.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';

const CODE = fs.readFileSync(new URL('../gas/Code.gs', import.meta.url), 'utf8');

/* ---------- 가짜 구글 문서 ---------- */
const cell = (t) => ({ t, getText() { return this.t; }, setText(x) { this.t = x; } });
const table = (rows) => {
  const R = rows.map(r => r.map(cell));
  return { R, getNumRows: () => R.length, getRow: (i) => ({ getNumCells: () => R[i].length, getCell: (c) => R[i][c] }) };
};
const tab = (title, tables) => ({ getTitle: () => title, asDocumentTab: () => ({ getBody: () => ({ getTables: () => tables }) }), getChildTabs: () => [] });
const docOf = (tabs) => ({ getTabs: () => tabs });

function load(docs, fetched = []) {
  const store = new Map();
  const ctx = {
    console,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (store.has(k) ? store.get(k) : null), setProperty: (k, v) => store.set(k, String(v)), deleteProperty: (k) => store.delete(k)
    }) },
    DocumentApp: { openById: (id) => { if (!docs[id]) throw new Error('없음'); return docs[id]; } },
    Utilities: { computeDigest: (_a, s) => crypto.createHash('md5').update(s).digest(), base64Encode: (b) => Buffer.from(b).toString('base64'), DigestAlgorithm: {}, Charset: {} },
    UrlFetchApp: { fetch: (url, opt) => { fetched.push({ url, body: JSON.parse(opt.payload) }); return { getResponseCode: () => 200, getContentText: () => '{}' }; } },
    Logger: { log() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { createTextOutput: (s) => ({ s, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
    ScriptApp: { getProjectTriggers: () => [] }
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  return { g: ctx, store };
}
const post = (g, body) => JSON.parse(g.doPost({ postData: { contents: JSON.stringify(body) } }).s);

function sampleDocs() {
  // 3월 주간계획: 5주 탭에 3/31(수)가 빠지고 4/1(수)·4/2(목)·4/3(금)로 밀려 있어요 (실제 문서 오류와 같은 모양)
  const w1 = table([['월/일', '주요 교육 활동', '근무상황'], ['3/1(월)', '*삼일절', ''], ['3/2(화)', '입학식', ''], ['3/3(수)', '', ''], ['3/4(목)', '', ''], ['3/5(금)', '', '']]);
  const w5 = table([['월/일', '주 요 교 육 활 동', '근 무 상 황'], ['3/29(월)', '', ''], ['3/30(화)', '', ''], ['4/1(수)', '', ''], ['4/2(목)', '', ''], ['4/3(금)', '', '']]);
  const april = table([['월/일', '주요 교육 활동', '근무상황'], ['4/5(월)', '', ''], ['4/6(화)', '', '']]);
  const m3 = table([['일', '요일', '주 요 행 사', '담당'], ['1', '월', '*삼일절', ''], ['2', '화', '입학식', '교무부'], ['3', '수', '', ''], ['4', '목', '', '']]);
  return {
    W3: docOf([tab('3월 1주', [w1]), tab('3월 5주', [w5])]),
    W4: docOf([tab('4월 1주', [april])]),
    M: docOf([tab('3월', [m3]), tab('표지', [])]),
    tables: { w1, w5, april, m3 }
  };
}
const CFG = { year: 2027, weeklyDocIds: { 3: 'W3', 4: 'W4' }, monthlyDocId: 'M', projectId: 'demo-p', apiKey: 'k' };

test('GAS 도우미: 칸 합치기·줄 비교·날짜 칸 읽기', () => {
  const { g } = load({});
  assert.deepEqual([...g.mergeCell('*삼일절\n옛 앱 줄\n사람 줄', ['옛 앱 줄'], ['새 앱 줄'], false)], ['*삼일절', '새 앱 줄', '사람 줄']);
  assert.deepEqual([...g.mergeCell('*삼일절\n옛 앱 줄\n사람 줄', ['옛 앱 줄'], ['새 앱 줄'], true)], ['*삼일절', '새 앱 줄']);
  assert.deepEqual([...g.mergeCell('새 앱 줄', ['새 앱 줄'], ['새 앱 줄'], false)], ['새 앱 줄']);
  const d = g.lineDiff(['09:00 입학식', '학부모 총회'], ['*삼일절', '학부모  총회', '체험학습']);
  assert.deepEqual([...d.added], ['체험학습']);
  assert.deepEqual([...d.removed], ['09:00 입학식']);
  assert.deepEqual({ ...g.parseWeekLabel(' 3/ 2 (화) ') }, { m: 3, d: 2, wd: '화' });
  assert.equal(g.parseWeekLabel('월/일'), null);
  assert.deepEqual([...g.checkWeeklyLabels(['3/29(월)', '3/30(화)', '4/1(수)', '4/2(목)', '4/3(금)'], 2027)],
    ['3/31(수) 칸이 없어요.', '4/1(수): 4/1은(는) 목요일이에요.', '4/2(목): 4/2은(는) 금요일이에요.', '4/3(금): 4/3은(는) 토요일이에요.']);
  assert.deepEqual([...g.checkWeeklyLabels(['3/29(월)', '3/30(화)', '3/31(수)', '4/1(목)', '4/2(금)'], 2027)], []);
  assert.deepEqual([...g.checkWeeklyLabels(['2/28(월)', '2/29(화)'], 2027)], []);          // 2028년 2월은 29일까지
  // 2월 마지막 주 탭의 3월 날짜는 다음 해(2028) 3월이에요
  assert.deepEqual([...g.checkWeeklyLabels(['2/28(월)', '2/29(화)', '3/1(수)', '3/2(목)', '3/3(금)'], 2027)], []);
  assert.equal(g.weekLabelYmd(2027, { m: 3, d: 2 }, '2028-02-29'), '2028-03-02');
  assert.equal(g.weekLabelYmd(2027, { m: 3, d: 2 }, null), '2027-03-02');
  assert.equal(g.weekLabelYmd(2027, { m: 4, d: 1 }, '2027-03-31'), '2027-04-01');
  assert.deepEqual([...g.checkMonthlyRows([{ day: '1', wd: '월' }, { day: '2', wd: '수' }, { day: '4', wd: '목' }], 3, 2027)].slice(0, 2), ['3/2(수): 화요일이에요.', '3/3(수) 줄이 없어요.']);
});

test('GAS 쓰기: 날짜 칸을 찾아 다시 써요 (공휴일·사람 줄은 남기고, 다음 달 날짜는 앞 달 문서에서도)', () => {
  const docs = sampleDocs();
  const { g, store } = load(docs);
  let r = post(g, { action: 'write', config: CFG, days: [
    { date: '2027-03-01', weekly: { on: true, act: ['10:00 개학 준비'], duty: [] }, monthly: { on: true, event: ['개학 준비'], owner: ['교무부'] } },
    { date: '2027-03-02', weekly: { on: true, act: ['09:00~09:40(1교시) 입학식(강당)'], duty: ['박서윤 출장(교육청)'] }, monthly: { on: false } },
    { date: '2027-04-02', weekly: { on: true, act: ['학부모 총회'], duty: [] }, monthly: { on: false } },
    { date: '2027-03-31', weekly: { on: true, act: ['진단평가'], duty: [] }, monthly: { on: false } }
  ] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.results['2027-03-01'], { weekly: 'done', monthly: 'done' });
  assert.deepEqual(r.results['2027-03-31'], { weekly: 'notfound', monthly: 'skip' });   // 문서에 3/31 칸이 없어요
  const { w1, w5, m3 } = docs.tables;
  assert.equal(w1.R[1][1].t, '*삼일절\n10:00 개학 준비');
  assert.equal(w1.R[2][1].t, '09:00~09:40(1교시) 입학식(강당)\n입학식');                // 사람이 쓴 "입학식"은 남아요
  assert.equal(w1.R[2][2].t, '박서윤 출장(교육청)');
  assert.equal(w5.R[4][1].t, '학부모 총회');                                           // "4/2(목)" 칸 (3월 문서 5주 탭)
  assert.equal(m3.R[1][2].t, '*삼일절\n개학 준비');
  assert.equal(m3.R[1][3].t, '교무부');
  assert.equal(store.get('app|weekly.act|2027-03-02'), JSON.stringify(['09:00~09:40(1교시) 입학식(강당)']));
  // 일정을 지우면 앱 줄만 빠져요
  r = post(g, { action: 'write', days: [{ date: '2027-03-01', weekly: { on: true, act: [], duty: [] }, monthly: { on: true, event: [], owner: [] } }] });
  assert.equal(w1.R[1][1].t, '*삼일절');
  assert.equal(m3.R[1][3].t, '');
  // clean: 반영을 끝낸 날은 사람 줄도 정리
  post(g, { action: 'write', clean: true, days: [{ date: '2027-03-02', weekly: { on: true, act: ['09:00~09:40(1교시) 입학식(강당)'], duty: [] }, monthly: { on: false } }] });
  assert.equal(w1.R[2][1].t, '09:00~09:40(1교시) 입학식(강당)');
});

/* 문단·서식까지 흉내 내는 가짜 칸 (진짜 구글 문서처럼 줄마다 문단, 색은 문단에 붙어 있어요) */
function pcell(lines, colors = {}) {
  const c = { paras: [] };
  const para = (text, color = null) => {
    const p = { text, color, font: null, size: null, bold: null, getType: () => 'PARAGRAPH', getText: () => p.text, setText: (t) => { p.text = t; },
      removeFromParent: () => { c.paras.splice(c.paras.indexOf(p), 1); },
      getAlignment: () => null, getLineSpacing: () => 1, setAlignment(x) { if (x == null) throw new Error('null'); }, setLineSpacing() {} };   // 진짜 문서처럼 정렬이 null일 수 있어요
    const t = { getText: () => p.text, getFontFamily: () => 'Dotum', getFontSize: () => 12,
      setForegroundColor: (x) => { p.color = x; return t; }, setBold: (x) => { p.bold = x; return t; }, setItalic: () => t, setUnderline: () => t, setStrikethrough: () => t,
      setFontFamily: (x) => { p.font = x; return t; }, setFontSize: (x) => { p.size = x; return t; } };
    p.editAsText = () => t;
    return p;
  };
  c.paras = lines.map(l => para(l, colors[l] || null));
  Object.assign(c, {
    getNumChildren: () => c.paras.length, getChild: (i) => c.paras[i], getChildIndex: (p) => c.paras.indexOf(p),
    insertParagraph: (i, text) => { const p = para(text); c.paras.splice(i, 0, p); return p; },
    getText: () => c.paras.map(p => p.text).join('\n'), editAsText: () => c.paras[0].editAsText()
  });
  return c;
}

test('GAS 쓰기 (새 형식): 휴일 이름 줄·사람 줄과 그 서식은 남기고, 앱 줄만 바꿔요', () => {
  const act = pcell(['*성탄절', '*사람이 쓴 행사', ''], { '*성탄절': 'red' });
  const duty = pcell(['']);
  const dateCell = pcell(['12/25', '(금)']);
  const rowCells = [dateCell, act, duty];
  const w = { R: [[pcell(['월/일']), pcell(['주요 교육 활동']), pcell(['근무상황'])], rowCells] };
  const tbl = { getNumRows: () => w.R.length, getRow: (i) => ({ getNumCells: () => w.R[i].length, getCell: (c) => w.R[i][c] }) };
  const docs = { W12: docOf([tab('12월 4주', [tbl])]) };
  const { g } = load(docs);
  g.DocumentApp.ElementType = { PARAGRAPH: 'PARAGRAPH', LIST_ITEM: 'LIST_ITEM' };
  const cfg = { ...CFG, weeklyDocIds: { 12: 'W12' }, holidays: { '2027-12-25': ['성탄절'] } };
  let r = post(g, { action: 'write', config: cfg, days: [{ date: '2027-12-25', holidays: ['성탄절'],
    weekly: { on: true, act: ['*특수학급 놀이체육', ' -3~4교시, 특수교육대상학생, 봉강관'], duty: ['*교감, 김공선(14:00~16:40, 황금초)'] }, monthly: { on: false } }] });
  assert.deepEqual(r.results['2027-12-25'], { weekly: 'done', monthly: 'skip' });
  assert.deepEqual(act.paras.map(p => p.text), ['*성탄절', '*특수학급 놀이체육', ' -3~4교시, 특수교육대상학생, 봉강관', '*사람이 쓴 행사', '']);
  assert.equal(act.paras[0].color, 'red');                                   // 공휴일 빨간 글씨는 그대로
  assert.deepEqual([act.paras[1].color, act.paras[1].font, act.paras[1].size, act.paras[1].bold], ['#000000', 'Dotum', 12, false]);
  assert.deepEqual(duty.paras.map(p => p.text), ['*교감, 김공선(14:00~16:40, 황금초)', '']);
  // 고치면 앱 줄만 바뀌어요
  post(g, { action: 'write', days: [{ date: '2027-12-25', holidays: ['성탄절'], weekly: { on: true, act: ['*특수학급 놀이체육', ' -5교시, 특수교육대상학생, 봉강관'], duty: [] }, monthly: { on: false } }] });
  assert.deepEqual(act.paras.map(p => p.text), ['*성탄절', '*특수학급 놀이체육', ' -5교시, 특수교육대상학생, 봉강관', '*사람이 쓴 행사', '']);
  assert.deepEqual(duty.paras.map(p => p.text), ['']);                       // 마지막 문단은 비워 둬요
  // clean: 사람 줄은 지우고, 휴일 줄과 " -"가 없는 *줄(앱에 없는 공휴일일 수 있어요)은 남겨요
  act.insertParagraph(4, '*체험학습'); act.insertParagraph(5, ' -6학년');
  post(g, { action: 'write', clean: true, days: [{ date: '2027-12-25', holidays: ['성탄절'], weekly: { on: true, act: [], duty: [] }, monthly: { on: false } }] });
  assert.deepEqual(act.paras.map(p => p.text), ['*성탄절', '*사람이 쓴 행사', '']);
  // 10분 읽기: 휴일 줄은 바뀐 것이 아니에요. 사람이 고친 앱 줄만 알려요
  const fetched = [];
  const L = load(docs, fetched); L.g.DocumentApp.ElementType = g.DocumentApp.ElementType;
  post(L.g, { action: 'write', config: cfg, days: [{ date: '2027-12-25', holidays: ['성탄절'], weekly: { on: true, act: ['*놀이체육', ' -3~4교시'], duty: [] }, monthly: { on: false } }] });
  assert.equal(post(L.g, { action: 'scan' }).found, 1);                    // 사람이 쓴 줄이 있어서 한 번 알려요 (휴일 줄 때문은 아니에요)
  assert.equal(post(L.g, { action: 'scan' }).found, 0);
  act.paras.find(p => p.text === ' -3~4교시').text = ' -3~5교시';
  assert.equal(post(L.g, { action: 'scan' }).found, 1);
  const body = fetched.filter(f => f.url.includes('weekly_act_2027-12-25')).pop().body.fields;
  assert.deepEqual(body.docLines.arrayValue.values.map(v => v.stringValue), ['*놀이체육', '-3~5교시', '*사람이 쓴 행사']);
  assert.deepEqual(body.holidays.arrayValue.values.map(v => v.stringValue), ['성탄절']);
});

test('GAS 바뀐 것 찾기: 앱이 쓴 칸과 다르면 docChanges에, 처음 본 칸은 지문만, 같은 내용은 한 번만', () => {
  const docs = sampleDocs();
  const fetched = [];
  const { g } = load(docs, fetched);
  post(g, { action: 'write', config: CFG, days: [{ date: '2027-03-03', weekly: { on: true, act: ['진단평가'], duty: [] }, monthly: { on: false } }] });
  assert.equal(post(g, { action: 'scan' }).found, 0);              // 처음: 다른 칸은 지문만 남겨요
  const { w1, m3 } = docs.tables;
  w1.R[3][1].t = '진단평가(6학년)\n과학의 날';                    // 사람이 고침
  m3.R[3][2].t = '현장체험학습';                                   // 앱이 쓴 적 없는 칸에 새로 넣음
  assert.equal(post(g, { action: 'scan' }).found, 2);
  const a = fetched.find(f => f.url.includes('weekly_act_2027-03-03'));
  assert.match(a.url, /projects\/demo-p\/databases\/\(default\)\/documents\/docChanges\/weekly_act_2027-03-03\?key=k/);
  assert.deepEqual(a.body.fields.appLines.arrayValue.values.map(v => v.stringValue), ['진단평가']);
  assert.deepEqual(a.body.fields.docLines.arrayValue.values.map(v => v.stringValue), ['진단평가(6학년)', '과학의 날']);
  assert.equal(a.body.fields.status.stringValue, 'new');
  const b = fetched.find(f => f.url.includes('monthly_event_2027-03-03'));
  assert.equal(b.body.fields.fromApp.booleanValue, false);
  assert.equal(post(g, { action: 'scan' }).found, 0);              // 이미 알린 건 다시 안 올려요
  w1.R[3][1].t = '진단평가';                                       // 사람이 되돌림 → 알릴 것 없음
  assert.equal(post(g, { action: 'scan' }).found, 0);
});

test('GAS 문서 검사: 3월 5주 탭의 빠진 3/31, 틀린 요일', () => {
  const { g } = load(sampleDocs());
  const r = post(g, { action: 'check', config: CFG });
  assert.equal(r.ok, true);
  const t = r.issues.map(i => `${i.doc}|${i.tab}|${i.text}`);
  assert.ok(t.includes('3월 주간계획|3월 5주|3/31(수) 칸이 없어요.'), t.join('\n'));
  assert.ok(t.includes('3월 주간계획|3월 5주|4/1(수): 4/1은(는) 목요일이에요.'));
  assert.ok(t.some(x => x.startsWith('월간계획|3월|3/5(금) 줄이 없어요.')));
  assert.ok(!t.some(x => x.includes('3월 1주')));
  const bad = load({}).g;
  const r2 = post(bad, { action: 'check', config: { ...CFG, weeklyDocIds: { 3: 'NONE' }, monthlyDocId: '' } });
  assert.deepEqual(r2.issues.map(i => i.text), ['문서를 열 수 없어요. 문서 ID와 공유 권한을 확인해 주세요.']);
  assert.match(post(bad, { action: 'what' }).error, /모르는 요청/);
});
