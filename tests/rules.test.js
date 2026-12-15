// firestore.rules 시험 (Firestore 에뮬레이터 필요): npm run test:rules
import test, { before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, deleteDoc, getDoc, addDoc, collection, serverTimestamp } from 'firebase/firestore';
import * as S from '../js/schema.js';

let env, db;
const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-bonggang',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host, port: +port }
  });
  db = env.unauthenticatedContext().firestore();     // 앱은 Firebase Auth를 쓰지 않아요
});
after(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const set = S.defaultSettings(2027);
const user = { id: 'u1', name: '한결' };
const eventDoc = (o = {}) => ({ ...S.normalizeEvent({ title: '학부모 총회', date: '2027-03-09', time: { type: 'period', p1: 6, p2: 7 }, ...o }), createdBy: 'u1', createdByName: '한결' });

test('교직원: 추가·수정은 형식이 맞을 때만, 지우기는 안 됨', async () => {
  await assertSucceeds(setDoc(doc(db, 'staff/s1'), S.newStaff({ name: '한결', role: 'admin' })));
  await assertFails(setDoc(doc(db, 'staff/s2'), S.newStaff({ name: '', role: 'user' })));
  await assertFails(setDoc(doc(db, 'staff/s3'), S.newStaff({ name: '아무개', role: 'boss' })));
  await assertFails(setDoc(doc(db, 'staff/s4'), S.newStaff({ name: '아무개', pw: '12' })));
  await assertSucceeds(updateDoc(doc(db, 'staff/s1'), { pw: '1234', mustChangePw: false }));
  await assertFails(deleteDoc(doc(db, 'staff/s1')));
  await assertSucceeds(getDoc(doc(db, 'staff/s1')));
});

test('일정: 형식 검사, 작성자는 바꿀 수 없음', async () => {
  await assertSucceeds(setDoc(doc(db, 'events/e1'), eventDoc()));
  await assertFails(setDoc(doc(db, 'events/e2'), { ...eventDoc(), date: '3/9' }));
  await assertFails(setDoc(doc(db, 'events/e3'), { ...eventDoc(), kind: 'party' }));
  const { createdBy, ...noAuthor } = eventDoc();
  await assertFails(setDoc(doc(db, 'events/e4'), noAuthor));
  await assertSucceeds(updateDoc(doc(db, 'events/e1'), { date: '2027-03-10' }));
  await assertFails(updateDoc(doc(db, 'events/e1'), { createdBy: 'u2' }));
  await assertSucceeds(deleteDoc(doc(db, 'events/e1')));
});

test('특별실·예약', async () => {
  await assertSucceeds(setDoc(doc(db, 'rooms/r1'), S.defaultRooms()[0]));
  await assertFails(setDoc(doc(db, 'rooms/r2'), { name: '과학실' }));
  const b = S.bookingFromEvent('e1', eventDoc({ place: { type: 'room', roomId: 'r1' } }), set, '강당');
  await assertSucceeds(setDoc(doc(db, 'roomBookings', S.bookingIdForEvent('e1')), b));
  await assertFails(setDoc(doc(db, 'roomBookings/x'), { ...b, p1: 7, p2: 6 }));
});

test('설정: app·docs만, 지우기는 안 됨', async () => {
  await assertSucceeds(setDoc(doc(db, 'settings/app'), set));
  await assertSucceeds(setDoc(doc(db, 'settings/docs'), S.defaultDocSettings()));
  await assertFails(setDoc(doc(db, 'settings/other'), { a: 1 }));
  await assertFails(setDoc(doc(db, 'settings/app'), { ...set, year: '2027' }));
  await assertFails(deleteDoc(doc(db, 'settings/app')));
});

test('시간표', async () => {
  const id = S.ttDocId(2027, 'sci');
  await assertSucceeds(setDoc(doc(db, 'timetableBase', id), { year: 2027, subjectId: 'sci', sem1: { '0-1': '3과학' }, sem2: {}, targets: {} }));
  await assertSucceeds(setDoc(doc(db, 'timetableWeeks', id), { year: 2027, subjectId: 'sci', weeks: { '2': { cells: { '3-3': '5과학', '3-6': 'x' }, closed: [], memo: '' } } }));
  await assertFails(setDoc(doc(db, 'timetableWeeks', id), { year: 2027, subjectId: 'sci' }));
});

test('수정 이력: 추가만, 서버 시각만', async () => {
  const entry = S.auditEntry({ user, action: 'create', col: 'events', docId: 'e1', label: '학부모 총회' });
  const ref = await assertSucceeds(addDoc(collection(db, 'auditLog'), { ...entry, at: serverTimestamp() }));
  await assertFails(addDoc(collection(db, 'auditLog'), { ...entry, at: new Date() }));
  await assertFails(updateDoc(ref, { summary: '고침' }));
  await assertFails(deleteDoc(ref));
});

test('문서에서 바뀐 것(docChanges): 모양 확인', async () => {
  const ok = { date: '2027-03-09', docKind: 'weekly', field: 'act', appLines: [], docLines: ['방과후 설명회'], status: 'new' };
  await assertSucceeds(setDoc(doc(db, 'docChanges/weekly_act_2027-03-09'), ok));
  await assertSucceeds(updateDoc(doc(db, 'docChanges/weekly_act_2027-03-09'), { status: 'applied' }));
  await assertFails(setDoc(doc(db, 'docChanges/x'), { ...ok, docKind: 'sheet' }));
  await assertFails(setDoc(doc(db, 'docChanges/y'), { ...ok, status: 'done' }));
  await assertFails(setDoc(doc(db, 'docChanges/z'), { ...ok, docLines: 'a' }));
});

test('정해지지 않은 컬렉션은 막힘', async () => {
  await assertFails(setDoc(doc(db, 'random/x'), { a: 1 }));
  await assertFails(getDoc(doc(db, 'random/x')));
});
