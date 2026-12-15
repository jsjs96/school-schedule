/* 여러 화면이 같이 쓰는 실시간 데이터: 학교 설정, 특별실, 교직원(비밀번호 빼고), 최근 변경
   - 로그인하면 start(), 로그아웃하면 stop()
   - 바뀌면 on()으로 등록한 함수들을 불러요 */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [{ db, F }, S] = await Promise.all([import(`./firebase.js?v=${V}`), import(`./schema.js?v=${V}`)]);

export const state = {
  settings: null,          // settings/app (없으면 null)
  settingsMissing: false,
  rooms: [],               // 순서대로, 숨긴 것 포함 (active로 구분)
  staff: [],               // active인 교직원만, 비밀번호 없음
  recent: [],              // 최근 수정 이력 (일정만, 최신순)
  docChanges: 0            // 문서에서 바뀐 것 (아직 처리 안 한 것) 개수
};

const fns = new Set();
export const on = (fn) => { fns.add(fn); return () => fns.delete(fn); };
const emit = (what) => fns.forEach(fn => { try { fn(what); } catch (e) { console.error(e); } });

export const settingsOrDefault = () => state.settings || S.defaultSettings();
export const activeRooms = () => state.rooms.filter(r => r.active);
export const staffName = (id) => state.staff.find(s => s.id === id)?.name || '';

let unsubs = [];
const mapDocs = (snap) => snap.docs.map(d => ({ id: d.id, ...d.data() }));

/* 설정은 로그인 화면에서도 써요(학년도 표시) */
let unSettings = null;
export function watchSettings() {
  if (unSettings) return;
  unSettings = F.onSnapshot(F.doc(db, S.COL.settings, 'app'), (snap) => {
    if (snap.metadata.fromCache && !snap.exists()) return;
    state.settings = snap.exists() ? snap.data() : null;
    state.settingsMissing = !snap.exists();
    emit('settings');
  }, () => {});
}

export function start() {
  stop();
  unsubs.push(F.onSnapshot(F.collection(db, S.COL.rooms), (snap) => {
    state.rooms = mapDocs(snap).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
    emit('rooms');
  }, () => {}));
  unsubs.push(F.onSnapshot(F.collection(db, S.COL.staff), (snap) => {
    state.staff = mapDocs(snap).filter(s => s.active !== false)
      .map(({ pw, ...rest }) => rest)                 // 비밀번호는 들고 있지 않아요
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name, 'ko'));
    emit('staff');
  }, () => {}));
  unsubs.push(F.onSnapshot(F.query(F.collection(db, S.COL.audit), F.orderBy('at', 'desc'), F.limit(15)), (snap) => {
    state.recent = mapDocs(snap).filter(a => a.col === S.COL.events);
    emit('recent');
  }, () => {}));
  unsubs.push(F.onSnapshot(F.query(F.collection(db, S.COL.docChanges), F.where('status', '==', 'new')), (snap) => {
    state.docChanges = snap.size;
    emit('docChanges');
  }, () => {}));
}

export function stop() { unsubs.forEach(u => u()); unsubs = []; }

/* 날짜 범위의 일정 지켜보기 (달력·목록). 돌려주는 함수를 부르면 그만 지켜봐요. */
export function watchEvents(from, to, cb) {
  return F.onSnapshot(
    F.query(F.collection(db, S.COL.events), F.where('date', '>=', from), F.where('date', '<=', to)),
    (snap) => cb(mapDocs(snap), snap.metadata.fromCache),
    (e) => { console.error(e); cb(null); }
  );
}

/* 내가 등록한 일정 */
export function watchMine(userId, cb) {
  return F.onSnapshot(
    F.query(F.collection(db, S.COL.events), F.where('createdBy', '==', userId)),
    (snap) => cb(mapDocs(snap)),
    (e) => { console.error(e); cb(null); }
  );
}
