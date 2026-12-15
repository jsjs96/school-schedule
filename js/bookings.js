/* 특별실 직접 예약 ("+ 특별실 예약") 저장·삭제
   - 일정에서 만든 예약(ev_일정id)은 events.js가 일정과 함께 다뤄요. 여기서는 eventId가 없는 예약만 고쳐요.
   - 예약 + 수정 이력을 한 묶음으로 저장해요. 여러 주 반복은 groupId로 묶어요. */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [{ db, F }, S] = await Promise.all([import(`./firebase.js?v=${V}`), import(`./schema.js?v=${V}`)]);

const col = () => F.collection(db, S.COL.bookings);
const auditRef = () => F.doc(F.collection(db, S.COL.audit));
const mapDocs = (snap) => snap.docs.map(d => ({ id: d.id, ...d.data() }));
const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const label = (b) => `${b.roomName} ${md(b.date)} ${b.p1 === b.p2 ? b.p1 : `${b.p1}~${b.p2}`}교시 ${b.title}`;
const clean = ({ id, createdAt, updatedAt, ...rest }) => rest;
function audit(batch, user, action, id, before, after, summary) {
  batch.set(auditRef(), { ...S.auditEntry({ user, action, col: S.COL.bookings, docId: id, label: (after || before).title, before, after }), summary, at: F.serverTimestamp() });
}

/* 날짜 범위의 예약 지켜보기 */
export function watchBookings(from, to, cb) {
  return F.onSnapshot(F.query(col(), F.where('date', '>=', from), F.where('date', '<=', to)),
    (snap) => cb(mapDocs(snap)), (e) => { console.error(e); cb(null); });
}

/* 겹침 미리 보기: 날짜마다 그날 예약을 읽어 겹치는 것들 */
export async function conflicts(input, dates, ignoreId = null, ctx = null) {
  const out = [];
  const TD = ctx ? await import(`./timetable-data.js?v=${V}`) : null;
  for (const date of dates) {
    const snap = await F.getDocs(F.query(col(), F.where('date', '==', date)));
    const lessons = TD ? await TD.lessonBookingsOn(date, ctx.settings, ctx.rooms).catch(() => []) : [];
    const c = S.bookingConflicts({ ...input, date }, [...mapDocs(snap), ...lessons], ignoreId);
    if (c.length) out.push({ date, list: c });
  }
  return out;
}

/* input: { roomId, roomName, p1, p2, title, grades, memo }, dates: 날짜들 */
export async function createBookings(input, dates, user) {
  const batch = F.writeBatch(db);
  const groupId = dates.length > 1 ? F.doc(col()).id : null;
  const now = F.serverTimestamp();
  for (const date of dates) {
    const ref = F.doc(col());
    const b = { roomId: input.roomId, roomName: input.roomName, date, p1: input.p1, p2: input.p2, title: input.title.trim(), grades: input.grades || [], memo: input.memo || '', eventId: null, groupId, createdBy: user.id, createdByName: user.name };
    batch.set(ref, { ...b, createdAt: now, updatedAt: now });
    audit(batch, user, 'create', ref.id, null, b, `특별실 예약 ${label(b)}`);
  }
  await batch.commit();
  return dates.length;
}

export async function updateBooking(old, input, user) {
  if (old.eventId) throw new Error('일정에서 만든 예약은 일정에서 고쳐 주세요.');
  if (!S.can(user, 'booking.edit', old)) throw new Error('예약한 사람과 편집 권한자만 고칠 수 있어요.');
  const before = clean(old);
  const after = { ...before, ...input, title: input.title.trim() };
  if (!Object.keys(S.diffFields(before, after)).length) return false;
  const batch = F.writeBatch(db);
  batch.update(F.doc(col(), old.id), { ...input, title: after.title, updatedAt: F.serverTimestamp() });
  audit(batch, user, 'update', old.id, before, after, `특별실 예약 수정 ${label(after)}`);
  await batch.commit();
  return true;
}

export async function groupSize(groupId) {
  if (!groupId) return 1;
  return (await F.getDocs(F.query(col(), F.where('groupId', '==', groupId)))).size;
}

export async function deleteBooking(old, user, { group = false } = {}) {
  if (old.eventId) throw new Error('일정에서 만든 예약은 일정을 지우면 같이 지워져요.');
  if (!S.can(user, 'booking.edit', old)) throw new Error('예약한 사람과 편집 권한자만 지울 수 있어요.');
  const list = group && old.groupId ? mapDocs(await F.getDocs(F.query(col(), F.where('groupId', '==', old.groupId)))) : [old];
  const batch = F.writeBatch(db);
  for (const b of list) {
    batch.delete(F.doc(col(), b.id));
    audit(batch, user, 'delete', b.id, clean(b), null, `특별실 예약 삭제 ${label(b)}`);
  }
  await batch.commit();
  return list.length;
}
