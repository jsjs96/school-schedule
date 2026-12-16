/* 내 과목 시수 경고 (알림 띠·브리핑이 같이 써요)
   - 내가 담당인 과목마다 학년말 예상 시수가 목표보다 많거나(초과) 적으면(부족) 알려 줘요.
   - 한 해 치 계산이라 한 번 구하면 10분 동안 기억해요. 시간표를 저장하면 clearHoursCache()로 다시 구해요. */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, U, store, TD, TT] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`),
  import(`./timetable-data.js?v=${V}`), import(`./timetable.js?v=${V}`)
]);

const KEEP_MS = 10 * 60 * 1000;
let cache = null;          // { key, at, list }
let pending = null;

export function clearHoursCache() { cache = null; }

/* → [{ subject, grade, status: 'over'|'short', total, target, done }] (담당 과목이 없으면 []) */
export async function myHoursWarnings(user) {
  const st = store.settingsOrDefault();
  const mine = TT.subjectsWithNames(st).filter(s => s.teacherId && s.teacherId === user?.id);
  if (!mine.length) return [];
  const key = `${user.id}|${st.year}`;
  if (cache && cache.key === key && Date.now() - cache.at < KEEP_MS) return cache.list;
  if (pending) return pending;
  pending = (async () => {
    const tt = await new Promise((resolve) => {
      let un = null;
      un = TD.watchYear(st.year, (x) => { if (x.ready) { resolve(x); setTimeout(() => un?.(), 0); } });
    });
    const events = await TD.loadYearEvents(st);
    const today = U.todayYmd();
    const list = mine.flatMap(sub => S.ttHoursWarnings(S.ttHours({ settings: st, subject: sub, base: tt.bases[sub.id], weekDoc: tt.weeks[sub.id], events, today }))
      .map(w => ({ subject: sub, ...w })));
    cache = { key, at: Date.now(), list };
    return list;
  })().finally(() => { pending = null; });
  return pending;
}

/* 알림 띠 한 줄: "시수 확인: 과학 3학년 예상 58시간 / 목표 60 (부족) 외 1건" */
export function warningText(list) {
  if (!list.length) return '';
  const w = list[0];
  return `시수 확인: ${w.subject.name} ${w.grade}학년 학년말 예상 ${w.total}시간 / 목표 ${w.target} (${S.TT_STATUS_LABEL[w.status]})${list.length > 1 ? ` 외 ${list.length - 1}건` : ''}`;
}
