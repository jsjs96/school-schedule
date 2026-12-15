/* 일정 저장·삭제·이력
   - 일정, 특별실 예약(ev_일정id), 수정 이력을 한 묶음(batch)으로 저장해요. 하나라도 실패하면 아무것도 저장되지 않아요.
   - 권한은 화면에서 확인하지만, 여기서도 한 번 더 확인해요. */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [{ db, F }, S] = await Promise.all([import(`./firebase.js?v=${V}`), import(`./schema.js?v=${V}`)]);

const evRef = (id) => F.doc(db, S.COL.events, id);
const bookingRef = (eventId) => F.doc(db, S.COL.bookings, S.bookingIdForEvent(eventId));
const auditRef = () => F.doc(F.collection(db, S.COL.audit));
const strip = (o) => { const { id, ...rest } = o || {}; return rest; };

/* 문서 연동: 저장한 뒤 그 날짜 칸을 다시 써요. 기다리지 않아요 (실패해도 일정은 저장돼 있어요) */
export function syncLater(dates, opts = {}) {
  import(`./docsync.js?v=${V}`).then(m => m.syncDates(dates, opts)).catch(e => console.error(e));
}

function stampAudit(batch, user, action, docId, label, before, after) {
  batch.set(auditRef(), { ...S.auditEntry({ user, action, col: S.COL.events, docId, label, before, after }), at: F.serverTimestamp() });
}

function putBooking(batch, id, ev, ctx, user, isNew) {
  const roomName = S.placeLabel(ev.place, ctx.rooms);
  const b = S.bookingFromEvent(id, ev, ctx.settings, roomName);
  if (b) {
    batch.set(bookingRef(id), { ...b, createdBy: user.id, createdByName: user.name, updatedAt: F.serverTimestamp(), ...(isNew ? { createdAt: F.serverTimestamp() } : {}) }, { merge: true });
  } else if (!isNew) {
    batch.delete(bookingRef(id));          // 특별실이 아니게 바뀌었으면 예약을 지워요 (없어도 괜찮아요)
  }
}

/* 특별실 겹침 미리 보기: 같은 날 예약 중 겹치는 것들 */
export async function roomConflicts(ev, ctx, ownEventId = null) {
  const roomName = S.placeLabel(ev.place, ctx.rooms);
  const target = S.bookingFromEvent(ownEventId || 'new', ev, ctx.settings, roomName);
  if (!target) return [];
  const snap = await F.getDocs(F.query(F.collection(db, S.COL.bookings), F.where('date', '==', ev.date)));
  const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  const lessons = await import(`./timetable-data.js?v=${V}`).then(m => m.lessonBookingsOn(ev.date, ctx.settings, ctx.rooms)).catch(() => []);
  return S.bookingConflicts(target, [...list, ...lessons], ownEventId ? S.bookingIdForEvent(ownEventId) : null);
}

/* 새 일정: 날짜가 여러 개면 날짜마다 문서를 만들고 groupId로 묶어요. 만든 id 목록을 돌려줘요. */
export async function createEvents(input, dates, ctx, user) {
  if (!S.can(user, 'event.create')) throw new Error('권한이 없어요.');
  if (input.kind === 'holiday' && !S.can(user, 'holiday.edit')) throw new Error('휴일은 편집 권한자만 넣을 수 있어요.');
  const batch = F.writeBatch(db);
  const groupId = dates.length > 1 ? F.doc(F.collection(db, S.COL.events)).id : null;
  const ids = [];
  for (const date of dates) {
    const ev = S.normalizeEvent({ ...input, date, groupId });
    const errs = S.validateEvent(ev, ctx.settings);
    if (errs.length) throw new Error(errs.join(' '));
    const ref = F.doc(F.collection(db, S.COL.events));
    const now = F.serverTimestamp();
    batch.set(ref, { ...ev, createdBy: user.id, createdByName: user.name, createdAt: now, updatedBy: user.id, updatedByName: user.name, updatedAt: now, lastChange: null, docState: null });
    putBooking(batch, ref.id, ev, ctx, user, true);
    stampAudit(batch, user, 'create', ref.id, ev.title, null, ev);
    ids.push(ref.id);
  }
  await batch.commit();
  syncLater(dates);
  return ids;
}

/* 일정 고치기 (그 날 하나만). before는 화면에 있던 문서({id, ...}) */
export async function updateEvent(id, input, ctx, user) {
  const cur = await F.getDoc(evRef(id));
  if (!cur.exists()) throw new Error('이미 지워진 일정이에요.');
  const before = cur.data();
  if (!S.can(user, 'event.edit', before)) throw new Error('작성자와 편집 권한자만 고칠 수 있어요.');
  const ev = S.normalizeEvent({ ...input, groupId: before.groupId });
  const errs = S.validateEvent(ev, ctx.settings);
  if (errs.length) throw new Error(errs.join(' '));
  const entry = S.auditEntry({ user, action: 'update', col: S.COL.events, docId: id, label: ev.title, before, after: ev });
  if (!Object.keys(entry.changes).length) return false;          // 바뀐 게 없어요
  const batch = F.writeBatch(db);
  const tail = entry.summary.startsWith(ev.title) ? entry.summary.slice(ev.title.length).trim() : entry.summary;
  batch.update(evRef(id), {
    ...ev, updatedBy: user.id, updatedByName: user.name, updatedAt: F.serverTimestamp(),
    lastChange: { text: tail, byName: user.name, at: F.serverTimestamp() },
    docState: null                                               // 문서에 다시 써야 해요
  });
  putBooking(batch, id, ev, ctx, user, false);
  batch.set(auditRef(), { ...entry, at: F.serverTimestamp() });
  await batch.commit();
  syncLater([before.date, ev.date]);
  return true;
}

/* 지우기. group=true면 같은 묶음(여러 날)을 모두 지워요. 지운 개수를 돌려줘요. */
export async function deleteEvent(id, user, { group = false } = {}) {
  const cur = await F.getDoc(evRef(id));
  if (!cur.exists()) return 0;
  const first = { id, ...cur.data() };
  if (!S.can(user, 'event.delete', first)) throw new Error('작성자와 편집 권한자만 지울 수 있어요.');
  let targets = [first];
  if (group && first.groupId) {
    const snap = await F.getDocs(F.query(F.collection(db, S.COL.events), F.where('groupId', '==', first.groupId)));
    targets = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(e => S.can(user, 'event.delete', e));
  }
  const batch = F.writeBatch(db);
  for (const e of targets) {
    batch.delete(evRef(e.id));
    batch.delete(bookingRef(e.id));
    stampAudit(batch, user, 'delete', e.id, e.title, strip(e), null);
  }
  await batch.commit();
  syncLater(targets.map(e => e.date), { groupIds: targets.map(e => e.groupId) });
  return targets.length;
}

/* 같은 묶음의 날짜 수 */
export async function groupSize(groupId) {
  if (!groupId) return 1;
  const snap = await F.getDocs(F.query(F.collection(db, S.COL.events), F.where('groupId', '==', groupId)));
  return snap.size;
}

/* 한 일정의 변경 이력 (최신순) */
export async function history(id) {
  const snap = await F.getDocs(F.query(F.collection(db, S.COL.audit), F.where('docId', '==', id)));
  return snap.docs.map(d => d.data()).sort((a, b) => (b.at?.toMillis?.() || 0) - (a.at?.toMillis?.() || 0));
}
