/**
 * 봉강초 교무일정 — 구글 문서 연동 (Google Apps Script)
 *
 * 하는 일
 *  1) 앱 → 문서: 앱에서 일정을 저장·수정·삭제하면 앱이 이 스크립트(웹 앱 주소)를 불러요.
 *     그 날짜의 칸(주간계획 "주요 교육 활동"·"근무상황", 월간계획 "주요 행사"·"담당")을 다시 써요.
 *     - 주간계획은 "*제목" + " -교시, 대상, 장소" 두 줄, 근무상황은 "*이름(시각, 장소)", 월간계획은 "*제목(교시, 대상, 장소)" 한 줄 + 담당 칸에 일정마다 이름 한 줄이에요(앱이 만들어 보내요).
 *     - 휴일 줄(앱 달력의 휴일 이름과 같은 "*삼일절")은 지우지 않아요. 줄 단위로 바꿔서 남는 줄의 서식(빨간 글씨 등)은 그대로예요.
 *     - 사람이 문서에 직접 넣은 줄도 남겨 둬요(앱이 "문서에서 바뀐 것"으로 알려 줘요).
 *  2) 문서 → 앱 (확인 후 반영): 10분마다 문서 표를 읽어서, 앱이 마지막으로 쓴 내용과 다른 칸을
 *     Firestore의 docChanges에 올려요. 앱에서 사람이 보고 "반영" 또는 "무시"를 눌러요.
 *  3) 문서 검사: 주간·월간계획 표에서 빠진 날짜, 요일이 틀린 칸을 찾아요.
 *  4) 탭 목록(tabs): 앱 달력의 "월간계획 문서" 링크가 그 달 탭으로 열리게 탭 이름과 id를 알려 줘요.
 *
 * 설치 (한 번만, 앱의 관리자 › 문서 연동 탭에도 같은 안내가 있어요)
 *  1) https://script.google.com 에서 "새 프로젝트" → 이 파일 내용을 통째로 붙여 넣고 저장해요.
 *  2) 위쪽 함수 고르는 칸에서 setup 을 골라 "실행" → 권한 허용 (문서 읽기·쓰기, 외부 연결, 트리거).
 *  3) "배포" → "새 배포" → 유형 "웹 앱" → 실행: "나", 액세스: "모든 사용자" → 배포.
 *  4) 나온 웹 앱 주소(https://script.google.com/macros/s/…/exec)를 앱의 관리자 › 문서 연동에 넣어요.
 *  코드를 고친 뒤에는 "배포 관리" → 연필 → 버전 "새 버전" → 배포 (주소는 그대로예요).
 *
 * 문서 ID·Firebase 정보는 앱이 부를 때마다 보내 줘요(이 파일에는 학교 정보를 적지 않아요).
 */

var GAS_VERSION = '13';

/* ======================= 순수 도우미 (시험 가능) ======================= */

var WD = ['일', '월', '화', '수', '목', '금', '토'];

function pad2(n) { return (n < 10 ? '0' : '') + n; }
function ymdOf(y, m, d) { return y + '-' + pad2(m) + '-' + pad2(d); }
function utc(ymd) { var p = ymd.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
function weekdayOf(ymd) { return utc(ymd).getUTCDay(); }
function addDaysYmd(ymd, n) { return new Date(utc(ymd).getTime() + n * 86400000).toISOString().slice(0, 10); }
function isRealYmd(ymd) { return /^\d{4}-\d{2}-\d{2}$/.test(ymd) && addDaysYmd(ymd, 0) === ymd; }
/* 학년도 Y의 m월 → 실제 연도 (3~12월은 Y, 1~2월은 Y+1) */
function yearForMonth(schoolYear, m) { return m >= 3 ? schoolYear : schoolYear + 1; }
/* 주간계획 날짜 칸 → 'YYYY-MM-DD'. 같은 표의 바로 앞 칸(prevYmd)보다 앞 해가 되지 않게 해요.
   2월 마지막 주 탭의 3/1~3/3은 다음 학년도(Y+1년) 3월이에요. */
function weekLabelYmd(schoolYear, p, prevYmd) {
  var y = yearForMonth(schoolYear, p.m);
  if (prevYmd && +prevYmd.slice(0, 4) > y) y = +prevYmd.slice(0, 4);
  return ymdOf(y, p.m, p.d);
}
function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ''); }

/* 칸 글자 → 줄 목록 (빈 줄 빼고, 앞뒤 공백 정리) */
function cellLines(text) {
  return String(text || '').split(/\r?\n|\r/).map(function (x) { return x.trim(); }).filter(function (x) { return x; });
}
function isStar(line) { return /^\*/.test(line); }

/* 휴일 줄인지: 그날 휴일 이름(앱 달력)과 같은 줄 ("*삼일절").
   holidays가 null이면(앱이 아직 휴일을 보내지 않음) 예전처럼 *로 시작하는 줄을 모두 휴일로 봐요. */
function isHolidayLine(line, holidays) {
  if (holidays == null) return isStar(line);
  var n = norm(line).replace(/^\*/, '');
  for (var i = 0; i < holidays.length; i++) if (norm(holidays[i]) === n) return true;
  return false;
}

/* 칸 줄마다 할 일: 'hol' 휴일(남김) / 'app' 앱이 전에 썼거나 새로 쓸 줄(다시 씀) / 'human' 사람이 넣은 줄(남김, clean이면 지움) / 'empty'
   clean일 때도 " -" 줄이 뒤따르지 않는 *줄(앱 달력에 없는 공휴일일 수 있어요)은 남겨요. */
function classifyLines(lines, oldApp, newApp, clean, holidays) {
  var known = {};
  (oldApp || []).concat(newApp || []).forEach(function (l) { known[norm(l)] = true; });
  return lines.map(function (raw, i) {
    var l = String(raw).trim();
    if (!l) return 'empty';
    if (isHolidayLine(l, holidays)) return 'hol';
    if (known[norm(l)]) return 'app';
    if (!clean) return 'human';
    var next = String(lines[i + 1] || '').trim();
    return isStar(l) && !/^-/.test(next) ? 'hol' : 'remove';
  });
}

/* 칸을 다시 쓸 때의 새 줄들: 휴일 줄 + 앱 줄 + 사람이 직접 넣은 줄.
   clean=true면 사람이 넣은 줄은 버려요 (앱에서 "반영"을 끝낸 뒤) */
function mergeCell(currentText, oldApp, newApp, clean, holidays) {
  var cur = cellLines(currentText);
  var kind = classifyLines(cur, oldApp, newApp, clean, holidays);
  var pick = function (k) { return cur.filter(function (l, i) { return kind[i] === k; }); };
  return pick('hol').concat((newApp || []).map(function (l) { return String(l).trim(); }), pick('human'));
}

/* 앱이 기억하는 줄과 지금 문서 줄 비교 (휴일 줄 빼고) → { added, removed } */
function lineDiff(appLines, docLines, holidays) {
  var a = (appLines || []).filter(function (l) { return !isHolidayLine(l, holidays); });
  var d = (docLines || []).filter(function (l) { return !isHolidayLine(l, holidays); });
  var an = a.map(norm), dn = d.map(norm);
  return {
    added: d.filter(function (l, i) { return an.indexOf(dn[i]) < 0; }),
    removed: a.filter(function (l, i) { return dn.indexOf(an[i]) < 0; })
  };
}

/* 주간계획 날짜 칸 "3/2(화)" → { m, d, wd } | null */
function parseWeekLabel(text) {
  var m = norm(text).match(/^(\d{1,2})\/(\d{1,2})(?:\(([일월화수목금토])\))?/);
  return m ? { m: +m[1], d: +m[2], wd: m[3] || '' } : null;
}

/* 표 머리에서 열 찾기: names = { key: '주요교육활동' } → { key: 열 번호 } */
function findCols(headerTexts, names) {
  var out = {};
  Object.keys(names).forEach(function (k) {
    for (var i = 0; i < headerTexts.length; i++) if (norm(headerTexts[i]).indexOf(names[k]) >= 0) { out[k] = i; break; }
  });
  return out;
}

/* 주간계획 표 하나 검사: labels = 날짜 칸 글자들(위에서 아래로) → 문제 문장 목록 */
function checkWeeklyLabels(labels, schoolYear) {
  var issues = [], prev = null;
  labels.forEach(function (t) {
    var p = parseWeekLabel(t);
    if (!p) return;
    var ymd = weekLabelYmd(schoolYear, p, prev);
    if (!isRealYmd(ymd)) { issues.push(norm(t) + ': 없는 날짜예요.'); return; }
    var real = WD[weekdayOf(ymd)];
    if (prev) {
      // 바로 앞 칸 다음 평일부터 이 칸 앞까지 빠진 평일
      var x = addDaysYmd(prev, 1), n = 0;
      while (x < ymd && n < 10) {
        var w = weekdayOf(x);
        if (w !== 0 && w !== 6) issues.push(+x.slice(5, 7) + '/' + +x.slice(8, 10) + '(' + WD[w] + ') 칸이 없어요.');
        x = addDaysYmd(x, 1); n++;
      }
      if (ymd <= prev) issues.push(norm(t) + ': 앞 칸(' + +prev.slice(5, 7) + '/' + +prev.slice(8, 10) + ')보다 앞 날짜예요.');
    }
    if (p.wd && p.wd !== real) issues.push(norm(t) + ': ' + p.m + '/' + p.d + '은(는) ' + real + '요일이에요.');
    prev = ymd;
  });
  return issues;
}

/* 월간계획 표 하나 검사: rows = [{ day: '2', wd: '화' }], month = 3 → 문제 문장 목록 */
function checkMonthlyRows(rows, month, schoolYear) {
  var issues = [], y = yearForMonth(schoolYear, month), seen = {};
  var last = +addDaysYmd(ymdOf(month === 12 ? y + 1 : y, month === 12 ? 1 : month + 1, 1), -1).slice(8, 10);
  rows.forEach(function (r) {
    var d = parseInt(norm(r.day), 10);
    if (!d) return;
    if (d > last) { issues.push(month + '/' + d + ': 없는 날짜예요.'); return; }
    seen[d] = true;
    var real = WD[weekdayOf(ymdOf(y, month, d))], wd = norm(r.wd).charAt(0);
    if (wd && wd !== real) issues.push(month + '/' + d + '(' + wd + '): ' + real + '요일이에요.');
  });
  var any = Object.keys(seen).length;
  if (any) for (var d = 1; d <= last; d++) if (!seen[d]) {
    var w = weekdayOf(ymdOf(y, month, d));
    if (w !== 0 && w !== 6) issues.push(month + '/' + d + '(' + WD[w] + ') 줄이 없어요.');
  }
  return issues;
}

/* ======================= 문서 읽기 (Apps Script) ======================= */

/* 문서의 모든 탭 (안쪽 탭까지) → [{ title, body }]. 탭 기능이 없는 옛 방식이면 본문 하나 */
function allTabs(doc) {
  var out = [];
  var walk = function (tabs) {
    tabs.forEach(function (t) {
      try { out.push({ title: t.getTitle(), id: t.getId ? t.getId() : '', body: t.asDocumentTab().getBody() }); } catch (e) { /* 문서 탭이 아님 */ }
      walk(t.getChildTabs ? t.getChildTabs() : []);
    });
  };
  if (doc.getTabs) walk(doc.getTabs());
  if (!out.length) out.push({ title: '', body: doc.getBody() });
  return out;
}

/* 앱 달력 옆에 문서를 띄울 때 그 달 탭으로 열려고: 설정에 있는 문서만 [{ title, id }] */
function docTabs(docId) {
  var cfg = config(), ids = [cfg.monthlyDocId].concat(Object.keys(cfg.weeklyDocIds || {}).map(function (k) { return cfg.weeklyDocIds[k]; }));
  if (!docId || ids.indexOf(docId) < 0) throw new Error('설정에 없는 문서예요.');
  var doc = DocumentApp.openById(docId);
  return allTabs(doc).filter(function (t) { return t.id; }).map(function (t) { return { title: t.title, id: t.id }; });
}

function rowTexts(row) { var a = []; for (var c = 0; c < row.getNumCells(); c++) a.push(row.getCell(c).getText()); return a; }

/* 주간계획 문서에서 날짜별 칸 찾기 → { 'YYYY-MM-DD': [{ act: cell, duty: cell, tab }] } */
function weeklyCells(doc, schoolYear) {
  var map = {};
  allTabs(doc).forEach(function (tab) {
    tab.body.getTables().forEach(function (tbl) {
      var head = -1, cols = {}, prev = null;
      for (var r = 0; r < tbl.getNumRows(); r++) {
        var texts = rowTexts(tbl.getRow(r));
        if (head < 0) {
          cols = findCols(texts, { act: '주요교육활동', duty: '근무상황' });
          if (cols.act != null) head = r;
          continue;
        }
        var p = parseWeekLabel(texts[0]);
        if (!p) continue;
        var ymd = weekLabelYmd(schoolYear, p, prev);
        if (isRealYmd(ymd)) prev = ymd;
        var row = tbl.getRow(r);
        (map[ymd] = map[ymd] || []).push({
          act: row.getCell(cols.act), ref: row.getCell(0),
          duty: cols.duty != null && cols.duty < row.getNumCells() ? row.getCell(cols.duty) : null,
          tab: tab.title, label: norm(texts[0])
        });
      }
    });
  });
  return map;
}

/* 월간계획 문서: 탭 제목 "3월"로 달을 찾고, "일" 열의 숫자로 줄을 찾아요 → { 'YYYY-MM-DD': [{ event, owner, tab }] } */
function monthlyCells(doc, schoolYear) {
  var map = {};
  allTabs(doc).forEach(function (tab) {
    var mm = norm(tab.title).match(/^(\d{1,2})월/);
    if (!mm) return;
    var month = +mm[1], y = yearForMonth(schoolYear, month);
    tab.body.getTables().forEach(function (tbl) {
      var head = -1, cols = {};
      for (var r = 0; r < tbl.getNumRows(); r++) {
        var texts = rowTexts(tbl.getRow(r));
        if (head < 0) {
          cols = findCols(texts, { event: '주요행사', owner: '담당' });
          if (cols.event != null) head = r;
          continue;
        }
        var d = parseInt(norm(texts[0]), 10);
        if (!d || d > 31) continue;
        var ymd = ymdOf(y, month, d);
        if (!isRealYmd(ymd)) continue;
        var row = tbl.getRow(r);
        (map[ymd] = map[ymd] || []).push({
          event: row.getCell(cols.event), ref: row.getCell(0),
          owner: cols.owner != null && cols.owner < row.getNumCells() ? row.getCell(cols.owner) : null,
          tab: tab.title, wd: texts[1] || ''
        });
      }
    });
  });
  return map;
}

/* ======================= 저장해 두는 값 (스크립트 속성) ======================= */
/* app|칸 = 앱이 마지막으로 쓴 줄(JSON), base|칸 = 앱이 쓰기 전 문서 내용의 지문, rep|칸 = 마지막으로 알린 문서 줄(JSON)
   칸 = weekly.act|2027-03-09 같은 이름 */

function props() { return PropertiesService.getScriptProperties(); }
function getJson(key) { var v = props().getProperty(key); try { return v ? JSON.parse(v) : null; } catch (e) { return null; } }
function setJson(key, v) { if (v == null) props().deleteProperty(key); else props().setProperty(key, JSON.stringify(v)); }
function digest(lines) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, lines.join('\n'), Utilities.Charset.UTF_8);
  return Utilities.base64Encode(b);
}

function saveConfig(cfg) {
  if (!cfg) return;
  props().setProperty('config', JSON.stringify(cfg));
}
function config() { return getJson('config') || {}; }

/* ======================= 웹 앱 ======================= */

function doGet() { return json({ ok: true, version: GAS_VERSION, name: '봉강초 교무일정 문서 연동' }); }

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var req = JSON.parse(e.postData.contents || '{}');
    if (req.config) saveConfig(req.config);
    if (req.action === 'ping') return json({ ok: true, version: GAS_VERSION, triggers: ScriptApp.getProjectTriggers().length });
    if (req.action === 'write') return json({ ok: true, version: GAS_VERSION, results: writeDays(req.days || [], !!req.clean) });
    if (req.action === 'check') return json({ ok: true, version: GAS_VERSION, issues: checkDocs() });
    if (req.action === 'tabs') return json({ ok: true, version: GAS_VERSION, tabs: docTabs(req.docId) });
    if (req.action === 'scan') return json({ ok: true, version: GAS_VERSION, found: scanChanges() });
    return json({ ok: false, error: '모르는 요청이에요: ' + req.action });
  } catch (err) {
    return json({ ok: false, error: String(err && err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (x) { /* 없음 */ }
  }
}

function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* 한 번만 실행: 권한 허용 + 10분마다 문서 읽기 트리거 */
function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'scanChanges') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('scanChanges').timeBased().everyMinutes(10).create();
  Logger.log('준비 끝: 10분마다 문서를 읽어요.');
}

/* 문서 열기 (한 번 부를 때 같은 문서는 한 번만) */
function opener() {
  var cache = {};
  return function (id) { if (!id) return null; if (!(id in cache)) { try { cache[id] = DocumentApp.openById(id); } catch (e) { cache[id] = null; } } return cache[id]; };
}

/* 주간계획에서 그 날짜 칸들: 그 달 문서 + 앞 달 문서 (3/29~4/2처럼 다음 달 날짜가 섞여 있어요) */
function weeklyTargets(open, cfg, ymd, memo) {
  var m = +ymd.slice(5, 7), prev = m === 1 ? 12 : m - 1;
  var ids = [];
  [m, prev].forEach(function (k) { var id = (cfg.weeklyDocIds || {})[String(k)]; if (id && ids.indexOf(id) < 0) ids.push(id); });
  var out = [];
  ids.forEach(function (id) {
    if (!memo[id]) { var doc = open(id); memo[id] = doc ? { doc: doc, map: weeklyCells(doc, cfg.year) } : { map: {} }; }
    (memo[id].map[ymd] || []).forEach(function (c) { out.push(c); });
  });
  return out;
}
function monthlyTargets(open, cfg, ymd, memo) {
  var id = cfg.monthlyDocId;
  if (!id) return [];
  if (!memo[id]) { var doc = open(id); memo[id] = doc ? { doc: doc, map: monthlyCells(doc, cfg.year) } : { map: {} }; }
  return memo[id].map[ymd] || [];
}

/* 칸 하나 다시 쓰기. 줄(문단) 단위로 바꿔서, 남기는 줄(공휴일 빨간 글씨, 사람이 쓴 줄)의 서식은 그대로 둬요.
   새 줄은 휴일 줄 바로 아래에 넣고, 글꼴·크기는 그 줄의 날짜 칸(ref)을 따라 검은 글씨로 써요. */
function writeCell(cell, key, lines, clean, holidays, ref) {
  lines = (lines || []).map(String).filter(function (l) { return l.trim() !== ''; }); // 빈 줄은 넣지 않아요 (빈 글자 문단은 문서가 거부해요)
  var old = getJson('app|' + key) || [];
  var next = mergeCell(cell.getText(), old, lines, clean, holidays);
  if (cellLines(cell.getText()).join('\n') !== next.join('\n')) rewriteCell(cell, old, lines, clean, holidays, ref);
  setJson('app|' + key, lines);
  props().deleteProperty('rep|' + key);
  props().deleteProperty('base|' + key);
}

/* 칸의 문단들 → [{ el, text }] (문단·목록 줄만) */
function cellParas(cell) {
  var out = [], T = DocumentApp.ElementType;
  for (var i = 0; i < cell.getNumChildren(); i++) {
    var el = cell.getChild(i), t = el.getType();
    if (t === T.PARAGRAPH || t === T.LIST_ITEM) out.push({ el: el, text: el.getText() });
  }
  return out;
}

/* 날짜 칸의 글꼴·크기 (새 줄에 맞춰 쓰려고) */
function refFont(ref) {
  try {
    var t = ref && ref.editAsText();
    if (!t || !t.getText()) return {};
    return { family: t.getFontFamily(0), size: t.getFontSize(0) };
  } catch (e) { return {}; }
}

function rewriteCell(cell, oldApp, newApp, clean, holidays, ref) {
  if (!cell.getNumChildren) { cell.setText(mergeCell(cell.getText(), oldApp, newApp, clean, holidays).join('\n')); return; }
  var paras = cellParas(cell);
  var kind = classifyLines(paras.map(function (p) { return p.text; }), oldApp, newApp, clean, holidays);
  // 새 줄 넣을 자리: 맨 위 휴일 줄들 바로 아래
  var at = 0;
  for (var i = 0; i < paras.length && (kind[i] === 'hol' || kind[i] === 'empty' && i < paras.length - 1 && kind[i + 1] === 'hol'); i++) at = i + 1;
  var idx = at < paras.length ? cell.getChildIndex(paras[at].el) : cell.getNumChildren();
  var font = refFont(ref), proto = paras.length ? paras[Math.min(at, paras.length - 1)].el : null;
  // 서식은 한 가지씩 따로 맞춰요 (하나가 안 돼도 나머지는 맞추고, 글자는 어쨌든 들어가요)
  var tryDo = function (f) { try { f(); } catch (e) { /* 그 서식만 건너뛰어요 */ } };
  var isPara = proto && proto.getType() === DocumentApp.ElementType.PARAGRAPH;
  (newApp || []).forEach(function (line, k) {
    var p = cell.insertParagraph(idx + k, line);
    if (isPara) {
      tryDo(function () { var al = proto.getAlignment(); if (al) p.setAlignment(al); });
      tryDo(function () { var ls = proto.getLineSpacing(); if (ls) p.setLineSpacing(ls); });
    }
    if (!line) return;
    var t = p.editAsText();
    tryDo(function () { t.setForegroundColor('#000000'); });
    tryDo(function () { t.setBold(false); });
    tryDo(function () { t.setItalic(false); });
    tryDo(function () { t.setUnderline(false); });
    tryDo(function () { t.setStrikethrough(false); });
    if (font.family) tryDo(function () { t.setFontFamily(font.family); });
    if (font.size) tryDo(function () { t.setFontSize(font.size); });
  });
  // 앱이 전에 쓴 줄(과 clean이면 사람 줄) 지우기. 마지막 문단은 지울 수 없어서 비워요
  for (var j = paras.length - 1; j >= 0; j--) {
    if (kind[j] !== 'app' && kind[j] !== 'remove') continue;
    if (cell.getNumChildren() > 1) paras[j].el.removeFromParent(); else tryDo(function () { var el = paras[j].el; if (el.clear) el.clear(); else el.setText(''); });
  }
}

/* 그날 휴일 이름: 쓰기 요청의 day.holidays → 설정의 holidays → 없으면 null(예전처럼 *줄은 모두 휴일) */
function holidaysOn(cfg, date, day) {
  if (day && day.holidays) return day.holidays;
  if (cfg.holidays) return cfg.holidays[date] || [];
  return null;
}

/* days: [{ date, holidays: [], weekly: { on, act: [], duty: [] }, monthly: { on, event: [], owner: [] } }] */
function writeDays(days, clean) {
  var cfg = config(), open = opener(), memo = {}, results = {};
  days.forEach(function (day) {
    var r = { weekly: 'skip', monthly: 'skip' };
    var hol = holidaysOn(cfg, day.date, day);
    try {
      if (day.weekly && day.weekly.on) {
        var ws = weeklyTargets(open, cfg, day.date, memo);
        if (!ws.length) r.weekly = (cfg.weeklyDocIds || {})[String(+day.date.slice(5, 7))] ? 'notfound' : 'nodoc';
        ws.forEach(function (c) {
          writeCell(c.act, 'weekly.act|' + day.date, day.weekly.act || [], clean, hol, c.ref);
          if (c.duty) writeCell(c.duty, 'weekly.duty|' + day.date, day.weekly.duty || [], clean, hol, c.ref);
        });
        if (ws.length) r.weekly = 'done';
      }
      if (day.monthly && day.monthly.on) {
        var ms = monthlyTargets(open, cfg, day.date, memo);
        if (!ms.length) r.monthly = cfg.monthlyDocId ? 'notfound' : 'nodoc';
        ms.forEach(function (c) {
          writeCell(c.event, 'monthly.event|' + day.date, day.monthly.event || [], clean, hol, c.ref);
          if (c.owner) writeCell(c.owner, 'monthly.owner|' + day.date, day.monthly.owner || [], clean, hol, c.ref);
        });
        if (ms.length) r.monthly = 'done';
      }
    } catch (err) { r.error = String(err && err.message || err); if (r.weekly !== 'done') r.weekly = 'error'; if (r.monthly !== 'done' && day.monthly && day.monthly.on) r.monthly = 'error'; }
    results[day.date] = r;
  });
  return results;
}

/* v12부터 휴일 줄을 "*로 시작" 대신 휴일 이름으로 가려요. 예전 지문(base)·알림(rep)으로 비교하면
   휴일이 아닌 *줄이 모두 바뀐 것으로 보여서, 앱이 휴일을 보낸 뒤 한 번만 지문을 새로 떠요. */
function resetBasesOnce(cfg) {
  var p = props();
  if (!cfg.holidays || p.getProperty('baseVer') === '12' || !p.getKeys) return;
  p.getKeys().forEach(function (k) { if (/^(base|rep)\|/.test(k)) p.deleteProperty(k); });
  p.setProperty('baseVer', '12');
}

/* 10분마다: 문서를 읽어 앱이 쓴 내용(또는 처음 본 내용)과 다른 칸을 docChanges에 올려요 */
function scanChanges() {
  var cfg = config();
  if (!cfg.projectId || !cfg.apiKey) return 0;
  resetBasesOnce(cfg);
  var open = opener(), found = 0;
  var cells = [];   // [{ key, kind, field, date, cell }]
  Object.keys(cfg.weeklyDocIds || {}).forEach(function (m) {
    var doc = open(cfg.weeklyDocIds[m]);
    if (!doc) return;
    var map = weeklyCells(doc, cfg.year);
    Object.keys(map).forEach(function (ymd) {
      var c = map[ymd][0];
      cells.push({ kind: 'weekly', field: 'act', date: ymd, cell: c.act });
      if (c.duty) cells.push({ kind: 'weekly', field: 'duty', date: ymd, cell: c.duty });
    });
  });
  var mdoc = open(cfg.monthlyDocId);
  if (mdoc) {
    var mmap = monthlyCells(mdoc, cfg.year);
    Object.keys(mmap).forEach(function (ymd) {
      var c = mmap[ymd][0];
      cells.push({ kind: 'monthly', field: 'event', date: ymd, cell: c.event });
      if (c.owner) cells.push({ kind: 'monthly', field: 'owner', date: ymd, cell: c.owner });
    });
  }
  var seen = {};
  cells.forEach(function (x) {
    var key = x.kind + '.' + x.field + '|' + x.date;
    if (seen[key]) return;
    seen[key] = true;
    var hol = holidaysOn(cfg, x.date, null);
    var now = cellLines(x.cell.getText()).filter(function (l) { return !isHolidayLine(l, hol); });
    var app = getJson('app|' + key);
    if (!app) {
      // 앱이 쓴 적 없는 칸: 처음에는 지문만 남기고, 그 뒤에 바뀌면 알려요
      var base = props().getProperty('base|' + key), dg = digest(now);
      if (base == null) { props().setProperty('base|' + key, dg); return; }
      if (base === dg) return;
      app = null;
    }
    var diff = lineDiff(app || [], now, hol);
    if (app && !diff.added.length && !diff.removed.length) { props().deleteProperty('rep|' + key); return; }
    var rep = getJson('rep|' + key);
    if (rep && rep.join('\n') === now.join('\n')) return;    // 이미 알렸어요
    if (postChange(cfg, x, app, now, hol)) { setJson('rep|' + key, now); found++; }
  });
  props().setProperty('lastScan', new Date().toISOString());
  return found;
}

/* Firestore REST로 docChanges/{종류_칸_날짜} 문서 쓰기 (규칙이 형식을 검사해요) */
function postChange(cfg, x, appLines, docLines, holidays) {
  var id = x.kind + '_' + x.field + '_' + x.date;
  var arr = function (a) { return { arrayValue: { values: (a || []).map(function (s) { return { stringValue: s }; }) } }; };
  var body = { fields: {
    date: { stringValue: x.date }, docKind: { stringValue: x.kind }, field: { stringValue: x.field },
    appLines: arr(appLines || []), docLines: arr(docLines), holidays: arr(holidays || []), fromApp: { booleanValue: !!appLines },
    status: { stringValue: 'new' }, foundAt: { timestampValue: new Date().toISOString() }
  } };
  var url = 'https://firestore.googleapis.com/v1/projects/' + cfg.projectId + '/databases/(default)/documents/docChanges/' + encodeURIComponent(id) + '?key=' + cfg.apiKey;
  var res = UrlFetchApp.fetch(url, { method: 'patch', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true });
  if (res.getResponseCode() >= 300) { Logger.log('docChanges 쓰기 실패 ' + res.getResponseCode() + ' ' + res.getContentText()); return false; }
  return true;
}

/* 문서 검사: 빠진 날짜 칸, 요일이 틀린 칸 → [{ doc, tab, text }] */
function checkDocs() {
  var cfg = config(), open = opener(), out = [];
  Object.keys(cfg.weeklyDocIds || {}).sort(function (a, b) { return ((+a + 9) % 12) - ((+b + 9) % 12); }).forEach(function (m) {
    var id = cfg.weeklyDocIds[m];
    if (!id) return;
    var doc = open(id), name = m + '월 주간계획';
    if (!doc) { out.push({ doc: name, tab: '', text: '문서를 열 수 없어요. 문서 ID와 공유 권한을 확인해 주세요.' }); return; }
    allTabs(doc).forEach(function (tab) {
      tab.body.getTables().forEach(function (tbl) {
        var labels = [], head = false;
        for (var r = 0; r < tbl.getNumRows(); r++) {
          var texts = rowTexts(tbl.getRow(r));
          if (!head) { head = findCols(texts, { act: '주요교육활동' }).act != null; continue; }
          labels.push(texts[0]);
        }
        if (head) checkWeeklyLabels(labels, cfg.year).forEach(function (t) { out.push({ doc: name, tab: tab.title, text: t }); });
      });
    });
  });
  if (cfg.monthlyDocId) {
    var mdoc = open(cfg.monthlyDocId);
    if (!mdoc) out.push({ doc: '월간계획', tab: '', text: '문서를 열 수 없어요. 문서 ID와 공유 권한을 확인해 주세요.' });
    else allTabs(mdoc).forEach(function (tab) {
      var mm = norm(tab.title).match(/^(\d{1,2})월/);
      if (!mm) return;
      tab.body.getTables().forEach(function (tbl) {
        var rows = [], head = false;
        for (var r = 0; r < tbl.getNumRows(); r++) {
          var texts = rowTexts(tbl.getRow(r));
          if (!head) { head = findCols(texts, { event: '주요행사' }).event != null; continue; }
          rows.push({ day: texts[0], wd: texts[1] || '' });
        }
        if (head) checkMonthlyRows(rows, +mm[1], cfg.year).forEach(function (t) { out.push({ doc: '월간계획', tab: tab.title, text: t }); });
      });
    });
  }
  return out;
}
