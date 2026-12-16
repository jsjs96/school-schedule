/* 구글 문서 연동 (앱 쪽)
   - 일정을 저장·수정·삭제하면 그 날짜의 칸 내용을 만들어 앱스 스크립트(settings/docs.gasUrl)로 보내요.
   - 결과는 일정의 docState(주간·월간 반영됨/실패)에 남겨요. 보내지 못해도 일정 저장은 그대로예요.
   - 문서에서 바뀐 것(docChanges): 지켜보기, 반영 끝·무시 + 수정 이력 */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [{ db, F, projectId, apiKey }, S, store] = await Promise.all([
  import(`./firebase.js?v=${V}`), import(`./schema.js?v=${V}`), import(`./store.js?v=${V}`)
]);

const docsRef = () => F.doc(db, S.COL.settings, 'docs');
const mapDocs = (snap) => snap.docs.map(d => ({ id: d.id, ...d.data() }));

export async function eventsOn(date) {
  return mapDocs(await F.getDocs(F.query(F.collection(db, S.COL.events), F.where('date', '==', date))));
}

export async function docsSettings() {
  const s = await F.getDoc(docsRef());
  return s.exists() ? s.data() : S.defaultDocSettings();
}

/* 학년도의 휴일 → { 'YYYY-MM-DD': ['삼일절'] }. 앱스 스크립트가 10분마다 읽을 때 휴일 줄을 바뀐 것으로 보지 않게 해요 */
async function holidayMap(year) {
  const snap = await F.getDocs(F.query(F.collection(db, S.COL.events), F.where('kind', '==', 'holiday')));
  const from = `${year}-03-01`, to = `${year + 1}-02-29`, out = {};
  for (const e of mapDocs(snap)) if (e.date >= from && e.date <= to) (out[e.date] = out[e.date] || []).push(e.title);
  return out;
}

/* 앱스 스크립트가 기억해 둘 설정 (문서 ID, 학년도, 휴일, Firestore에 쓸 값) */
export async function configFor(d) {
  const year = store.settingsOrDefault().year;
  let holidays = {};
  try { holidays = await holidayMap(year); } catch (e) { console.error(e); }
  return { year, weeklyDocIds: d.weeklyDocIds || {}, monthlyDocId: d.monthlyDocId || '', holidays, projectId, apiKey };
}

/* 여러 날 일정의 기간: groupId → { start, end, dates } (그 묶음에 남아 있는 날짜로) */
export async function groupSpans(groupIds) {
  const out = {};
  for (const gid of [...new Set(groupIds)].filter(Boolean)) {
    const ds = mapDocs(await F.getDocs(F.query(F.collection(db, S.COL.events), F.where('groupId', '==', gid)))).map(e => e.date).sort();
    if (ds.length) out[gid] = { start: ds[0], end: ds[ds.length - 1], dates: ds };
  }
  return out;
}

/* 앱스 스크립트 부르기. 본문을 글자로 보내서 브라우저의 사전 확인(CORS) 없이 가요. */
export async function callGas(url, body, ms = 90000) {
  if (!url) throw new Error('앱스 스크립트 주소가 없어요. 관리자 › 문서 연동에서 넣어 주세요.');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  let res;
  try { res = await fetch(url, { method: 'POST', body: JSON.stringify(body), signal: ctl.signal, redirect: 'follow' }); }
  catch (e) { throw new Error(e.name === 'AbortError' ? '앱스 스크립트가 너무 오래 걸려요. 잠시 뒤 다시 해 주세요.' : '앱스 스크립트에 연결하지 못했어요. 주소와 배포(액세스: 모든 사용자)를 확인해 주세요.'); }
  finally { clearTimeout(t); }
  let data = null;
  try { data = await res.json(); } catch (e) { /* 아래에서 */ }
  if (!data) throw new Error('앱스 스크립트의 답을 읽지 못했어요. 웹 앱으로 배포했는지 확인해 주세요.');
  if (!data.ok) throw new Error(`앱스 스크립트 오류: ${data.error || '알 수 없음'}`);
  return data;
}

/* 날짜들의 칸을 다시 써요. clean: 문서에서 사람이 넣은 줄까지 정리 (반영을 끝낸 뒤) → { skipped } | { results } */
/* groupIds: 지운 여러 날 일정의 묶음 (남은 날 중 첫날 칸을 다시 써야 해요) */
export async function syncDates(dates, { clean = false, groupIds = [] } = {}) {
  let list = [...new Set(dates)].filter(S.isValidYmd).sort();
  if (!list.length) return { skipped: true };
  const d = await docsSettings();
  if (!d.gasUrl) return { skipped: true };
  const st = store.settingsOrDefault(), rooms = store.state.rooms;
  const byDate = {};
  for (const date of list) byDate[date] = await eventsOn(date);
  // 여러 날 일정은 첫날 칸에만 써요 → 묶음의 첫날(과 예전 첫날)도 다시 써요
  const gids = [...groupIds, ...Object.values(byDate).flat().map(e => e.groupId)];
  const spans = await groupSpans(gids);
  const more = Object.values(spans).map(s => s.start).filter(x => !list.includes(x));
  for (const date of more) byDate[date] = await eventsOn(date);
  list = [...list, ...more].sort();
  const days = list.map(date => { const l = S.docDayLines(byDate[date], st, rooms, spans); return { date, holidays: l.holidays, weekly: { on: true, ...l.weekly }, monthly: { on: true, ...l.monthly } }; });
  let results = {}, error = '';
  try { results = (await callGas(d.gasUrl, { action: 'write', clean, config: await configFor(d), days })).results || {}; }
  catch (e) { error = e.message; }
  // 일정마다 반영 상태
  const batch = F.writeBatch(db);
  let n = 0;
  for (const date of list) for (const ev of byDate[date]) {
    if (ev.kind === 'holiday' || !(ev.docSync?.weekly || ev.docSync?.monthly)) continue;
    const r = results[date] || {};
    const next = { weekly: error ? (ev.docSync.weekly ? 'error' : null) : S.docStateFrom(r.weekly, ev.docSync.weekly), monthly: error ? (ev.docSync.monthly ? 'error' : null) : S.docStateFrom(r.monthly, ev.docSync.monthly) };
    if (ev.docState?.weekly === next.weekly && ev.docState?.monthly === next.monthly) continue;
    batch.update(F.doc(db, S.COL.events, ev.id), { docState: { ...next, at: F.serverTimestamp(), error: error || r.error || null } });
    n++;
  }
  const label = list.length === 1 ? S.docDateLabel(list[0]) : `${S.docDateLabel(list[0])} 외 ${list.length - 1}일`;
  batch.set(docsRef(), { lastSync: { at: F.serverTimestamp(), label, ok: !error, error: error || null } }, { merge: true });
  await batch.commit().catch(e => console.error(e));
  if (error) throw new Error(error);
  return { results, updated: n };
}

/* 한 달 다시 보내기 (관리자). ym: '2027-03' */
export async function resyncMonth(ym) {
  const from = `${ym}-01`, to = S.addDays(S.addDays(from, 32).slice(0, 8) + '01', -1);
  const snap = await F.getDocs(F.query(F.collection(db, S.COL.events), F.where('date', '>=', from), F.where('date', '<=', to)));
  const withEv = new Set(mapDocs(snap).map(e => e.date));
  const dates = [];
  for (let x = from; x <= to; x = S.addDays(x, 1)) { const w = S.weekday(x); if ((w !== 0 && w !== 6) || withEv.has(x)) dates.push(x); }
  return syncDates(dates);
}

export async function ping(url) { const d = await docsSettings(); return callGas(url, { action: 'ping', config: await configFor(d) }); }
export async function scanNow() { const d = await docsSettings(); return callGas(d.gasUrl, { action: 'scan', config: await configFor(d) }); }

/* 문서 검사 → issues. 결과를 settings/docs.lastCheck에 남겨요 */
export async function checkDocs() {
  const d = await docsSettings();
  const r = await callGas(d.gasUrl, { action: 'check', config: await configFor(d) }, 300000);
  const issues = (r.issues || []).slice(0, 200);
  await F.setDoc(docsRef(), { lastCheck: { at: F.serverTimestamp(), issues } }, { merge: true });
  return issues;
}

/* 문서 연동 설정 저장 (관리자) + 수정 이력 */
export async function saveDocsSettings(input, user) {
  const before = await docsSettings();
  const pick = (o) => ({ gasUrl: o.gasUrl || '', monthlyDocId: o.monthlyDocId || '', weeklyDocIds: o.weeklyDocIds || {} });
  const b = pick(before), a = pick(input);
  if (JSON.stringify(b) === JSON.stringify(a)) return false;
  const batch = F.writeBatch(db);
  batch.set(docsRef(), { ...a, lastSync: before.lastSync || null, lastCheck: before.lastCheck || null, updatedAt: F.serverTimestamp(), updatedBy: user.id });
  const changes = S.diffFields(b, a);
  const names = { gasUrl: '앱스 스크립트 주소', monthlyDocId: '월간계획 문서', weeklyDocIds: '주간계획 문서' };
  batch.set(F.doc(F.collection(db, S.COL.audit)), {
    ...S.auditEntry({ user, action: 'update', col: S.COL.settings, docId: 'docs', label: '문서 연동', before: b, after: a }),
    summary: `문서 연동 설정 수정 (${Object.keys(changes).map(k => names[k]).join('·')})`, at: F.serverTimestamp()
  });
  await batch.commit();
  return true;
}

/* 문서에서 바뀐 것: 아직 처리 안 한 것 지켜보기 */
export function watchChanges(cb) {
  return F.onSnapshot(F.query(F.collection(db, S.COL.docChanges), F.where('status', '==', 'new')),
    (snap) => cb(mapDocs(snap).sort((a, b) => a.date.localeCompare(b.date))), (e) => { console.error(e); cb([]); });
}

/* 반영 끝(applied)·무시(ignored) + 수정 이력 ("문서에서 가져옴") */
export async function resolveChange(ch, status, user) {
  const where = `${S.docDateLabel(ch.date)} ${S.DOC_FIELD_LABEL[`${ch.docKind}.${ch.field}`] || ''}`;
  const batch = F.writeBatch(db);
  batch.update(F.doc(db, S.COL.docChanges, ch.id), { status, resolvedBy: user.id, resolvedByName: user.name, resolvedAt: F.serverTimestamp() });
  batch.set(F.doc(F.collection(db, S.COL.audit)), {
    ...S.auditEntry({ user, action: 'update', col: S.COL.docChanges, docId: ch.id, label: where, date: ch.date }),
    summary: status === 'applied' ? `문서에서 가져옴 · ${where}` : `문서 변경 무시 · ${where}`, at: F.serverTimestamp()
  });
  await batch.commit();
  // 반영을 끝냈으면 그 칸을 앱 내용으로 정리해요 (사람이 넣은 줄이 두 번 들어가지 않게)
  if (status === 'applied') syncDates([ch.date], { clean: true }).catch(e => console.error(e));
}

/* 문서 탭 목록 [{ title, id }] — 달력 옆에 월간계획을 그 달 탭으로 띄울 때 써요.
   앱스 스크립트에 물어보고 이 기기에 하루 동안 저장해 둬요. 못 받으면 [] (탭 없이 열어요) */
const tabsFail = new Map();   // 못 받은 문서는 10분 동안 다시 묻지 않아요 (달을 넘길 때마다 기다리지 않게)
export async function docTabs(docId) {
  const key = `docTabs:${docId}`;
  if (Date.now() - (tabsFail.get(docId) || 0) < 6e5) return [];
  try { const c = JSON.parse(localStorage.getItem(key) || 'null'); if (c && Date.now() - c.at < 864e5 && Array.isArray(c.tabs)) return c.tabs; } catch (e) { /* 다시 받아요 */ }
  try {
    const d = await docsSettings();
    if (!d.gasUrl) return [];
    const r = await callGas(d.gasUrl, { action: 'tabs', docId }, 30000);
    const tabs = (r.tabs || []).filter(t => t && t.id);
    try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), tabs })); } catch (e) { /* 저장 못 해도 괜찮아요 */ }
    return tabs;
  } catch (e) { tabsFail.set(docId, Date.now()); console.warn('문서 탭 목록', e); return []; }
}
/* 탭 이름이 "3월"처럼 그 달로 시작하는 탭 id */
export function monthTabId(tabs, month) {
  const t = (tabs || []).find(x => { const m = String(x.title || '').match(/^\s*(\d{1,2})\s*월/); return m && +m[1] === month; });
  return t ? t.id : '';
}
export const docUrl = (id, tab, mode = 'preview') => `https://docs.google.com/document/d/${encodeURIComponent(id)}/${mode === 'edit' ? 'edit' : 'preview'}${tab ? `?tab=${encodeURIComponent(tab)}` : ''}`;
