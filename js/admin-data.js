/* 관리자 화면의 저장: 교직원·특별실·학교 설정·학사일정 일괄 입력·수정 이력 읽기
   - 바꾸는 것과 수정 이력을 한 묶음(batch)으로 저장해요. 하나라도 실패하면 아무것도 저장되지 않아요.
   - 권한(관리자)은 화면에서 확인하지만, 여기서도 한 번 더 확인해요. */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [{ db, F }, S] = await Promise.all([import(`./firebase.js?v=${V}`), import(`./schema.js?v=${V}`)]);

const auditRef = () => F.doc(F.collection(db, S.COL.audit));
const mapDocs = (snap) => snap.docs.map(d => ({ id: d.id, ...d.data() }));
const strip = (o) => { const { id, pw, lastSeen, pwChangedAt, ...rest } = o || {}; return rest; };
function mustAdmin(user) { if (!S.isAdmin(user)) throw new Error('관리자만 할 수 있어요.'); }
function audit(batch, user, { action, col, docId, label, before = null, after = null, summary }) {
  const e = S.auditEntry({ user, action, col, docId, label, before, after });
  batch.set(auditRef(), { ...e, ...(summary ? { summary } : {}), at: F.serverTimestamp() });
}

/* ---------- 교직원 ---------- */
/* 명단 전체(빠진 사람 포함). 비밀번호는 들고 있지 않아요. */
export function watchStaffAll(cb) {
  return F.onSnapshot(F.collection(db, S.COL.staff), (snap) => {
    cb(mapDocs(snap).map(({ pw, ...r }) => ({ ...r, pwIsDefault: pw === '0000' }))
      .sort((a, b) => (a.active === false) - (b.active === false) || (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name, 'ko')));
  }, (e) => { console.error(e); cb(null); });
}

export async function addStaff(list, user) {
  mustAdmin(user);
  const batch = F.writeBatch(db);
  for (const p of list) {
    const ref = F.doc(F.collection(db, S.COL.staff));
    const st = S.newStaff({ ...p, pw: '0000' });
    batch.set(ref, { ...st, createdAt: F.serverTimestamp() });
    audit(batch, user, { action: 'create', col: S.COL.staff, docId: ref.id, label: st.name, after: strip(st), summary: `${st.name} 선생님 명단에 추가` });
  }
  await batch.commit();
}

/* 이름·소속·학년·부서·권한·순서 고치기, 명단에서 빼기·되살리기(active) */
export async function updateStaff(id, patch, user) {
  mustAdmin(user);
  const ref = F.doc(db, S.COL.staff, id);
  const cur = await F.getDocFromServer(ref);
  if (!cur.exists()) throw new Error('명단에서 찾을 수 없어요.');
  const before = strip(cur.data());
  const after = { ...before, ...patch };
  const changes = S.diffFields(before, after);
  if (!Object.keys(changes).length) return false;
  const batch = F.writeBatch(db);
  batch.update(ref, patch);
  let summary;
  if ('active' in patch && Object.keys(changes).length === 1) summary = `${after.name} 선생님 ${patch.active ? '명단에 되살림' : '명단에서 뺌'}`;
  else if ('role' in changes && Object.keys(changes).length === 1) summary = `${after.name} 권한 변경 ${S.ROLE_LABEL[changes.role.from]} → ${S.ROLE_LABEL[changes.role.to]}`;
  audit(batch, user, { action: 'update', col: S.COL.staff, docId: id, label: after.name, before, after, summary });
  await batch.commit();
  return true;
}

/* 비밀번호 초기화: 0000, 다음 로그인 때 바꾸기, 번호를 올려서 그 선생님의 다른 기기는 로그아웃 */
export async function resetPassword(id, user) {
  mustAdmin(user);
  const ref = F.doc(db, S.COL.staff, id);
  const cur = await F.getDocFromServer(ref);
  if (!cur.exists()) throw new Error('명단에서 찾을 수 없어요.');
  const d = cur.data();
  const batch = F.writeBatch(db);
  batch.update(ref, { pw: '0000', mustChangePw: true, pwVer: (d.pwVer || 0) + 1 });
  audit(batch, user, { action: 'update', col: S.COL.staff, docId: id, label: d.name, summary: `${d.name} 비밀번호 초기화` });
  await batch.commit();
}

/* ---------- 특별실 ---------- */
export async function saveRoom(id, data, user, rooms) {
  mustAdmin(user);
  const batch = F.writeBatch(db);
  if (!id) {
    const ref = F.doc(F.collection(db, S.COL.rooms));
    const room = { name: data.name, location: data.location || '', periods: data.periods, note: data.note || '', active: true, order: Math.max(0, ...rooms.map(r => r.order || 0)) + 1 };
    batch.set(ref, room);
    audit(batch, user, { action: 'create', col: S.COL.rooms, docId: ref.id, label: room.name, after: room, summary: `특별실 ${room.name} 추가` });
  } else {
    const before = strip(rooms.find(r => r.id === id));
    const after = { ...before, ...data };
    if (!Object.keys(S.diffFields(before, after)).length) return false;
    batch.update(F.doc(db, S.COL.rooms, id), data);
    const summary = 'active' in data && Object.keys(data).every(k => k === 'active' || k === 'note') ? `특별실 ${after.name} ${data.active ? '다시 사용' : '숨김'}` : undefined;
    audit(batch, user, { action: 'update', col: S.COL.rooms, docId: id, label: `특별실 ${after.name}`, before, after, summary });
  }
  await batch.commit();
  return true;
}

/* 순서 바꾸기: 옆 칸과 자리를 바꿔요 (dir -1 위로, 1 아래로). 순서는 1부터 다시 매겨요. */
export async function moveRoom(id, dir, user, rooms) {
  mustAdmin(user);
  const list = [...rooms];
  const i = list.findIndex(r => r.id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  const batch = F.writeBatch(db);
  list.forEach((r, k) => { if (r.order !== k + 1) batch.update(F.doc(db, S.COL.rooms, r.id), { order: k + 1 }); });
  audit(batch, user, { action: 'update', col: S.COL.rooms, docId: id, label: list[j].name, summary: `특별실 순서 변경 (${list[j].name} ${j + 1}번째)` });
  await batch.commit();
}

export async function roomBookingCount(id) {
  const snap = await F.getDocs(F.query(F.collection(db, S.COL.bookings), F.where('roomId', '==', id), F.limit(1)));
  return snap.size;
}

export async function deleteRoom(id, user, rooms) {
  mustAdmin(user);
  const before = rooms.find(r => r.id === id);
  if (await roomBookingCount(id)) throw new Error('예약 기록이 있어서 지울 수 없어요. 숨기기를 써 주세요.');
  const batch = F.writeBatch(db);
  batch.delete(F.doc(db, S.COL.rooms, id));
  audit(batch, user, { action: 'delete', col: S.COL.rooms, docId: id, label: before?.name || '', before: strip(before), summary: `특별실 ${before?.name || ''} 삭제` });
  await batch.commit();
}

/* ---------- 학교 설정 (settings/app) ---------- */
export async function saveSettings(patch, user, label = '학교 설정') {
  mustAdmin(user);
  const ref = F.doc(db, S.COL.settings, 'app');
  const cur = await F.getDocFromServer(ref);
  const before = cur.exists() ? cur.data() : S.defaultSettings();
  const after = { ...before, ...patch };
  const errs = S.validateSettings(after);
  if (errs.length) { const e = new Error(errs[0]); e.list = errs; throw e; }
  const changes = S.diffFields(before, after);
  if (!Object.keys(changes).length) return false;
  const batch = F.writeBatch(db);
  batch.set(ref, after);
  audit(batch, user, { action: 'update', col: S.COL.settings, docId: 'app', label, before, after });
  await batch.commit();
  return true;
}

/* ---------- 학사일정(휴일) 일괄 입력 ---------- */
/* 이미 있는 같은 날·같은 이름 휴일은 건너뛰어요. 넣은 개수를 돌려줘요. */
export async function addHolidays(rows, user) {
  if (!S.isEditor(user)) throw new Error('편집 권한자 이상만 할 수 있어요.');
  if (!rows.length) return 0;
  const dates = rows.map(r => r.date).sort();
  const snap = await F.getDocs(F.query(F.collection(db, S.COL.events), F.where('date', '>=', dates[0]), F.where('date', '<=', dates.at(-1))));
  const have = new Set(mapDocs(snap).filter(e => e.kind === 'holiday').map(e => `${e.date}|${e.title}`));
  const todo = rows.filter(r => !have.has(`${r.date}|${r.title}`));
  for (let i = 0; i < todo.length; i += 200) {             // 한 묶음은 500개까지라서 나눠요 (일정 + 이력 = 2개씩)
    const batch = F.writeBatch(db);
    for (const r of todo.slice(i, i + 200)) {
      const ref = F.doc(F.collection(db, S.COL.events));
      const ev = S.normalizeEvent({ kind: 'holiday', title: r.title, holidayType: r.holidayType, date: r.date, docSync: { weekly: false, monthly: false } });
      const now = F.serverTimestamp();
      batch.set(ref, { ...ev, createdBy: user.id, createdByName: user.name, createdAt: now, updatedBy: user.id, updatedByName: user.name, updatedAt: now, lastChange: null, docState: null });
      audit(batch, user, { action: 'create', col: S.COL.events, docId: ref.id, label: ev.title, after: ev, summary: `${ev.title} 등록 (학사일정 일괄)` });
    }
    await batch.commit();
  }
  return todo.length;
}

/* ---------- 수정 이력 ---------- */
/* 최신순으로 n개씩. after: 앞 페이지의 마지막 문서(snapshot) */
export async function auditPage(n = 50, after = null) {
  const parts = [F.collection(db, S.COL.audit), F.orderBy('at', 'desc')];
  if (after) parts.push(F.startAfter(after));
  parts.push(F.limit(n));
  const snap = await F.getDocs(F.query(...parts));
  return { list: mapDocs(snap), last: snap.docs.at(-1) || null, more: snap.size === n };
}

export function watchRecentAudit(n, cb) {
  return F.onSnapshot(F.query(F.collection(db, S.COL.audit), F.orderBy('at', 'desc'), F.limit(n)),
    (snap) => cb(mapDocs(snap)), (e) => { console.error(e); cb([]); });
}

export function watchDocs(cb) {
  return F.onSnapshot(F.doc(db, S.COL.settings, 'docs'), (snap) => cb(snap.exists() ? snap.data() : null), () => cb(null));
}
