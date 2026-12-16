/* 시간표 대조 데이터: 기초시간표(timetableBase)·주별 입력(timetableWeeks) 읽기·저장 + 수정 이력
   - 문서 하나 = 한 과목의 1년치 (문서 id: 학년도_과목id). 학년도마다 과목 수 × 2개만 읽어요.
   - 시수 현황(1년 전체)에 필요한 일정은 휴일과 "수업 빠짐" 일정만 가져와요(읽기 수를 줄이려고). */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [{ db, F }, S, store] = await Promise.all([import(`./firebase.js?v=${V}`), import(`./schema.js?v=${V}`), import(`./store.js?v=${V}`)]);

/* 시간표 대조·내 과목 시간표가 같이 써요: 보던 주·과목을 기억해요 */
export const mem = { week: null, subjectId: null, subjectIds: null, tab: 'week', sem: 'sem1', grade: 0 };

const mapBy = (snap) => Object.fromEntries(snap.docs.map(d => [d.data().subjectId, { id: d.id, ...d.data() }]));
const auditRef = () => F.doc(F.collection(db, S.COL.audit));

/* 목표를 채우면 멈추는 학년이 있는지 */
const hasStops = (bases) => Object.values(bases || {}).some(b => Object.values(b.stops || {}).some(Boolean));
/* 목표 채움 자리 (S.ttLimits). 멈추는 학년이 없으면 일정을 읽지 않아요 */
export async function limitsFor(settings, bases, weeks) {
  if (!hasStops(bases)) return {};
  const events = await yearEventsCached(settings);
  return S.ttLimits({ settings, subjects: settings.subjects || [], bases, weeks, events });
}

/* 학년도의 기초·주별 문서 지켜보기 → cb({ bases, weeks, limits, ready })
   limits = 목표 채움 자리 (S.ttLimits). 계산이 끝나야 ready예요 */
export function watchYear(year, cb) {
  const out = { bases: null, weeks: null, limits: null };
  let run = 0;
  const send = () => {
    const ready = !!(out.bases && out.weeks);
    if (!ready) { cb({ bases: out.bases || {}, weeks: out.weeks || {}, limits: {}, ready: false }); return; }
    const my = ++run, bases = out.bases, weeks = out.weeks;
    if (!hasStops(bases)) { cb({ bases, weeks, limits: {}, ready: true }); return; }
    limitsFor(store.settingsOrDefault(), bases, weeks).catch((e) => { console.error(e); return {}; })
      .then(limits => { if (my === run) cb({ bases, weeks, limits, ready: true }); });
  };
  const u1 = F.onSnapshot(F.query(F.collection(db, S.COL.ttBase), F.where('year', '==', year)), (s) => { out.bases = mapBy(s); send(); }, (e) => { console.error(e); out.bases = {}; send(); });
  const u2 = F.onSnapshot(F.query(F.collection(db, S.COL.ttWeeks), F.where('year', '==', year)), (s) => { out.weeks = mapBy(s); send(); }, (e) => { console.error(e); out.weeks = {}; send(); });
  return () => { u1(); u2(); };
}

/* 학년도의 휴일 + 수업 빠짐 일정 (시수 현황용). 필드 하나로만 찾아서 따로 색인이 필요 없어요. */
export async function loadYearEvents(settings) {
  const from = settings.firstMonday, to = S.schoolYearEnd(settings);
  const q = (field, value) => F.getDocs(F.query(F.collection(db, S.COL.events), F.where(field, '==', value)));
  const [h, d] = await Promise.all([q('kind', 'holiday'), q('classImpact', 'drop')]);
  return [...h.docs, ...d.docs].map(x => ({ id: x.id, ...x.data() })).filter(e => e.date >= from && e.date <= to);
}
/* 위와 같지만 1분 동안은 다시 읽지 않아요 (목표 채움 계산용) */
let yearEvCache = { at: 0, year: 0, list: null };
export async function yearEventsCached(settings) {
  if (yearEvCache.list && yearEvCache.year === settings.year && Date.now() - yearEvCache.at < 60000) return yearEvCache.list;
  const list = await loadYearEvents(settings);
  yearEvCache = { at: Date.now(), year: settings.year, list };
  return list;
}

const md = (s) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`;
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/* 주별 입력 저장. entry: cleanTtWeekEntry 결과(없으면 null = 그 주 입력 지우기) → 바뀐 게 없으면 false */
export async function saveWeek({ subject, week, entry, weekDoc, user, settings }) {
  const before = weekDoc?.weeks?.[String(week)] || null;
  if (same(before, entry)) return false;
  const id = S.ttDocId(settings.year, subject.id);
  const ref = F.doc(db, S.COL.ttWeeks, id);
  const who = { updatedBy: user.id, updatedByName: user.name, updatedAt: F.serverTimestamp() };
  const batch = F.writeBatch(db);
  if (!weekDoc) batch.set(ref, { year: settings.year, subjectId: subject.id, weeks: { [String(week)]: entry }, ...who });
  else batch.update(ref, { [`weeks.${week}`]: entry || F.deleteField(), ...who });
  const mon = S.weekMonday(week, settings);
  const label = `${subject.name} ${week}주`;
  const parts = entry ? [
    Object.keys(entry.cells).length ? `바뀐 칸 ${Object.keys(entry.cells).length}개` : '',
    entry.closed.length ? `휴업 ${entry.closed.map(d => S.DAYS[d]).join('·')}` : '',
    entry.memo ? '메모' : ''
  ].filter(Boolean) : ['입력 지움'];
  batch.set(auditRef(), {
    ...S.auditEntry({ user, action: before ? 'update' : 'create', col: S.COL.ttWeeks, docId: id, label, before: before ? { ...before } : null, after: entry ? { ...entry } : {}, date: mon }),
    summary: `${subject.name} 시간표 ${week}주(${md(mon)}~${md(S.addDays(mon, 4))}) ${parts.join(' · ')}`,
    at: F.serverTimestamp()
  });
  await batch.commit();
  return true;
}

/* 기초시간표 저장. data: { sem1, sem2, targets, roomId, spans, stops } → 바뀐 게 없으면 false */
export async function saveBase({ subject, data, baseDoc, user, settings }) {
  const before = baseDoc ? { sem1: baseDoc.sem1 || {}, sem2: baseDoc.sem2 || {}, targets: baseDoc.targets || {}, roomId: baseDoc.roomId || null, spans: baseDoc.spans || {}, stops: baseDoc.stops || {} } : null;
  const after = { sem1: data.sem1, sem2: data.sem2, targets: data.targets, roomId: data.roomId || null, spans: data.spans || {}, stops: data.stops || {} };
  if (same(before, after)) return false;
  const id = S.ttDocId(settings.year, subject.id);
  const batch = F.writeBatch(db);
  batch.set(F.doc(db, S.COL.ttBase, id), { year: settings.year, subjectId: subject.id, ...after, updatedBy: user.id, updatedByName: user.name, updatedAt: F.serverTimestamp() });
  const changed = Object.keys(S.diffFields(before || {}, after)).map(k => S.FIELD_LABEL[k]).filter(Boolean);
  batch.set(auditRef(), {
    ...S.auditEntry({ user, action: before ? 'update' : 'create', col: S.COL.ttBase, docId: id, label: `${subject.name} 기초시간표`, before, after }),
    summary: `${subject.name} 기초시간표 ${before ? '수정' : '입력'}${changed.length ? ` (${changed.join('·')})` : ''}`,
    at: F.serverTimestamp()
  });
  await batch.commit();
  return true;
}

/* 그날 특별실에서 하는 수업 (예약 겹침 확인용). 시간표 문서는 1분 동안 다시 읽지 않아요 */
let ttCache = { at: 0, year: 0, data: null };
export async function lessonBookingsOn(date, settings, rooms) {
  const week = S.weekNo(date, settings);
  if (!settings.firstMonday || week < 1 || week > S.lastWeekNo(settings) || !(settings.subjects || []).length) return [];
  if (!ttCache.data || ttCache.year !== settings.year || Date.now() - ttCache.at > 60000) {
    const q = (c) => F.getDocs(F.query(F.collection(db, c), F.where('year', '==', settings.year)));
    const [b, w] = await Promise.all([q(S.COL.ttBase), q(S.COL.ttWeeks)]);
    const data = { bases: mapBy(b), weeks: mapBy(w) };
    ttCache = { at: Date.now(), year: settings.year, data: { ...data, limits: await limitsFor(settings, data.bases, data.weeks).catch(() => ({})) } };
  }
  const mon = S.weekMonday(week, settings);
  const ev = await F.getDocs(F.query(F.collection(db, S.COL.events), F.where('date', '>=', mon), F.where('date', '<=', S.addDays(mon, 4))));
  const events = ev.docs.map(x => ({ id: x.id, ...x.data() }));
  const { lessons } = S.ttWeekLessons({ settings, subjects: settings.subjects, ...ttCache.data, events, rooms, week });
  return S.lessonBookings(lessons.filter(l => l.date === date));
}
