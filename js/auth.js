/* 로그인 (순천 VEGA와 같은 방식)
   - 교직원 명단(staff)의 이름·비밀번호(숫자 4자리)와 비교해요. Firebase Auth는 쓰지 않아요.
   - 기기에는 비밀번호를 저장하지 않아요. { id, name, role, … , pwVer }만 저장해요.
   - 비밀번호가 바뀌면 pwVer가 올라가요. 다른 기기의 pwVer가 다르면 그 기기는 로그아웃돼요(잃어버린 휴대폰 대비).
   - 권한이 바뀌거나 명단에서 빠지면(active=false) 열려 있는 화면에도 바로 반영돼요. */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [{ db, F }, S] = await Promise.all([import(`./firebase.js?v=${V}`), import(`./schema.js?v=${V}`)]);

const KEY = 'bg_user';
const SEEN_KEY = 'bg_seen';

const pick = (id, d) => ({ id, name: d.name, role: d.role, position: d.position || '', grade: d.grade ?? null, dept: d.dept ?? null, pwVer: d.pwVer || 0 });

function readSaved() {
  try { return JSON.parse(localStorage.getItem(KEY) || sessionStorage.getItem(KEY) || 'null'); } catch (e) { return null; }
}
let user = readSaved();
const remembered = () => !!localStorage.getItem(KEY);

function save(u, remember = remembered()) {
  user = u;
  const s = JSON.stringify(u);
  if (remember) { localStorage.setItem(KEY, s); sessionStorage.removeItem(KEY); }
  else { sessionStorage.setItem(KEY, s); localStorage.removeItem(KEY); }
}

export const getUser = () => user;

/* 로그인. 성공하면 { ok: true, mustChange }, 실패하면 { ok: false, error } */
export async function login(name, pw, remember = true) {
  name = String(name || '').trim(); pw = String(pw || '').trim();
  if (!name) return { ok: false, error: '이름을 입력해 주세요.' };
  if (!/^[0-9]{4}$/.test(pw)) return { ok: false, error: '비밀번호는 숫자 4자리예요.' };
  let snap;
  try { snap = await F.getDocsFromServer(F.query(F.collection(db, S.COL.staff), F.where('name', '==', name))); }
  catch (e) { return { ok: false, error: '연결하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.' }; }
  const list = snap.docs.filter(d => d.data().active !== false);
  if (!list.length) return { ok: false, error: '등록되지 않은 이름이에요. 관리자 선생님께 명단 등록을 부탁해 주세요.' };
  const hit = list.find(d => d.data().pw === pw);          // 같은 이름이 둘이면 비밀번호로 구분해요
  if (!hit) return { ok: false, error: '비밀번호가 맞지 않아요.' };
  const d = hit.data();
  save(pick(hit.id, d), remember);
  touchLastSeen(true);
  return { ok: true, mustChange: !!d.mustChangePw || d.pw === '0000' };
}

export function logout() {
  localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); localStorage.removeItem(SEEN_KEY);
  user = null;
  stopWatch();
}

/* 비밀번호 바꾸기 (본인). 이력에도 남겨요(값은 가려요). */
export async function changePassword(newPw, again) {
  const msg = S.checkNewPw(newPw, again);
  if (msg) return { ok: false, error: msg };
  if (!user) return { ok: false, error: '다시 로그인해 주세요.' };
  const ref = F.doc(db, S.COL.staff, user.id);
  try {
    const cur = await F.getDocFromServer(ref);
    if (!cur.exists()) return { ok: false, error: '명단에서 찾을 수 없어요.' };
    const before = cur.data();
    const pwVer = (before.pwVer || 0) + 1;
    const batch = F.writeBatch(db);
    batch.update(ref, { pw: newPw, pwVer, mustChangePw: false, pwChangedAt: F.serverTimestamp() });
    batch.set(F.doc(F.collection(db, S.COL.audit)), {
      ...S.auditEntry({ user, action: 'update', col: S.COL.staff, docId: user.id, label: user.name, before: { pw: before.pw }, after: { pw: newPw } }),
      at: F.serverTimestamp()
    });
    save({ ...user, pwVer });          // 먼저 이 기기의 번호를 올려 둬야 스스로 로그아웃되지 않아요
    await batch.commit();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: '바꾸지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.' };
  }
}

/* 내 명단 문서를 지켜봐요. onChange(user, data): 권한 등이 바뀜 / onKicked(사유): 로그아웃시켜야 함 */
let unwatch = null;
function stopWatch() { if (unwatch) { unwatch(); unwatch = null; } }
export function watchSelf(onChange, onKicked) {
  stopWatch();
  if (!user) return;
  unwatch = F.onSnapshot(F.doc(db, S.COL.staff, user.id), (snap) => {
    if (!user) return;
    if (snap.metadata.fromCache && !snap.exists()) return;      // 아직 서버 답을 기다리는 중
    if (!snap.exists() || snap.data().active === false) { logout(); onKicked('명단에서 빠져서 로그아웃했어요.'); return; }
    const d = snap.data();
    if ((d.pwVer || 0) !== (user.pwVer || 0)) { logout(); onKicked('비밀번호가 바뀌어서 로그아웃했어요. 새 비밀번호로 다시 로그인해 주세요.'); return; }
    const next = pick(snap.id, d);
    if (JSON.stringify(next) !== JSON.stringify(user)) save(next);
    onChange(user, d);
  }, () => { /* 연결 오류는 무시하고 다음 연결을 기다려요 */ });
}

/* "최근 접속"은 하루 한 번만 써요 (쓰기 횟수 절약). 로그인할 때는 꼭 써요. */
export function touchLastSeen(force = false) {
  if (!user) return;
  const today = new Date().toDateString();
  if (!force && localStorage.getItem(SEEN_KEY) === today) return;
  localStorage.setItem(SEEN_KEY, today);
  const device = S.deviceLabel(navigator.userAgent, navigator.maxTouchPoints || 0);
  F.updateDoc(F.doc(db, S.COL.staff, user.id), { lastSeen: { at: F.serverTimestamp(), device } }).catch(() => {});
}
