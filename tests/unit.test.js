// js/schema.js 순수 함수 시험 (Firebase 없이 돌아가요): node --test unit.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/schema.js';

const set = S.defaultSettings(2027);

test('날짜: 요일·월요일·문서 날짜 칸', () => {
  assert.equal(S.weekday('2027-03-02'), 2);                 // 2027-03-02 화요일
  assert.equal(S.mondayOf('2027-03-07'), '2027-03-01');     // 일요일 → 그 주 월요일
  assert.equal(S.docDateLabel('2027-03-02'), '3/2(화)');
  assert.equal(S.docDateLabel('2027-03-31'), '3/31(수)');
  assert.equal(S.docDateLabel('2027-04-02'), '4/2(금)');
  assert.equal(S.schoolYearOf('2028-02-10'), 2027);
  assert.equal(S.schoolYearOf('2027-03-01'), 2027);
  assert.ok(S.isValidYmd('2028-02-29'));
  assert.ok(!S.isValidYmd('2027-02-29'));
});

test('주 번호: 학년도 1주 = 첫 주 월요일, 2학기 주 번호', () => {
  assert.equal(S.weekNo('2027-03-02', set), 1);
  assert.equal(S.weekNo('2027-03-09', set), 2);
  assert.equal(S.weekMonday(2, set), '2027-03-08');
  assert.deepEqual(S.semesterWeek('2027-03-10', set), { semester: 1, week: 2 });
  assert.deepEqual(S.semesterWeek('2027-08-24', set), { semester: 2, week: 1 });
  assert.ok(S.inVacation('2027-08-01', set));
  assert.ok(!S.inVacation('2027-08-23', set));
});

test('교시 계산: 교시·종일·시각 직접 입력', () => {
  assert.deepEqual(S.eventPeriods({ type: 'period', p1: 6, p2: 7 }, set), [6, 7]);
  assert.deepEqual(S.eventPeriods({ type: 'allDay' }, set), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(S.eventPeriods({ type: 'allDay' }, { ...set, allDayPeriods: 8 }), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(S.eventPeriods({ type: 'clock', start: '14:00', end: '15:00' }, set), [6]);            // 경계만 닿으면 겹침 아님
  assert.deepEqual(S.eventPeriods({ type: 'clock', start: '13:50', end: '15:10' }, set), [5, 6, 7]);
  assert.deepEqual(S.eventPeriods({ type: 'clock', start: '12:20', end: '13:20' }, set), []);   // 점심시간
});

test('표시 형식: 시간·문서 한 줄', () => {
  assert.equal(S.timeLabel({ type: 'period', p1: 6, p2: 7 }, set), '14:10~15:40 (6~7교시)');
  assert.equal(S.timeLabel({ type: 'period', p1: 7, p2: 7 }, set), '15:00~15:40 (7교시)');
  assert.equal(S.timeLabel({ type: 'allDay' }, set), '종일');
  const ev = S.normalizeEvent({ title: '학부모 총회', date: '2027-03-09', time: { type: 'period', p1: 6, p2: 7 }, place: { type: 'room', roomId: 'r1' } });
  assert.equal(S.docLine(ev, set, '강당'), '14:10~15:40(6~7교시) 학부모 총회(강당)');
  assert.equal(S.docLine({ title: '진단평가', time: { type: 'allDay' }, place: { type: 'none' } }, set), '진단평가');
});

test('일정 정리·검사', () => {
  const ev = S.normalizeEvent({ title: ' 생존수영 ', date: '2027-03-10', grades: ['3', 3], classImpact: 'drop', time: { type: 'period', p1: '1', p2: '4' } });
  assert.equal(ev.title, '생존수영');
  assert.deepEqual(ev.grades, [3]);
  assert.equal(ev.classImpact, 'drop');
  assert.deepEqual(ev.time, { type: 'period', p1: 1, p2: 4 });
  assert.deepEqual(ev.docSync, { weekly: true, monthly: false });
  assert.deepEqual(S.validateEvent(ev, set), []);

  const noGrade = S.normalizeEvent({ title: '교직원 연수', date: '2027-03-10', classImpact: 'drop' });
  assert.equal(noGrade.classImpact, null);                    // 학년이 없으면 수업 처리 없음

  const holiday = S.normalizeEvent({ kind: 'holiday', title: '삼일절', date: '2027-03-01', grades: [1] });
  assert.deepEqual(holiday.grades, []);
  assert.deepEqual(holiday.docSync, { weekly: false, monthly: false });

  const bad = S.normalizeEvent({ title: '', date: '2027-02-30', time: { type: 'period', p1: 5, p2: 3 } });
  assert.equal(S.validateEvent(bad, set).length, 3);
});

test('권한', () => {
  const ev = { createdBy: 'u1' };
  assert.ok(S.canEditEvent({ id: 'u1', role: 'user' }, ev));
  assert.ok(!S.canEditEvent({ id: 'u2', role: 'user' }, ev));
  assert.ok(S.canEditEvent({ id: 'u2', role: 'editor' }, ev));
  assert.ok(S.canEditEvent({ id: 'u3', role: 'admin' }, ev));
  assert.ok(!S.canEditEvent(null, ev));
});

test('특별실 예약: 일정에서 만들기·겹침', () => {
  const ev = S.normalizeEvent({ title: '학부모 총회', date: '2027-03-09', time: { type: 'period', p1: 6, p2: 7 }, place: { type: 'room', roomId: 'hall' } });
  const b = S.bookingFromEvent('e1', ev, set, '강당');
  assert.deepEqual(b, { roomId: 'hall', roomName: '강당', date: '2027-03-09', p1: 6, p2: 7, title: '학부모 총회', grades: [], eventId: 'e1' });
  assert.equal(S.bookingIdForEvent('e1'), 'ev_e1');
  const others = [
    { id: 'a', roomId: 'hall', date: '2027-03-09', p1: 7, p2: 8 },
    { id: 'b', roomId: 'hall', date: '2027-03-09', p1: 1, p2: 5 },
    { id: 'c', roomId: 'sci', date: '2027-03-09', p1: 6, p2: 6 },
    { id: 'ev_e1', roomId: 'hall', date: '2027-03-09', p1: 6, p2: 7 }
  ];
  assert.deepEqual(S.bookingConflicts(b, others, 'ev_e1').map(x => x.id), ['a']);
  assert.equal(S.bookingFromEvent('e2', { ...ev, place: { type: 'none' } }, set), null);
});

test('수정 이력: 바뀐 것만, 비밀번호는 가림', () => {
  const before = { title: '학부모 총회', date: '2027-03-10', updatedAt: 1 };
  const after = { title: '학부모 총회', date: '2027-03-09', updatedAt: 2 };
  const a = S.auditEntry({ user: { id: 'u1', name: '김교무' }, action: 'update', col: 'events', docId: 'e1', label: '학부모 총회', before, after });
  assert.deepEqual(a.changes, { date: { from: '2027-03-10', to: '2027-03-09' } });
  assert.equal(a.summary, '학부모 총회 날짜 변경 3/10 → 3/9');
  assert.equal(a.date, '2027-03-09');

  const pw = S.auditEntry({ user: { id: 'u1', name: '김교무' }, action: 'update', col: 'staff', docId: 's1', label: '한결', before: { pw: '0000' }, after: { pw: '1234' } });
  assert.deepEqual(pw.changes.pw, { from: '****', to: '****' });
  assert.equal(pw.summary, '한결 비밀번호 변경');

  const del = S.auditEntry({ user: { id: 'u1', name: '김교무' }, action: 'delete', col: 'staff', docId: 's1', label: '한결', before: { name: '한결', pw: '1234' } });
  assert.deepEqual(del.before, { name: '한결' });
  assert.equal(S.auditSummary('update', '동아리 발대식', { place: {}, title: {} }), '동아리 발대식 장소·제목 수정');
});

test('기본값 모양', () => {
  assert.equal(set.periods.length, 8);
  assert.equal(S.defaultRooms().length, 8);
  assert.deepEqual(S.defaultDocSettings().weeklyDocIds, {});
  assert.equal(S.newStaff({ name: ' 한결 ' }).name, '한결');
  assert.equal(S.newStaff({ name: '한결' }).mustChangePw, true);
});

test('권한 표: can()', () => {
  const user = { id: 'u1', role: 'user' }, editor = { id: 'u2', role: 'editor' }, admin = { id: 'u3', role: 'admin' };
  assert.ok(S.can(user, 'event.create'));
  assert.ok(S.can(user, 'event.edit', { createdBy: 'u1' }));
  assert.ok(!S.can(user, 'event.delete', { createdBy: 'u9' }));
  assert.ok(S.can(editor, 'event.delete', { createdBy: 'u9' }));
  assert.ok(!S.can(user, 'holiday.edit') && S.can(editor, 'holiday.edit'));
  assert.ok(S.can(user, 'timetable.edit', { teacherId: 'u1' }) && !S.can(user, 'timetable.edit', { teacherId: 'u5' }));
  assert.ok(!S.can(editor, 'admin') && S.can(admin, 'admin'));
  assert.ok(!S.can(null, 'event.create'));
});

test('새 비밀번호 검사·기기 이름', () => {
  assert.equal(S.checkNewPw('12'), '비밀번호는 숫자 4자리예요.');
  assert.match(S.checkNewPw('0000', '0000'), /0000이 아닌/);
  assert.match(S.checkNewPw('1234', '1235'), /달라요/);
  assert.equal(S.checkNewPw('1234', '1234'), '');
  assert.equal(S.deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148'), '휴대폰');
  assert.equal(S.deviceLabel('Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit Safari'), '패드');
  assert.equal(S.deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', 5), '패드');
  assert.equal(S.deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120'), 'PC');
});

test('3단계: 범위·장소·학년 표시, 여러 날, 휴일 권한, 근무상황', () => {
  assert.equal(S.scopeKey({ kind: 'holiday' }), 'holiday');
  assert.equal(S.scopeKey({ kind: 'duty' }), 'duty');
  assert.equal(S.scopeKey({ kind: 'event', scope: 'grade' }), 'grade');
  const rooms = [{ id: 'hall', name: '강당' }];
  assert.equal(S.placeLabel({ type: 'room', roomId: 'hall' }, rooms), '강당');
  assert.equal(S.placeLabel({ type: 'text', text: '수영장' }), '수영장');
  assert.equal(S.placeLabel({ type: 'none' }), '');
  assert.equal(S.gradesLabel([1, 2, 3, 4, 5, 6]), '전 학년');
  assert.equal(S.gradesLabel([3, 4]), '3·4학년');
  assert.equal(S.gradesLabel([]), '');
  assert.deepEqual(S.dateRange('2027-03-12', '2027-03-15'), ['2027-03-12', '2027-03-15']);       // 토·일 빼기
  assert.deepEqual(S.dateRange('2027-03-12', '2027-03-15', false).length, 4);
  assert.deepEqual(S.dateRange('2027-03-13', '2027-03-13'), ['2027-03-13']);                     // 하루면 토요일도 그대로
  assert.deepEqual(S.dateRange('2027-03-12', '2027-03-01'), ['2027-03-12']);                     // 끝이 앞이면 하루
  // 휴일은 작성자라도 일반이면 못 고쳐요
  assert.ok(!S.can({ id: 'u1', role: 'user' }, 'event.edit', { kind: 'holiday', createdBy: 'u1' }));
  assert.ok(S.can({ id: 'u2', role: 'editor' }, 'event.edit', { kind: 'holiday', createdBy: 'u1' }));
  // 근무상황 제목·문서 줄·검사
  const d = S.normalizeEvent({ kind: 'duty', dutyStaffId: 's', dutyStaffName: '박서윤', dutyType: '연가', date: '2027-03-09' });
  assert.equal(d.title, '박서윤 연가');
  assert.equal(S.docLine(d, set), '박서윤 연가');
  assert.deepEqual(S.validateEvent(S.normalizeEvent({ kind: 'duty', dutyStaffName: '박서윤', date: '2027-03-09' }), set), ['근무상황 대상자를 골라 주세요.']);
  // 휴일은 종일·장소 없음으로 고정
  const h = S.normalizeEvent({ kind: 'holiday', title: '개교기념일', date: '2027-05-10', time: { type: 'period', p1: 1, p2: 2 }, place: { type: 'room', roomId: 'hall' } });
  assert.deepEqual([h.time.type, h.place.type], ['allDay', 'none']);
  // 수정 이력 요약: lastChange는 비교에서 빼요
  assert.deepEqual(S.diffFields({ title: 'a', lastChange: 1 }, { title: 'a', lastChange: 2 }), {});
});

test('이번 주 일정: 몇 주·날짜 범위·알림 문구', () => {
  assert.equal(S.monthWeekLabel('2027-03-08'), '3월 2주');
  assert.equal(S.monthWeekLabel('2027-03-29'), '3월 5주');                 // 주간계획 탭: 3/29~4/2 = 3월 5주
  assert.equal(S.rangeLabel('2027-03-08'), '3월 8일 – 12일');
  assert.equal(S.rangeLabel('2027-03-29'), '3월 29일 – 4월 2일');
  assert.deepEqual(S.semesterWeek('2027-03-08', set), { semester: 1, week: 2 });
  const n = (from, to) => S.noticeText({ summary: S.auditSummary('update', '학부모 총회', { date: { from, to } }) });
  assert.equal(n('2027-03-10', '2027-03-09'), '학부모 총회가 3/10 → 3/9로 바뀌었어요');
  assert.equal(n('2027-03-09', '2027-03-10'), '학부모 총회가 3/9 → 3/10으로 바뀌었어요');
  assert.equal(n('2027-03-02', '2027-03-03'), '학부모 총회가 3/2 → 3/3으로 바뀌었어요');
  assert.equal(n('2027-03-02', '2027-03-07'), '학부모 총회가 3/2 → 3/7로 바뀌었어요');
  assert.equal(S.noticeText({ summary: S.auditSummary('update', '현장체험학습', { date: { from: '2027-03-02', to: '2027-03-04' } }) }), '현장체험학습이 3/2 → 3/4로 바뀌었어요');
  assert.equal(S.noticeText({ summary: '협의회 시간·장소 수정' }), '협의회 시간·장소 수정');
});

test('관리자: 학교 설정 검사', () => {
  assert.deepEqual(S.validateSettings(set), []);
  const bad = (patch) => S.validateSettings({ ...set, ...patch });
  assert.deepEqual(bad({ firstMonday: '2027-03-02' }), ['1학기 첫 주는 월요일 날짜로 골라 주세요.']);
  assert.deepEqual(bad({ sem2Monday: '2027-02-22' }), ['2학기 첫 주는 1학기 첫 주보다 뒤여야 해요.']);
  assert.deepEqual(bad({ allDayPeriods: 9 }), ['종일 행사 교시는 1~8 사이여야 해요.']);
  const ps = structuredClone(set.periods); ps[0].end = '08:50';
  assert.deepEqual(bad({ periods: ps }), ['1교시는 끝나는 시각이 시작보다 늦어야 해요.']);
  const ps2 = structuredClone(set.periods); ps2[1].start = '09:30';
  assert.deepEqual(bad({ periods: ps2 }), ['2교시가 앞 교시와 겹쳐요.']);
  assert.deepEqual(bad({ vacations: [{ name: '여름방학', start: '2027-08-22', end: '2027-07-24' }] }), ['여름방학 날짜를 확인해 주세요.']);
  assert.deepEqual(bad({ subjects: [{ id: 'a', name: '과학' }, { id: 'b', name: '과학' }] }), ['같은 과목이 두 번 있어요.']);
  assert.deepEqual(bad({ depts: ['교무부', ''] }), ['빈 부서 이름이 있어요.']);
  assert.equal(S.newSubjectId(['sci', 's3', 's4']), 's5');
  assert.equal(S.newSubjectId(['s1']), 's2');
  const n = S.nextYearSettings(set);
  assert.deepEqual([n.year, n.firstMonday, n.sem2Monday], [2028, '2028-02-28', '2028-08-21']);   // 2028-03-02 목요일 → 그 주 월요일
  assert.deepEqual(n.vacations[1], { name: '겨울방학', start: '2029-01-08', end: '2029-02-28' });
  assert.deepEqual(S.validateSettings(n), []);
  assert.equal(S.periodsText([3, 1, 2, 5]), '1~3, 5교시');
  assert.equal(S.periodsText([]), '없음');
});

test('관리자: 명단·휴일 붙여 넣기', () => {
  const r = S.parseStaffPaste('이름\t소속\t학년\t부서\n김교무\t교무부장\t\t교무부\n한결\t6학년 담임\t6학년\t연구부\n이하나, 1학년 담임, 1\n\n박서윤\t교과\t7\n최민수\t\t\t없는부\n한결\t중복', { depts: set.depts, existingNames: ['김교무'] });
  assert.deepEqual(r.rows, [
    { name: '한결', position: '6학년 담임', grade: 6, dept: '연구부' },
    { name: '이하나', position: '1학년 담임', grade: 1, dept: null }
  ]);
  assert.equal(r.errors.length, 4);
  assert.match(r.errors[0], /2째 줄: '김교무'은\(는\) 이미 명단에 있어요/);
  assert.match(r.errors[1], /학년은 1~6/);
  assert.match(r.errors[2], /없는 부서/);
  assert.match(r.errors[3], /'한결'은\(는\) 이미/);

  const h = S.parseHolidayPaste('3/1 삼일절\n*5/5 어린이날\n2027-06-03 개교기념일 재량휴업일\n9/14~9/16 추석 연휴\n1/1 신정\n엉터리\n2/30 없는날', 2027);
  assert.deepEqual(h.rows.map(x => `${x.date} ${x.title} ${x.holidayType}`), [
    '2027-03-01 삼일절 공휴일', '2027-05-05 어린이날 공휴일', '2027-06-03 개교기념일 재량휴업일 재량휴업일',
    '2027-09-14 추석 연휴 공휴일', '2027-09-15 추석 연휴 공휴일', '2027-09-16 추석 연휴 공휴일', '2028-01-01 신정 공휴일']);
  assert.equal(h.errors.length, 2);
  const p = S.parseHolidayPaste(S.HOLIDAY_PRESET[2027], 2027);
  assert.deepEqual(p.errors, []);
  assert.equal(p.rows.length, 19);
  assert.ok(p.rows.every(x => x.date >= '2027-03-01' && x.date <= '2028-02-29'));
});

test('특별실 활용: 하루 표·겹침·비어 있는 곳·이용률·예약 검사', () => {
  const rooms = [
    { id: 'hall', name: '강당', active: true, periods: [1, 2, 3, 4, 5, 6, 7, 8] },
    { id: 'sci', name: '과학실', active: true, periods: [1, 2, 3, 4, 5, 6] },
    { id: 'old', name: '다목적실', active: false, periods: [1, 2] },
    { id: 'gone', name: '옛 방', active: false, periods: [1] }
  ];
  const d = '2027-03-11';
  const bk = [
    { id: 'a', roomId: 'hall', date: d, p1: 3, p2: 4, title: '6학년 체육' },
    { id: 'b', roomId: 'sci', date: d, p1: 5, p2: 5, title: '4학년 실험' },
    { id: 'c', roomId: 'sci', date: d, p1: 5, p2: 6, title: '5학년 발명' },
    { id: 'd', roomId: 'old', date: d, p1: 1, p2: 1, title: '예전 예약' },
    { id: 'e', roomId: 'hall', date: '2027-03-12', p1: 1, p2: 8, title: '운동회' }
  ];
  const rows = S.roomDayRows(rooms, bk, d, 8);
  assert.deepEqual(rows.map(r => [r.room.name, r.hidden]), [['강당', false], ['과학실', false], ['다목적실', true]]);   // 예약 없는 숨긴 방은 빼요
  assert.deepEqual(rows[0].cells.map(c => c.list.length), [0, 0, 1, 1, 0, 0, 0, 0]);
  assert.deepEqual(rows[1].cells.map(c => c.conflict), [false, false, false, false, true, false, false, false]);
  assert.deepEqual(rows[1].cells.map(c => c.allowed), [true, true, true, true, true, true, false, false]);
  assert.deepEqual(S.freeRooms(rooms, bk, d, 5).map(r => r.id), ['hall']);
  assert.deepEqual(S.freeRooms(rooms, bk, d, 7).map(r => r.id), ['hall']);                   // 과학실은 7교시 예약 안 됨
  assert.deepEqual(S.freeRooms(rooms, bk, d, 3).map(r => r.id), ['sci']);
  const use = S.roomUsage(rooms, bk, ['2027-03-11', '2027-03-12']);
  assert.deepEqual(use.map(u => [u.room.id, u.used, u.total, u.pct]), [['hall', 10, 16, 63], ['sci', 2, 12, 17]]);   // 겹친 칸은 한 번만
  assert.deepEqual(S.validateBooking({ title: '실험', date: d, p1: 6, p2: 7 }, rooms[1]), ['과학실은(는) 7교시에 예약할 수 없어요 (1~6교시).']);
  assert.deepEqual(S.validateBooking({ title: ' ', date: d, p1: 3, p2: 2 }, rooms[0]), ['무엇에 쓰는지 써 주세요.', '교시를 확인해 주세요.']);
  assert.deepEqual(S.validateBooking({ title: '실험', date: d, p1: 1, p2: 2 }, rooms[1]), []);
  assert.ok(S.can({ id: 'u1', role: 'user' }, 'booking.edit', { createdBy: 'u1' }));
  assert.ok(!S.can({ id: 'u2', role: 'user' }, 'booking.edit', { createdBy: 'u1' }));
  assert.ok(S.can({ id: 'u2', role: 'editor' }, 'booking.edit', { createdBy: 'u1' }));
});

/* ---------- 7단계: 시간표 대조 ---------- */
const SUBS = [
  { id: 'sci', name: '과학', teacherId: 't1', teacherName: '박서윤' },
  { id: 'pe', name: '체육', teacherId: 't2', teacherName: '강민호' },
  { id: 'mus', name: '음악', teacherId: 't2', teacherName: '강민호' }
];
const BASES = {
  sci: { sem1: { '0-1': '3과학', '2-3': '3과학', '1-5': '6과학', '3-6': '5과학' }, sem2: { '0-1': '4과학' }, targets: { 3: 60, 5: 100 } },
  pe: { sem1: { '3-3': '5체육', '0-4': '1,2체육', '2-2': '3체육', '4-3': '4체육' }, sem2: {} },
  mus: { sem1: { '0-4': '5음악' }, sem2: {} }
};
const WEEKS = { sci: { weeks: { 2: { cells: { '3-3': '5과학', '3-6': 'x' }, closed: [], memo: '5과학 6교시 → 3교시 (과학실 점검)' } } } };
const EVS = [
  { id: 'h1', kind: 'holiday', title: '삼일절', date: '2027-03-01' },
  { id: 'e1', kind: 'event', title: '3학년 생존수영', date: '2027-03-10', time: { type: 'period', p1: 1, p2: 4 }, grades: [3], classImpact: 'drop' },
  { id: 'e2', kind: 'event', title: '4학년 안전교육', date: '2027-03-12', time: { type: 'period', p1: 3, p2: 3 }, grades: [4], classImpact: 'keep' },
  { id: 'e3', kind: 'event', title: '학부모 총회', date: '2027-03-09', time: { type: 'period', p1: 6, p2: 7 }, grades: [], classImpact: 'keep' },
  { id: 'd1', kind: 'duty', dutyType: '출장', dutyStaffId: 't1', dutyStaffName: '박서윤', date: '2027-03-09', time: { type: 'period', p1: 5, p2: 8 } }
];

test('시간표: 칸 글자 읽기와 검사', () => {
  assert.equal(S.parseTtCell('', '과학'), null);
  assert.deepEqual(S.parseTtCell(' x ', '과학'), { skip: true });
  assert.deepEqual(S.parseTtCell('3과학', '과학'), { grades: [3], label: '과학', text: '3과학' });
  assert.deepEqual(S.parseTtCell('2,1 체육', '체육'), { grades: [1, 2], label: '체육', text: '1,2체육' });
  assert.deepEqual(S.parseTtCell('5', '과학'), { grades: [5], label: '과학', text: '5과학' });
  assert.ok(S.parseTtCell('과학', '과학').error);
  assert.ok(S.parseTtCell('7과학', '과학').error);
  assert.equal(S.ttCellError('3체육', SUBS[0], SUBS), '체육은(는) 체육 시간표에 넣어 주세요.');
  assert.equal(S.ttCellError('x', SUBS[0], SUBS, false), "기초시간표에는 'x'를 쓰지 않아요. 비워 두세요.");
  assert.equal(S.ttCellError('x', SUBS[0], SUBS, true), '');
  assert.equal(S.ttCellError('3과학 실험', SUBS[0], SUBS), '');
  assert.equal(S.lunchAfter(set), 4);
  assert.equal(S.schoolYearEnd(set), '2028-02-29');
  assert.equal(S.ttWeekLabel(2, set), '2주차 · 3/8(월) ~ 3/12(금)');
  assert.deepEqual(S.cleanTtWeekEntry({ cells: { '0-1': '3과학', '0-2': ' ', '3-3': '5과학' }, closed: [2, 2], memo: ' ' }, BASES.sci.sem1), { cells: { '3-3': '5과학' }, closed: [2], memo: '' });
  assert.equal(S.cleanTtWeekEntry({ cells: { '0-1': '3과학' } }, BASES.sci.sem1), null);
});

test('시간표: 한 주 계산 (바뀐 칸, x, 행사로 빠짐, 겹침, 시수)', () => {
  const w = S.ttWeek({ settings: set, subjects: SUBS, bases: BASES, weeks: WEEKS, events: EVS, bookings: [], week: 2 });
  assert.equal(w.monday, '2027-03-08');
  assert.deepEqual(w.off, ['', '', '', '', '']);
  assert.deepEqual(w.hours, { sci: 3, pe: 4, mus: 1 });            // 3과학 빠짐·6교시 x / 3체육 빠짐 / 1,2체육은 2시간
  assert.equal(w.cells['3-3'].lessons.find(l => l.subjectId === 'sci').changed, true);
  assert.equal(w.cells['3-6'].lessons.length, 0);
  assert.deepEqual(w.dropped.map(l => [l.text, l.d, l.p]), [['3체육', 2, 2], ['3과학', 2, 3]]);
  assert.deepEqual(w.conflicts.map(c => [c.kind, c.d, c.p, c.grades]), [
    ['teacher', 0, 4, [1, 2, 5]],          // 강민호: 1,2체육 ↔ 5음악
    ['duty', 1, 5, [6]],                    // 박서윤 출장 중 6과학
    ['grade', 3, 3, [5]],                   // 5과학(바뀜) ↔ 5체육
    ['grade', 4, 3, [4]]                    // 4체육 ↔ 행사만 4학년 안전교육
  ]);
  assert.deepEqual(S.ttConflictText(w.conflicts[2]), { head: '5학년', body: '5과학 박서윤 (바뀜) ↔ 5체육 강민호' });
  assert.equal(S.ttConflictText(w.conflicts[3]).body, '4체육 강민호 ↔ 행사 4학년 안전교육 (행사만)');
  assert.ok(w.cells['3-3'].conflict && !w.cells['3-4'].conflict);
  assert.ok(!w.cells['1-6'].conflict);                              // 학년 없는 행사는 겹침이 아니에요
  assert.deepEqual(w.memos.map(m => m.subject.id), ['sci']);
  // 휴업 체크 → 그 과목 그날 수업은 시수에서 빠져요 (저장 전 미리 보기)
  const w2 = S.ttWeek({ settings: set, subjects: SUBS, bases: BASES, weeks: WEEKS, events: EVS, week: 2, override: { subjectId: 'sci', entry: { cells: {}, closed: [0] } } });
  assert.equal(w2.hours.sci, 2);                                    // 월 휴업으로 0-1 빠지고, 바꾼 칸이 없어 3-6 기초 그대로
  assert.ok(w2.cells['0-1'].lessons[0].closed);
  // 1주: 3/1 삼일절은 쉬는 날
  const w1 = S.ttWeek({ settings: set, subjects: SUBS, bases: BASES, weeks: WEEKS, events: EVS, week: 1 });
  assert.equal(w1.off[0], '삼일절');
  assert.equal(w1.cells['0-1'].lessons.length, 0);
  // 특별실 겹침도 목록에
  const w3 = S.ttWeek({ settings: set, subjects: [], events: [], week: 2, bookings: [
    { id: 'a', roomId: 'sci', roomName: '과학실', date: '2027-03-11', p1: 5, p2: 5, title: '4학년 실험', grades: [4] },
    { id: 'b', roomId: 'sci', roomName: '과학실', date: '2027-03-11', p1: 5, p2: 6, title: '5학년 발명', grades: [5] }] });
  assert.deepEqual(w3.conflicts.map(c => [c.kind, c.p, S.ttConflictText(c).head]), [['room', 5, '과학실 특별실 겹침']]);
});

test('시간표: 시수 현황 (오늘까지·학년말 예상·상태)', () => {
  const r = S.ttHours({ settings: set, subject: SUBS[0], base: BASES.sci, weekDoc: WEEKS.sci, events: EVS, today: '2027-03-12' });
  assert.deepEqual(Object.keys(r), ['3', '4', '5', '6']);
  assert.equal(r[3].done, 2);              // 3/3, 3/8 (3/1 삼일절, 3/10 생존수영)
  assert.equal(r[5].done, 2);              // 3/4, 3/11(바뀐 3교시)
  // 학년말 예상을 따로 세어 맞춰 봐요: 1학기 월·수, 방학·휴일·빠진 날 제외
  let n = 0;
  for (let d = '2027-03-01'; d < set.sem2Monday; d = S.addDays(d, 1)) {
    const wd = S.weekday(d);
    if ((wd === 1 || wd === 3) && !S.inVacation(d, set) && d !== '2027-03-01' && d !== '2027-03-10') n++;
  }
  assert.equal(r[3].total, n);
  assert.equal(r[3].target, 60);
  assert.equal(r[3].left, 58);
  assert.equal(r[3].status, n > 60 ? 'over' : n < 60 ? 'short' : 'ok');
  assert.equal(r[5].status, 'short');
  assert.equal(r[4].target, null);
  assert.equal(r[4].status, 'none');
  assert.ok(r[4].total > 10);             // 2학기 월요일 1교시 4과학
  assert.deepEqual(S.ttWeeklyCount(BASES.pe.sem1, '체육'), { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 });
  assert.ok(S.can({ id: 't1', role: 'user' }, 'timetable.edit', SUBS[0]));
  assert.ok(!S.can({ id: 't2', role: 'user' }, 'timetable.edit', SUBS[0]));
  assert.ok(S.can({ id: 'x', role: 'admin' }, 'timetable.edit', SUBS[0]));
});

/* ---------- 8단계: 구글 문서 연동 ---------- */
test('문서 연동: 날짜 칸 줄 만들기, 문서 줄 읽기, 줄 비교, 문서 ID', () => {
  const rooms = [{ id: 'hall', name: '강당' }];
  const E = (o) => ({ ...S.normalizeEvent({ date: '2027-03-09', ...o }), id: o.id });
  const evs = [
    E({ id: 'a', title: '학부모 총회', time: { type: 'period', p1: 6, p2: 7 }, place: { type: 'room', roomId: 'hall' }, docSync: { weekly: true, monthly: true }, dept: '교무부' }),
    E({ id: 'b', title: '6학년 진단평가', time: { type: 'period', p1: 1, p2: 3 }, docSync: { weekly: true, monthly: true }, dept: '연구부' }),
    E({ id: 'c', title: '안 넣는 일정', docSync: { weekly: false } }),
    E({ id: 'd', kind: 'duty', dutyStaffName: '박서윤', dutyType: '출장', memo: '교육청', time: { type: 'allDay' } }),
    E({ id: 'h', kind: 'holiday', title: '삼일절' })
  ];
  assert.deepEqual(S.docDayLines(evs, set, rooms), {
    weekly: { act: ['*6학년 진단평가', ' -1~3교시', '*학부모 총회', ' -6~7교시, 강당'], duty: ['*박서윤'] },
    monthly: { event: ['*6학년 진단평가(1~3교시)', '*학부모 총회(6~7교시, 강당)'], owner: ['', ''] },
    holidays: ['삼일절']
  });
  // 주간계획 두 줄 형식: 대상(직접 쓴 것 / 학년에서), 장소, 시각은 시작만, 여러 날은 첫날에만 기간
  const W = (o, span) => S.docActLines(E(o), set, rooms, span);
  assert.deepEqual(W({ title: '특수학급 놀이체육', time: { type: 'period', p1: 3, p2: 4 }, target: '특수교육대상학생', place: { type: 'text', text: '봉강관' } }), ['*특수학급 놀이체육', ' -3~4교시, 특수교육대상학생, 봉강관']);
  assert.deepEqual(W({ title: '신입생 예비 소집', time: { type: 'clock', start: '14:00', end: '15:00' }, target: '신입생', grades: [1], place: { type: 'classroom' } }), ['*신입생 예비 소집', ' -14:00, 신입생, 1학년 교실']);
  assert.deepEqual(W({ title: '학생 다모임', time: { type: 'period', p1: 5, p2: 5 }, grades: [3, 4, 5, 6], place: { type: 'text', text: '다목적실' } }), ['*학생 다모임', ' -5교시, 3~6학년, 다목적실']);
  assert.deepEqual(W({ title: '교육과정 수립', target: '전 교직원' }, { start: '2026-12-21', end: '2026-12-28' }), ['*교육과정 수립', ' -21일~28일, 전 교직원']);
  assert.deepEqual(W({ title: '겨울 캠프' }, { start: '2027-03-30', end: '2027-04-02' }), ['*겨울 캠프', ' -3/30~4/2']);
  assert.deepEqual(W({ title: '체육대회', grades: [1, 2, 3, 4, 5, 6] }), ['*체육대회', ' -전교생']);
  assert.deepEqual(W({ title: '안전 교육', grades: [1, 3] }), ['*안전 교육', ' -1·3학년']);
  assert.deepEqual(W({ title: '대청소' }), ['*대청소']);
  // 여러 날: 첫날만
  const g1 = E({ title: '수련회', groupId: 'g', date: '2027-03-09', target: '5학년' }), g2 = { ...g1, date: '2027-03-10' };
  const sp = { g: { start: '2027-03-09', end: '2027-03-10' } };
  assert.deepEqual(S.docDayLines([g1], set, rooms, sp).weekly.act, ['*수련회', ' -9일~10일, 5학년']);
  assert.deepEqual(S.docDayLines([g2], set, rooms, sp).weekly.act, []);
  // 월간계획 한 줄 형식 + 담당(일정마다 한 줄, 비우면 등록한 사람), 여러 날은 첫날에만 "~28일"
  const M = (o, span) => S.docMonthLine(E(o), set, rooms, span);
  assert.equal(M({ title: '특수학급놀이체육', time: { type: 'period', p1: 3, p2: 4 }, target: '특수교육대상학생', place: { type: 'text', text: '봉강관' } }), '*특수학급놀이체육(3~4교시, 특수교육대상학생, 봉강관)');
  assert.equal(M({ title: '안전점검의 날', place: { type: 'text', text: '각 교실' } }), '*안전점검의 날(각 교실)');
  assert.equal(M({ title: '운영 계획 수립', target: '전 교직원' }, { start: '2026-12-21', end: '2026-12-28' }), '*운영 계획 수립(~28일, 전 교직원)');
  assert.equal(M({ title: '캠프' }, { start: '2027-03-30', end: '2027-04-02' }), '*캠프(~4/2)');
  assert.equal(M({ title: '대청소' }), '*대청소');
  const mo = [{ ...E({ title: '나눔장터', time: { type: 'period', p1: 3, p2: 3 }, docSync: { monthly: true } }), createdByName: '윤덕범' },
    { ...E({ title: '시상', time: { type: 'clock', start: '10:30', end: '11:00' }, owner: '김지남', docSync: { monthly: true } }), createdByName: '박서윤' },
    { ...E({ title: '되돌아보기', time: { type: 'clock', start: '14:00', end: '15:00' }, owner: '김공선', docSync: { monthly: true } }) }];
  assert.deepEqual(S.docDayLines(mo, set, rooms).monthly, { event: ['*시상(10:30)', '*나눔장터(3교시)', '*되돌아보기(14:00)'], owner: ['김지남', '윤덕범', '김공선'] });
  assert.deepEqual(S.docDayLines([{ ...g2, docSync: { weekly: true, monthly: true } }], set, rooms, sp).monthly.event, []);
  assert.deepEqual(S.docDayLines([{ ...g1, docSync: { weekly: true, monthly: true } }], set, rooms, sp).monthly.event, ['*수련회(~10일, 5학년)']);
  assert.deepEqual(S.parseDocLine('*특수학급놀이체육(3~4교시, 특수교육대상학생, 봉강관)', set), { title: '특수학급놀이체육', time: { type: 'period', p1: 3, p2: 4 }, place: '봉강관', target: '특수교육대상학생' });
  assert.deepEqual(S.parseDocLine('*운영 계획 수립(~28일, 전 교직원)', set), { title: '운영 계획 수립', time: { type: 'allDay' }, place: '', target: '전 교직원' });
  assert.deepEqual(S.parseDocLine('*안전점검의 날(각 교실)', set), { title: '안전점검의 날', time: { type: 'allDay' }, place: '각 교실', target: '' });
  assert.deepEqual(S.parseDocLine('*특수 언어치료(2교시-3학년 하지혁, 3교시-4학년 김서영, 창의공작실)', set).title, '특수 언어치료');
  assert.equal(S.normalizeEvent({ title: 'a', owner: ' ' }).owner, null);
  // 근무상황: 출장만, 같은 시각·장소는 묶어요
  const D = (name, type, time, place) => E({ kind: 'duty', dutyStaffName: name, dutyStaffId: name, dutyType: type, time, place: place ? { type: 'text', text: place } : undefined });
  assert.deepEqual(S.docDutyLines([
    D('교감', '출장', { type: 'clock', start: '14:00', end: '16:40' }, '황금초'), D('김공선', '출장', { type: 'clock', start: '14:00', end: '16:40' }, '황금초'),
    D('최지상', '출장', { type: 'period', p1: 6, p2: 7 }, '순천올림픽기념관'), D('박서윤', '연가', { type: 'allDay' }), D('이하늘', '조퇴', { type: 'clock', start: '14:00', end: '16:40' })
  ], set, rooms), ['*교감, 김공선(14:00~16:40, 황금초)', '*최지상(14:10~15:40, 순천올림픽기념관)']);
  // 문서 → 앱
  assert.deepEqual(S.docItems(['*삼일절', '*놀이체육', ' -3~4교시, 특수교육대상학생, 봉강관', '', '*회의']), ['*삼일절', '*놀이체육 -3~4교시, 특수교육대상학생, 봉강관', '*회의']);
  assert.deepEqual(S.parseDocLine('*특수학급 놀이체육 -3~4교시, 특수교육대상학생, 봉강관', set), { title: '특수학급 놀이체육', time: { type: 'period', p1: 3, p2: 4 }, place: '봉강관', target: '특수교육대상학생' });
  assert.deepEqual(S.parseDocLine('*신입생 예비 소집 -14:00, 신입생, 1학년 교실', set), { title: '신입생 예비 소집', time: { type: 'clock', start: '14:00', end: '15:00' }, place: '1학년 교실', target: '신입생' });
  assert.deepEqual(S.parseDocLine('*교육과정 수립 -21일~28일, 전 교직원', set), { title: '교육과정 수립', time: { type: 'allDay' }, place: '', target: '전 교직원' });
  assert.deepEqual(S.parseDocDuty('*교감, 김공선(14:00~16:40, 황금초)'), { names: ['교감', '김공선'], time: { type: 'clock', start: '14:00', end: '16:40' }, place: '황금초' });
  assert.deepEqual(S.parseDocLine('14:10~15:40(6~7교시) 학부모 총회(강당)', set), { title: '학부모 총회', time: { type: 'period', p1: 6, p2: 7 }, place: '강당', target: '' });
  assert.deepEqual(S.parseDocLine('9:30~10:00 교직원 회의', set), { title: '교직원 회의', time: { type: 'clock', start: '09:30', end: '10:00' }, place: '', target: '' });
  assert.deepEqual(S.parseDocLine('현장체험학습(순천만)', set), { title: '현장체험학습', time: { type: 'allDay' }, place: '순천만', target: '' });
  assert.deepEqual(S.docLineDiff(['학부모 총회', '진단평가'], ['*삼일절', '학부모  총회', '과학의 날'], ['삼일절']), { added: ['과학의 날'], removed: ['진단평가'] });
  assert.deepEqual(S.docLineDiff(['*놀이체육', ' -3~4교시'], ['*성탄절', '*놀이체육', ' -3~5교시'], ['성탄절']), { added: ['*놀이체육 -3~5교시'], removed: ['*놀이체육 -3~4교시'] });
  // 대상: 비우면 null (예전 일정과 비교해도 바뀐 것으로 안 봐요)
  assert.equal(S.normalizeEvent({ title: 'a', target: '  ' }).target, null);
  assert.deepEqual(S.diffFields({ title: 'a' }, { title: 'a', target: null }), {});
  const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
  assert.equal(S.extractDocId(`https://docs.google.com/document/d/${id}/edit?tab=t.0`), id);
  assert.equal(S.extractDocId(` ${id} `), id);
  assert.equal(S.extractDocId(''), '');
  assert.equal(S.extractDocId('문서'), null);
  assert.equal(S.docStateFrom('done', true), 'done');
  assert.equal(S.docStateFrom('notfound', true), 'error');
  assert.equal(S.docStateFrom('done', false), null);
});

test('수업 장소: @특별실, 과목 기본 장소, 특별실 예약 모양, 예약과 겹침', () => {
  const rooms = [{ id: 'r1', name: '과학실' }, { id: 'r2', name: '강당' }];
  assert.deepEqual(S.parseTtCell('3과학@과학 실'), { grades: [3], label: '과학', text: '3과학', place: '과학실' });
  assert.ok(S.parseTtCell('3과학@').error);
  assert.match(S.ttCellError('3과학@수영장', { id: 'sci', name: '과학' }, [], true, rooms), /특별실 목록에 없어요/);
  assert.equal(S.ttCellError('3과학@교실', { id: 'sci', name: '과학' }, [], true, rooms), '');
  const st = S.defaultSettings(2027); st.subjects = [{ id: 'sci', name: '과학', teacherId: 't1' }];
  const bases = { sci: { roomId: 'r1', sem1: { '0-1': '3과학', '0-2': '3과학', '0-3': '4과학@교실', '1-1': '5과학@강당' } } };
  const { lessons, dates } = S.ttWeekLessons({ settings: st, subjects: st.subjects, bases, week: 2, rooms });
  assert.deepEqual(lessons.map(l => l.roomName), ['과학실', '과학실', '', '강당']);
  const bk = S.lessonBookings(lessons);
  assert.deepEqual(bk.map(b => [b.roomId, b.date, b.p1, b.p2, b.title]), [['r1', '2027-03-08', 1, 2, '3과학 수업'], ['r2', '2027-03-09', 1, 1, '5과학 수업']]);
  const w = S.ttWeek({ settings: st, subjects: st.subjects, bases, bookings: [{ id: 'x', roomId: 'r2', roomName: '강당', date: dates[1], p1: 1, p2: 2, title: '학부모 총회' }], week: 2, rooms });
  assert.deepEqual(w.conflicts.map(c => S.ttConflictText(c)), [{ head: '강당 특별실 겹침', body: '학부모 총회 ↔ 5과학 수업' }]);
});

test('v14: 찾기, 다른 해 같은 요일, 복사, 보강 빈 시간, 시수 경고', () => {
  const rooms = [{ id: 'hall', name: '강당' }];
  const E = (o) => ({ ...S.normalizeEvent({ date: '2027-03-09', ...o }), id: o.id, createdByName: o.by || '' });
  const list = [
    E({ id: 'a', title: '봄 운동회', place: { type: 'room', roomId: 'hall' }, grades: [1, 2, 3, 4, 5, 6], by: '김공선' }),
    E({ id: 'b', title: '학부모 총회', target: '학부모', by: '박서윤' }),
    E({ id: 'c', kind: 'duty', dutyStaffName: '최지상', dutyType: '출장', memo: '교육청' })
  ];
  assert.deepEqual(S.searchEvents(list, '운동회 강당', rooms).map(e => e.id), ['a']);
  assert.deepEqual(S.searchEvents(list, '학부모').map(e => e.id), ['b']);
  assert.deepEqual(S.searchEvents(list, '김공선').map(e => e.id), ['a']);
  assert.deepEqual(S.searchEvents(list, '최지상 출장').map(e => e.id), ['c']);
  assert.deepEqual(S.searchEvents(list, '봄운동회').map(e => e.id), ['a']);
  assert.equal(S.searchEvents(list, '').length, 3);
  assert.deepEqual(S.schoolYearRange(2027), { from: '2027-03-01', to: '2028-02-29' });
  assert.equal(S.shiftYearSameWeekday('2026-03-04', 1), '2027-03-03');       // 수 → 수
  assert.equal(S.weekday(S.shiftYearSameWeekday('2026-12-25', 1)), S.weekday('2026-12-25'));
  const cp = S.copyDraft({ ...list[0], docState: { weekly: 'done' }, createdBy: 'x', groupId: 'g' }, '2027-04-01');
  assert.equal(cp.date, '2027-04-01'); assert.equal(cp.title, '봄 운동회');
  assert.ok(!('id' in cp) && !('docState' in cp) && !('createdBy' in cp) && !('groupId' in cp));
  // 보강: 3학년 과학이 수 3교시에 행사로 빠짐 → 3학년·과학 선생님이 빈 시간
  const st = S.defaultSettings(2027);
  st.subjects = [{ id: 'sci', name: '과학', teacherId: 't1' }, { id: 'pe', name: '체육', teacherId: 't2' }];
  const bases = { sci: { sem1: { '2-3': '3과학', '0-1': '4과학' } }, pe: { sem1: { '0-2': '3체육' } } };
  const ev = { ...S.normalizeEvent({ title: '생존수영', date: '2027-03-10', grades: [3], classImpact: 'drop', time: { type: 'period', p1: 3, p2: 4 } }), id: 'e1' };
  const w = S.ttWeek({ settings: st, subjects: st.subjects, bases, events: [ev], week: 2 });
  assert.equal(w.dropped.length, 1);
  const slots = S.ttMakeupSlots(w, w.dropped[0], st).map(x => `${x.d}-${x.p}`);
  assert.ok(!slots.includes('0-1'), '과학 선생님 수업 중');
  assert.ok(!slots.includes('0-2'), '3학년 체육 중');
  assert.ok(!slots.includes('2-3') && !slots.includes('2-4'), '행사 시간');
  assert.ok(slots.includes('1-1') && slots.includes('4-6'));
  assert.ok(!slots.some(k => +k.split('-')[1] > 6), '6교시까지만');
  assert.deepEqual(S.ttHoursWarnings({ 3: { status: 'short', total: 58, target: 60, done: 2 }, 4: { status: 'ok' }, 5: { status: 'over', total: 40, target: 34, done: 1 }, 6: { status: 'none' } }),
    [{ grade: 3, status: 'short', total: 58, target: 60, done: 2 }, { grade: 5, status: 'over', total: 40, target: 34, done: 1 }]);
});

test('v16: 기간(spans)과 목표 채우면 멈춤(stops)', () => {
  const st = S.defaultSettings(2027);          // 1주 = 3/1(월)~, 이 시험에는 휴일이 없어요
  const sub = { id: 'gu', name: '국악', teacherId: 't1' };
  st.subjects = [sub];
  const sem1 = { '0-1': '3국악', '2-2': '3,4국악' };          // 3학년 주 2시간, 4학년 주 1시간
  const lessonsOf = (base, week, limits = null, weeks = {}) => S.ttWeekLessons({ settings: st, subjects: [sub], bases: { gu: base }, weeks, week, limits }).lessons.map(l => `${l.d}-${l.p}:${l.text}`);
  // 목표 5시간 + 멈춤 → 3주 월요일 1교시가 다섯 번째
  const base = { sem1, targets: { 3: 5 }, stops: { 3: true } };
  assert.deepEqual(S.ttLimits({ settings: st, subjects: [sub], bases: { gu: base } }), { gu: { 3: '2027-03-15#01' } });
  const lim = S.ttLimits({ settings: st, subjects: [sub], bases: { gu: base } });
  assert.deepEqual(lessonsOf(base, 3, lim), ['0-1:3국악', '2-2:4국악']);          // 수요일은 4학년만 남아요
  assert.deepEqual(lessonsOf(base, 4, lim), ['2-2:4국악']);
  assert.deepEqual(lessonsOf(base, 4), ['0-1:3국악', '2-2:3,4국악']);          // limits가 없으면 그대로
  // 행사로 빠진 시간은 세지 않아요 → 끝이 뒤로 밀려요
  const drop = { ...S.normalizeEvent({ title: '현장체험', date: '2027-03-08', grades: [3], classImpact: 'drop', time: { type: 'period', p1: 1, p2: 1 } }), id: 'd1' };
  assert.deepEqual(S.ttLimits({ settings: st, subjects: [sub], bases: { gu: base }, events: [drop] }), { gu: { 3: '2027-03-17#02' } });
  // 시수 현황: 목표만큼만 → 정상, 첫날·마지막 날
  const h = S.ttHours({ settings: st, subject: sub, base, weekDoc: null, events: [], today: '2027-03-09' });
  assert.equal(h[3].total, 5); assert.equal(h[3].status, 'ok'); assert.equal(h[3].stop, true);
  assert.equal(h[3].first, '2027-03-01'); assert.equal(h[3].last, '2027-03-15');
  assert.equal(S.ttHours({ settings: st, subject: sub, base: { sem1, targets: { 3: 5 } }, weekDoc: null, events: [], today: '2027-03-09' })[3].status, 'over');
  // 목표 0 + 멈춤 → 모두 빼요, 학년말까지 못 채우면 빼지 않아요(null)
  assert.deepEqual(S.ttLimits({ settings: st, subjects: [sub], bases: { gu: { sem1, targets: { 3: 0, 4: 999 }, stops: { 3: true, 4: true } } } }), { gu: { 3: '', 4: null } });
  // 기간: 4학년은 2~3주에만 (직접 쓴 칸은 기간 밖이어도 들어가요)
  const b2 = { sem1, spans: { 4: { from: 2, to: 3 } } };
  assert.deepEqual(lessonsOf(b2, 1), ['0-1:3국악', '2-2:3국악']);
  assert.deepEqual(lessonsOf(b2, 2), ['0-1:3국악', '2-2:3,4국악']);
  assert.deepEqual(lessonsOf(b2, 5, null, { gu: { weeks: { 5: { cells: { '1-1': '4국악' } } } } }), ['0-1:3국악', '1-1:4국악', '2-2:3국악']);
  assert.equal(S.ttInSpan({ spans: { 4: { from: 2, to: null } } }, 4, 30), true);
  assert.equal(S.ttInSpan({ spans: { 4: { from: 2, to: null } } }, 4, 1), false);
});
