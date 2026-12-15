/* 봉강초 교무일정 — 데이터 구조(스키마)와 기본값, 계산 도우미
   - Firebase를 부르지 않는 순수 함수만 모아 두었어요. 화면 파일들이 이 파일을 가져다 써요.
   - 자세한 설명은 docs/data-model.md에 있어요. 구조를 바꾸면 두 곳을 함께 고쳐 주세요. */

/* ---------- 컬렉션 이름 ---------- */
export const COL = {
  staff: 'staff',                 // 교직원 명단 (로그인 비밀번호 포함)
  events: 'events',               // 일정·근무상황·휴일
  rooms: 'rooms',                 // 특별실 목록
  bookings: 'roomBookings',       // 특별실 예약 (일정에서 자동 + 직접 예약)
  settings: 'settings',           // settings/app, settings/docs
  ttBase: 'timetableBase',        // 과목별 기초시간표 (문서 id: 학년도_과목id)
  ttWeeks: 'timetableWeeks',      // 과목별 주별 변경 (문서 id: 학년도_과목id)
  audit: 'auditLog'               // 수정 이력 (추가만, 고치거나 지우지 않음)
};

export const ROLES = ['user', 'editor', 'admin'];
export const ROLE_LABEL = { user: '일반', editor: '편집 권한자', admin: '관리자' };

export const EVENT_KINDS = ['event', 'duty', 'holiday'];         // 일정 / 근무상황 / 휴일(공휴일·재량휴업일)
export const SCOPES = ['school', 'grade', 'dept'];               // 전교 / 학년 / 부서
export const SCOPE_LABEL = { school: '전교', grade: '학년', dept: '부서' };
export const TIME_TYPES = ['period', 'allDay', 'clock'];          // 교시 / 종일 / 시각 직접 입력
export const CLASS_IMPACT = ['drop', 'keep'];                     // 수업 빠짐 / 행사만
export const PLACE_TYPES = ['none', 'room', 'classroom', 'text'];
export const HOLIDAY_TYPES = ['공휴일', '재량휴업일'];
export const GRADES = [1, 2, 3, 4, 5, 6];
export const DAYS = ['월', '화', '수', '목', '금'];
export const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];

/* ---------- 기본값 (setup.html이 처음 한 번 넣어요. 이후에는 관리자 화면에서 고쳐요) ---------- */
export const DEFAULT_YEAR = 2027;

export function defaultSettings(year = DEFAULT_YEAR) {
  const y = year, ny = year + 1;
  return {
    year: y,
    schoolName: '봉강초등학교',
    periods: [
      { no: 1, start: '09:00', end: '09:40' },
      { no: 2, start: '09:50', end: '10:30' },
      { no: 3, start: '10:50', end: '11:30' },
      { no: 4, start: '11:40', end: '12:20' },
      { no: 5, start: '13:20', end: '14:00' },
      { no: 6, start: '14:10', end: '14:50' },
      { no: 7, start: '15:00', end: '15:40' },
      { no: 8, start: '15:50', end: '16:30' }
    ],
    lunch: { start: '12:20', end: '13:20' },
    allDayPeriods: 6,                       // 교시를 비운 "종일" 행사가 1~몇 교시를 덮는지 (관리자 설정)
    firstMonday: `${y}-03-01`,              // 1학기 1주 월요일
    sem2Monday: `${y}-08-23`,               // 2학기 1주 월요일
    vacations: [
      { name: '여름방학', start: `${y}-07-24`, end: `${y}-08-22` },
      { name: '겨울방학', start: `${ny}-01-08`, end: `${ny}-02-28` }
    ],
    depts: ['교무부', '연구부', '생활인권부', '방과후부'],
    dutyTypes: ['출장', '연가', '조퇴'],
    subjects: [                             // 교과 담당 (과목 수는 고정하지 않아요)
      { id: 'sci', name: '과학', teacherId: null },
      { id: 'eng', name: '영어', teacherId: null },
      { id: 'pe', name: '체육', teacherId: null },
      { id: 'mus', name: '음악', teacherId: null },
      { id: 'mor', name: '도덕', teacherId: null }
    ]
  };
}

export function defaultRooms() {
  const all = [1, 2, 3, 4, 5, 6, 7, 8], six = [1, 2, 3, 4, 5, 6];
  return [
    { name: '강당', location: '본관 1층', periods: all },
    { name: '과학실', location: '본관 2층', periods: six },
    { name: '컴퓨터실', location: '본관 3층', periods: all },
    { name: '음악실', location: '별관 1층', periods: six },
    { name: '도서실', location: '별관 2층', periods: all },
    { name: '시청각실', location: '본관 2층', periods: all },
    { name: '영어실', location: '본관 3층', periods: six },
    { name: '다목적실', location: '별관 1층', periods: all }
  ].map((r, i) => ({ ...r, order: i + 1, active: true, note: '' }));
}

/* 구글 문서 연동 설정 (settings/docs). 문서 ID와 앱스 스크립트 주소는 8단계에서 관리자 화면으로 넣어요.
   (저장소가 공개라 학교 문서 ID는 코드에 두지 않아요) */
export function defaultDocSettings() {
  return { gasUrl: '', monthlyDocId: '', weeklyDocIds: {}, lastSync: null, lastCheck: null };
}

export function newStaff({ name, position = '', role = 'user', pw = '0000', grade = null, dept = null, order = 999 }) {
  return { name: String(name).trim(), position, role, pw, pwVer: 0, mustChangePw: pw === '0000', grade, dept, order, active: true, lastSeen: null };
}

/* ---------- 날짜 도우미 ('YYYY-MM-DD' 문자열로 저장해요. 시간대 영향을 받지 않게 UTC로 계산) ---------- */
const DAY_MS = 86400000;
export const toDate = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const ymd = (dt) => dt.toISOString().slice(0, 10);
export const addDays = (s, n) => ymd(new Date(toDate(s).getTime() + n * DAY_MS));
export const weekday = (s) => toDate(s).getUTCDay();                  // 0=일 … 6=토
export const mondayOf = (s) => addDays(s, -((weekday(s) + 6) % 7));
export const isValidYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && ymd(toDate(s)) === s;

/* 문서의 날짜 칸 형식: 3/2(화) */
export const docDateLabel = (s) => { const d = toDate(s); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WEEKDAY_KO[d.getUTCDay()]})`; };

/* 학년도: 3월~다음 해 2월. 2028-02-10 → 2027 */
export const schoolYearOf = (s) => { const [y, m] = s.split('-').map(Number); return m >= 3 ? y : y - 1; };

/* 학년도 전체 주 번호 (첫 주 월요일 = 1주). 시간표 주별 입력의 키로 써요. */
export function weekNo(date, settings) {
  return Math.floor((toDate(mondayOf(date)) - toDate(mondayOf(settings.firstMonday))) / (7 * DAY_MS)) + 1;
}
export const weekMonday = (no, settings) => addDays(mondayOf(settings.firstMonday), (no - 1) * 7);

/* 화면에 쓰는 "1학기 2주" */
export function semesterWeek(date, settings) {
  const n = weekNo(date, settings), s2 = weekNo(settings.sem2Monday, settings);
  return n >= s2 ? { semester: 2, week: n - s2 + 1 } : { semester: 1, week: n };
}

export const inVacation = (date, settings) => (settings.vacations || []).some(v => date >= v.start && date <= v.end);

/* ---------- 시간(교시) 도우미 ---------- */
const toMin = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
export const isValidHm = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const periodMap = (settings) => Object.fromEntries((settings.periods || []).map(p => [p.no, p]));

/* 일정이 차지하는 교시 목록. 시간표 대조·특별실 겹침 계산에 써요.
   - 교시: p1~p2
   - 종일: 1~allDayPeriods
   - 시각 직접 입력: 시각이 조금이라도 겹치는 교시 */
export function eventPeriods(time, settings) {
  if (!time) return [];
  if (time.type === 'period') return range(time.p1, time.p2);
  if (time.type === 'allDay') return range(1, settings.allDayPeriods || 6);
  if (time.type === 'clock' && time.start && time.end) {
    const a = toMin(time.start), b = toMin(time.end);
    return (settings.periods || []).filter(p => toMin(p.start) < b && a < toMin(p.end)).map(p => p.no);
  }
  return [];
}

/* 화면 표시: "14:10~15:40 (6~7교시)" / "종일" / "14:00~15:00" */
export function timeLabel(time, settings) {
  if (!time || time.type === 'allDay') return '종일';
  if (time.type === 'clock') return `${time.start}~${time.end}`;
  const pm = periodMap(settings), a = pm[time.p1], b = pm[time.p2];
  const pp = time.p1 === time.p2 ? `${time.p1}교시` : `${time.p1}~${time.p2}교시`;
  return a && b ? `${a.start}~${b.end} (${pp})` : pp;
}

/* 같은 날 일정 정렬용 시작 시각(분). 종일은 맨 앞. */
export function startMinute(time, settings) {
  if (!time || time.type === 'allDay') return -1;
  if (time.type === 'clock') return toMin(time.start);
  const p = periodMap(settings)[time.p1];
  return p ? toMin(p.start) : time.p1 * 60;
}

/* 문서에 들어갈 한 줄: "14:10~15:40(6~7교시) 학부모 총회(강당)" */
export function docLine(ev, settings, roomName) {
  const t = ev.time && ev.time.type !== 'allDay' ? timeLabel(ev.time, settings).replace(' (', '(') + ' ' : '';
  if (ev.kind === 'duty') return `${t}${ev.title}${ev.memo ? `(${ev.memo})` : ''}`;
  const place = ev.place?.type === 'room' ? roomName : (ev.place?.type === 'text' ? ev.place.text : '');
  return `${t}${ev.title}${place ? `(${place})` : ''}`;
}

/* 일정의 색 구분: 전교·학년·부서·근무상황·휴일 */
export function scopeKey(ev) {
  if (ev.kind === 'holiday') return 'holiday';
  if (ev.kind === 'duty') return 'duty';
  return ev.scope || 'school';
}
export const SCOPE_KEY_LABEL = { school: '전교', grade: '학년', dept: '부서', duty: '근무상황', holiday: '휴일' };

/* 장소 이름: 특별실이면 rooms에서 이름을 찾아요 */
export function placeLabel(place, rooms = []) {
  if (!place) return '';
  if (place.type === 'room') return rooms.find(r => r.id === place.roomId)?.name || '특별실';
  if (place.type === 'classroom') return '교실';
  if (place.type === 'text') return place.text || '';
  return '';
}

/* 대상 학년 표시: [1..6] → '전 학년', [3,4] → '3·4학년' */
export function gradesLabel(grades = []) {
  if (!grades.length) return '';
  if (grades.length === 6) return '전 학년';
  return grades.join('·') + '학년';
}

/* 여러 날: 시작~끝 날짜 목록 (주말 빼기 선택) */
export function dateRange(start, end, skipWeekend = true) {
  const out = [];
  if (!isValidYmd(start)) return out;
  if (!isValidYmd(end) || end < start) end = start;
  for (let d = start; d <= end && out.length < 62; d = addDays(d, 1)) {
    const w = weekday(d);
    if (skipWeekend && (w === 0 || w === 6) && start !== end) continue;
    out.push(d);
  }
  return out;
}

/* ---------- 일정 문서 만들기·검사 ---------- */
/* 화면의 입력값 → Firestore에 저장할 일정 문서. 작성자·시각 필드는 저장할 때 db 쪽에서 붙여요. */
export function normalizeEvent(input) {
  const kind = input.kind || 'event';
  const t = kind === 'holiday' ? { type: 'allDay' } : (input.time || { type: 'allDay' });
  const time = t.type === 'period' ? { type: 'period', p1: +t.p1, p2: +t.p2 }
    : t.type === 'clock' ? { type: 'clock', start: t.start, end: t.end }
      : { type: 'allDay' };
  const grades = kind === 'event' ? [...new Set((input.grades || []).map(Number))].sort((a, b) => a - b) : [];
  const p = kind === 'holiday' ? { type: 'none' } : (input.place || { type: 'none' });
  const place = p.type === 'room' ? { type: 'room', roomId: p.roomId }
    : p.type === 'text' ? { type: 'text', text: String(p.text || '').trim() }
      : p.type === 'classroom' ? { type: 'classroom' } : { type: 'none' };
  return {
    kind,
    title: kind === 'duty' ? `${input.dutyStaffName || ''} ${input.dutyType || '출장'}`.trim() : String(input.title || '').trim(),
    date: input.date,
    groupId: input.groupId || null,                 // 여러 날 일정은 날짜마다 문서를 따로 만들고 groupId로 묶어요
    time,
    grades,                                         // [] = 학년 없음(학부모·교직원 행사)
    classImpact: grades.length ? (input.classImpact === 'drop' ? 'drop' : 'keep') : null,
    place,
    scope: kind === 'event' ? (input.scope || 'school') : null,
    dept: input.dept || null,
    dutyType: kind === 'duty' ? (input.dutyType || '출장') : null,
    dutyStaffId: kind === 'duty' ? (input.dutyStaffId || null) : null,
    dutyStaffName: kind === 'duty' ? (input.dutyStaffName || '') : null,
    holidayType: kind === 'holiday' ? (input.holidayType || '공휴일') : null,
    docSync: kind === 'holiday' ? { weekly: false, monthly: false }
      : { weekly: input.docSync?.weekly !== false, monthly: !!input.docSync?.monthly },
    memo: String(input.memo || '')
  };
}

/* 저장 전에 검사. 문제가 있으면 한국어 문장 목록을 돌려줘요. */
export function validateEvent(ev, settings) {
  const err = [];
  if (!EVENT_KINDS.includes(ev.kind)) err.push('종류가 올바르지 않아요.');
  if (!ev.title) err.push(ev.kind === 'holiday' ? '휴일 이름을 입력해 주세요.' : '제목을 입력해 주세요.');
  if (!isValidYmd(ev.date)) err.push('날짜가 올바르지 않아요.');
  const t = ev.time || {};
  if (!TIME_TYPES.includes(t.type)) err.push('시간 형식이 올바르지 않아요.');
  if (t.type === 'period') {
    const max = (settings?.periods || []).length || 8;
    if (!(Number.isInteger(t.p1) && Number.isInteger(t.p2) && t.p1 >= 1 && t.p2 <= max && t.p1 <= t.p2)) err.push('교시 범위가 올바르지 않아요.');
  }
  if (t.type === 'clock' && !(isValidHm(t.start) && isValidHm(t.end) && t.start < t.end)) err.push('시작·끝 시각을 확인해 주세요.');
  if (ev.grades.some(g => !GRADES.includes(g))) err.push('대상 학년은 1~6학년이에요.');
  if (ev.place.type === 'room' && !ev.place.roomId) err.push('특별실을 골라 주세요.');
  if (ev.place.type === 'room' && t.type === 'clock' && eventPeriods(t, settings).length === 0) err.push('특별실은 교시 시간 안에서만 예약할 수 있어요.');
  if (ev.kind === 'event' && !SCOPES.includes(ev.scope)) err.push('공유 범위를 골라 주세요.');
  if (ev.kind === 'duty' && !ev.dutyStaffId) err.push('근무상황 대상자를 골라 주세요.');
  return err;
}

/* ---------- 권한 ---------- */
export const canEditEvent = (user, ev) => !!user && (user.role === 'admin' || user.role === 'editor' || (ev.kind !== 'holiday' && ev.createdBy === user.id));
export const isAdmin = (user) => user?.role === 'admin';
export const isEditor = (user) => user?.role === 'editor' || user?.role === 'admin';

/* 화면에서 메뉴·버튼을 보일지 정할 때 써요. 규칙(firestore.rules)은 "누가"를 모르기 때문에 권한은 여기서 지켜요. */
export function can(user, action, target) {
  if (!user) return false;
  switch (action) {
    case 'event.create': return true;
    case 'event.edit': case 'event.delete': return canEditEvent(user, target || {});
    case 'holiday.edit': return isEditor(user);
    case 'booking.edit': return isEditor(user) || target?.createdBy === user.id;     // 직접 넣은 특별실 예약 (일정 예약은 일정 권한)                       // 학사일정(휴일)은 편집 권한자 이상
    case 'timetable.edit': return isAdmin(user) || target?.teacherId === user.id;   // 본인 과목만
    case 'admin': return isAdmin(user);
    default: return false;
  }
}

/* 비밀번호 규칙: 숫자 4자리, 0000은 안 돼요. 문제가 있으면 문장, 없으면 '' */
export function checkNewPw(pw, again) {
  if (!/^[0-9]{4}$/.test(pw || '')) return '비밀번호는 숫자 4자리예요.';
  if (pw === '0000') return '0000이 아닌 새 비밀번호를 정해 주세요.';
  if (again !== undefined && pw !== again) return '두 번 입력한 비밀번호가 달라요.';
  return '';
}

/* 명단의 "최근 접속"에 쓰는 기기 이름 */
export function deviceLabel(ua = '', touchPoints = 0) {
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || (/Macintosh/i.test(ua) && touchPoints > 1)) return '패드';   // 아이패드는 맥처럼 보여요
  if (/Mobi|iPhone|Android/i.test(ua)) return '휴대폰';
  return 'PC';
}

/* ---------- 특별실 예약 ---------- */
/* 일정에서 자동으로 만든 예약은 문서 id를 'ev_일정id'로 고정해요. 일정을 고치거나 지울 때 같이 고치거나 지우기 쉬워요. */
export const bookingIdForEvent = (eventId) => `ev_${eventId}`;

export function bookingFromEvent(eventId, ev, settings, roomName) {
  if (ev.place?.type !== 'room') return null;
  const ps = eventPeriods(ev.time, settings);
  if (!ps.length) return null;
  return {
    roomId: ev.place.roomId, roomName: roomName || '', date: ev.date,
    p1: Math.min(...ps), p2: Math.max(...ps), title: ev.title, grades: ev.grades || [], eventId
  };
}

/* 같은 특별실·같은 날 예약 중 교시가 겹치는 것들 */
export function bookingConflicts(target, bookings, ignoreId) {
  return bookings.filter(b => b.id !== ignoreId && b.roomId === target.roomId && b.date === target.date && b.p1 <= target.p2 && target.p1 <= b.p2);
}

/* ---------- 시간표 ---------- */
export const ttDocId = (year, subjectId) => `${year}_${subjectId}`;
export const cellKey = (dayIdx, period) => `${dayIdx}-${period}`;   // dayIdx 0=월 … 4=금, period 1~8

/* ---------- 수정 이력 ---------- */
/* 바뀐 필드만 [이전, 이후]로 모아요. 작성·수정 시각 같은 관리용 필드는 빼요. */
const SKIP = new Set(['createdAt', 'updatedAt', 'createdBy', 'createdByName', 'updatedBy', 'updatedByName', 'docState', 'lastChange']);
export function diffFields(before = {}, after = {}) {
  const out = {};
  for (const k of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    if (SKIP.has(k)) continue;
    const a = JSON.stringify(before?.[k] ?? null), b = JSON.stringify(after?.[k] ?? null);
    if (a !== b) out[k] = { from: before?.[k] ?? null, to: after?.[k] ?? null };
  }
  return out;
}

export const FIELD_LABEL = { title: '제목', date: '날짜', time: '시간', grades: '대상 학년', classImpact: '수업 처리', place: '장소', scope: '공유 범위', dept: '담당', role: '권한', pw: '비밀번호', dutyType: '근무 종류', dutyStaffId: '대상자', holidayType: '휴일 종류', docSync: '문서 입력', memo: '메모', kind: '종류',
  name: '이름', position: '소속', grade: '학년', active: '사용', order: '순서', location: '위치', periods: '교시', note: '메모', year: '학년도', lunch: '점심', allDayPeriods: '종일 교시', firstMonday: '첫 주', sem2Monday: '2학기 시작', vacations: '방학', depts: '부서', dutyTypes: '근무 종류', subjects: '교과 담당', schoolName: '학교 이름' };

/* 이력 한 줄 요약: "학부모 총회 날짜 변경 3/10 → 3/9" */
export function auditSummary(action, label, changes = {}) {
  if (action === 'create') return `${label} 등록`;
  if (action === 'delete') return `${label} 삭제`;
  const keys = Object.keys(changes);
  if (keys.includes('pw')) return `${label} 비밀번호 변경`;
  if (keys.length === 1 && keys[0] === 'date') {
    const md = (s) => s ? `${+s.slice(5, 7)}/${+s.slice(8, 10)}` : '';
    return `${label} 날짜 변경 ${md(changes.date.from)} → ${md(changes.date.to)}`;
  }
  const names = keys.map(k => FIELD_LABEL[k]).filter(Boolean);
  return `${label} ${names.length ? names.join('·') + ' ' : ''}수정`;
}

/* 이력 문서. 비밀번호 값은 이력에 남기지 않아요. */
export function auditEntry({ user, action, col, docId, label, before = null, after = null, date = null }) {
  const changes = action === 'update' ? diffFields(before, after) : {};
  if (changes.pw) changes.pw = { from: '****', to: '****' };
  const strip = (o) => { if (!o) return null; const { pw, ...rest } = o; return rest; };
  return {
    by: user?.id || null, byName: user?.name || '',
    action, col, docId, label: label || '',
    date: date || after?.date || before?.date || null,
    summary: auditSummary(action, label || '', changes),
    changes,
    before: action === 'delete' ? strip(before) : null
  };
}

/* ---------- 작은 도우미 ---------- */
export function range(a, b) { const out = []; for (let i = a; i <= b; i++) out.push(i); return out; }

/* ---------- 이번 주 일정 화면 글자 ---------- */
/* "3월 2주": 월요일이 속한 달의 몇 번째 월요일인지 (주간계획 탭 이름과 같아요. 3/29~4/2 = 3월 5주) */
export function monthWeekLabel(monday) {
  return `${+monday.slice(5, 7)}월 ${Math.ceil(+monday.slice(8, 10) / 7)}주`;
}
/* "3월 8일 – 12일" / 달이 바뀌면 "3월 29일 – 4월 2일" */
export function rangeLabel(monday) {
  const fri = addDays(monday, 4);
  const a = `${+monday.slice(5, 7)}월 ${+monday.slice(8, 10)}일`;
  return monday.slice(5, 7) === fri.slice(5, 7) ? `${a} – ${+fri.slice(8, 10)}일` : `${a} – ${+fri.slice(5, 7)}월 ${+fri.slice(8, 10)}일`;
}
/* "학부모 총회 날짜 변경 3/10 → 3/9" → "학부모 총회가 3/10 → 3/9로 바뀌었어요" */
export function noticeText(a) {
  const m = /^(.*) 날짜 변경 (\S+) → (\S+)$/.exec(a.summary || '');
  if (m) return `${m[1]}${josa(m[1], '이', '가')} ${m[2]} → ${m[3]}${josaRo(m[3])} 바뀌었어요`;
  return a.summary || '';
}
function hasBatchim(word) {
  const c = String(word).trim().slice(-1).charCodeAt(0);
  if (c >= 0xAC00 && c <= 0xD7A3) return (c - 0xAC00) % 28 !== 0;
  return /[013678]$/.test(String(word).trim());              // 숫자: 일, 삼, 육, 칠, 팔, 영(십)
}
const josa = (w, a, b) => hasBatchim(w) ? a : b;
function josaRo(w) {                                        // 날짜(3/9)는 숫자로 끝나요. ㄹ 받침(1·7·8)은 '로'
  const last = String(w).trim().slice(-1);
  if (/[178]/.test(last)) return '로';
  return hasBatchim(w) ? '으로' : '로';
}


/* ---------- 관리자 화면 ---------- */

/* 학교 설정 검사. 문제가 있으면 문장 목록, 없으면 [] */
export function validateSettings(st) {
  const errs = [];
  if (!Number.isInteger(st.year) || st.year < 2020 || st.year > 2100) errs.push('학년도를 확인해 주세요.');
  const ps = st.periods || [];
  if (!ps.length) errs.push('교시가 하나도 없어요.');
  let prev = -1;
  ps.forEach((p, i) => {
    if (p.no !== i + 1) errs.push('교시 번호가 1부터 차례대로가 아니에요.');
    if (!isValidHm(p.start) || !isValidHm(p.end)) { errs.push(`${p.no}교시 시각을 00:00 형식으로 써 주세요.`); return; }
    if (toMin(p.start) >= toMin(p.end)) errs.push(`${p.no}교시는 끝나는 시각이 시작보다 늦어야 해요.`);
    if (toMin(p.start) < prev) errs.push(`${p.no}교시가 앞 교시와 겹쳐요.`);
    prev = toMin(p.end);
  });
  if (st.lunch && (!isValidHm(st.lunch.start) || !isValidHm(st.lunch.end) || toMin(st.lunch.start) >= toMin(st.lunch.end))) errs.push('점심시간을 확인해 주세요.');
  if (!Number.isInteger(st.allDayPeriods) || st.allDayPeriods < 1 || st.allDayPeriods > ps.length) errs.push(`종일 행사 교시는 1~${ps.length} 사이여야 해요.`);
  if (!isValidYmd(st.firstMonday) || weekday(st.firstMonday) !== 1) errs.push('1학기 첫 주는 월요일 날짜로 골라 주세요.');
  if (!isValidYmd(st.sem2Monday) || weekday(st.sem2Monday) !== 1) errs.push('2학기 첫 주는 월요일 날짜로 골라 주세요.');
  else if (isValidYmd(st.firstMonday) && st.sem2Monday <= st.firstMonday) errs.push('2학기 첫 주는 1학기 첫 주보다 뒤여야 해요.');
  (st.vacations || []).forEach(v => {
    if (!String(v.name || '').trim()) errs.push('방학 이름을 써 주세요.');
    if (!isValidYmd(v.start) || !isValidYmd(v.end) || v.start > v.end) errs.push(`${v.name || '방학'} 날짜를 확인해 주세요.`);
  });
  const dupe = (list) => list.length !== new Set(list).size;
  const depts = (st.depts || []).map(x => String(x).trim());
  if (depts.some(x => !x)) errs.push('빈 부서 이름이 있어요.');
  if (dupe(depts)) errs.push('같은 부서 이름이 두 번 있어요.');
  const dts = (st.dutyTypes || []).map(x => String(x).trim());
  if (!dts.length || dts.some(x => !x)) errs.push('근무상황 종류를 확인해 주세요.');
  const subs = (st.subjects || []).map(x => String(x.name || '').trim());
  if (subs.some(x => !x)) errs.push('빈 과목 이름이 있어요.');
  if (dupe(subs)) errs.push('같은 과목이 두 번 있어요.');
  return [...new Set(errs)];
}

/* 과목 id: 기존 id와 겹치지 않는 짧은 영문 id */
export function newSubjectId(existing = []) {
  let i = existing.length + 1;
  while (existing.includes(`s${i}`)) i++;
  return `s${i}`;
}

/* 엑셀에서 복사한 명단 붙여 넣기: 한 줄에 "이름 [탭] 소속 [탭] 학년 [탭] 부서" (쉼표도 돼요). 첫 줄이 제목이면 건너뛰어요.
   → { rows: [{ name, position, grade, dept }], errors: [문장] } */
export function parseStaffPaste(text, { depts = [], existingNames = [] } = {}) {
  const rows = [], errors = [];
  const seen = new Set(existingNames.map(n => n.trim()));
  String(text || '').split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const cells = (line.includes('\t') ? line.split('\t') : line.split(',')).map(c => c.trim());
    const [name, position = '', gradeTxt = '', dept = ''] = cells;
    if (i === 0 && /^이름$/.test(name)) return;
    if (!name) { errors.push(`${i + 1}째 줄: 이름이 비어 있어요.`); return; }
    if (name.length > 30) { errors.push(`${i + 1}째 줄: 이름이 너무 길어요.`); return; }
    if (seen.has(name)) { errors.push(`${i + 1}째 줄: '${name}'은(는) 이미 명단에 있어요.`); return; }
    const g = gradeTxt.replace(/학년/, '');
    let grade = null;
    if (g) { if (/^[1-6]$/.test(g)) grade = +g; else { errors.push(`${i + 1}째 줄: 학년은 1~6 숫자로 써 주세요.`); return; } }
    if (dept && depts.length && !depts.includes(dept)) { errors.push(`${i + 1}째 줄: '${dept}'은(는) 없는 부서예요.`); return; }
    seen.add(name);
    rows.push({ name, position, grade, dept: dept || null });
  });
  return { rows, errors };
}

/* 학사일정(휴일) 붙여 넣기: 한 줄에 "날짜 이름" — 날짜는 2027-03-01 또는 3/1, 끝에 "재량"이 있으면 재량휴업일.
   "5/3~5/4 재량휴업일" 처럼 기간도 돼요(토·일은 빼요). 3~12월은 학년도, 1~2월은 다음 해로 봐요.
   → { rows: [{ date, title, holidayType }], errors } */
export function parseHolidayPaste(text, schoolYear) {
  const rows = [], errors = [];
  const toYmd = (t) => {
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
    if (m) { const s = `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`; return isValidYmd(s) ? s : null; }
    m = /^(\d{1,2})[/.](\d{1,2})\.?$/.exec(t);
    if (m) { const mo = +m[1], y = mo >= 3 ? schoolYear : schoolYear + 1; const s = `${y}-${String(mo).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`; return isValidYmd(s) ? s : null; }
    return null;
  };
  String(text || '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/^\*/, '').trim();
    if (!line) return;
    const m = /^(\S+?)(?:\s*~\s*(\S+))?\s+(.+)$/.exec(line);
    if (!m) { errors.push(`${i + 1}째 줄: "날짜 이름" 형식으로 써 주세요.`); return; }
    const a = toYmd(m[1]), b = m[2] ? toYmd(m[2]) : a;
    if (!a || !b || b < a) { errors.push(`${i + 1}째 줄: 날짜를 알아볼 수 없어요.`); return; }
    let title = m[3].replace(/^\*/, '').trim();
    const holidayType = /재량/.test(title) ? '재량휴업일' : '공휴일';
    if (title.length > 100) { errors.push(`${i + 1}째 줄: 이름이 너무 길어요.`); return; }
    for (const date of (a === b ? [a] : dateRange(a, b))) rows.push({ date, title, holidayType });
  });
  return { rows, errors };
}

/* 학년도 공휴일 미리 채우기 (붙여 넣기 칸에 넣어 주는 예시예요. 저장 전에 꼭 확인해 주세요).
   음력 공휴일과 대체공휴일은 해마다 달라서 아는 해만 넣었어요. */
export const HOLIDAY_PRESET = {
  2027: `3/1 삼일절
5/5 어린이날
5/13 부처님오신날
6/6 현충일
8/15 광복절
8/16 대체공휴일(광복절)
9/14~9/16 추석 연휴
10/3 개천절
10/4 대체공휴일(개천절)
10/9 한글날
10/11 대체공휴일(한글날)
12/25 성탄절
12/27 대체공휴일(성탄절)
1/1 신정
1/25~1/27 설 연휴`
};

/* 예약 가능 교시 글자: [1,2,3,4,5,6] → "1~6교시", [1,2,3,5] → "1~3, 5교시" */
export function periodsText(list = []) {
  const a = [...new Set(list.map(Number))].sort((x, y) => x - y);
  if (!a.length) return '없음';
  const parts = [];
  for (let i = 0; i < a.length; i++) {
    let j = i;
    while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++;
    parts.push(i === j ? `${a[i]}` : `${a[i]}~${a[j]}`);
    i = j;
  }
  return `${parts.join(', ')}교시`;
}

/* 다음 학년도로 넘기기: 학년도 +1, 날짜는 1년 뒤(첫 주는 3/2이 든 주 월요일, 2학기는 가장 가까운 월요일). 교시·부서·과목은 그대로. */
export function nextYearSettings(st) {
  const y = st.year + 1;
  const plusYear = (d) => { const [a, m, dd] = d.split('-').map(Number); const t = `${a + 1}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`; return isValidYmd(t) ? t : `${a + 1}-${String(m).padStart(2, '0')}-28`; };
  const nearMonday = (d) => { let off = (1 - weekday(d) + 7) % 7; if (off > 3) off -= 7; return addDays(d, off); };
  return {
    ...st, year: y,
    firstMonday: mondayOf(`${y}-03-02`),
    sem2Monday: nearMonday(plusYear(st.sem2Monday)),
    vacations: (st.vacations || []).map(v => ({ ...v, start: plusYear(v.start), end: plusYear(v.end) }))
  };
}

/* ---------- 특별실 활용 ---------- */

/* 직접 예약 검사 (일정에서 만든 예약은 일정 검사로 충분해요). room: 특별실 문서 */
export function validateBooking(b, room) {
  const errs = [];
  if (!room) errs.push('특별실을 골라 주세요.');
  if (!String(b.title || '').trim()) errs.push('무엇에 쓰는지 써 주세요.');
  if (!isValidYmd(b.date)) errs.push('날짜를 확인해 주세요.');
  if (!Number.isInteger(b.p1) || !Number.isInteger(b.p2) || b.p1 > b.p2) errs.push('교시를 확인해 주세요.');
  else if (room && room.periods?.length) {
    const no = range(b.p1, b.p2).filter(p => !room.periods.includes(p));
    if (no.length) errs.push(`${room.name}은(는) ${no.join(', ')}교시에 예약할 수 없어요 (${periodsText(room.periods)}).`);
  }
  return errs;
}

/* 하루 표: 보이는 특별실(사용 중 + 그날 예약이 있는 숨긴 특별실) × 1~N교시
   → [{ room, hidden, cells: [{ p, list, conflict, allowed }] }] */
export function roomDayRows(rooms, bookings, date, nPeriods) {
  const day = bookings.filter(b => b.date === date);
  return rooms.filter(r => r.active || day.some(b => b.roomId === r.id)).map(r => {
    const mine = day.filter(b => b.roomId === r.id).sort((a, b) => a.p1 - b.p1 || String(a.title).localeCompare(String(b.title), 'ko'));
    return {
      room: r, hidden: !r.active,
      cells: range(1, nPeriods).map(p => {
        const list = mine.filter(b => b.p1 <= p && p <= b.p2);
        return { p, list, conflict: list.length > 1, allowed: !r.periods?.length || r.periods.includes(p) };
      })
    };
  });
}

/* 그 교시에 비어 있는 특별실 (사용 중이고, 그 교시 예약 가능하고, 예약이 없는 곳) */
export function freeRooms(rooms, bookings, date, p) {
  return rooms.filter(r => r.active && (!r.periods?.length || r.periods.includes(p))
    && !bookings.some(b => b.roomId === r.id && b.date === date && b.p1 <= p && p <= b.p2));
}

/* 이용률: 날짜들(휴일 뺀 평일) × 예약 가능 교시 중 예약된 칸의 비율 → [{ room, used, total, pct }] */
export function roomUsage(rooms, bookings, dates) {
  return rooms.filter(r => r.active).map(r => {
    const ps = r.periods?.length ? r.periods : [];
    const total = dates.length * ps.length;
    const used = new Set();
    bookings.filter(b => b.roomId === r.id && dates.includes(b.date))
      .forEach(b => range(b.p1, b.p2).forEach(p => { if (ps.includes(p)) used.add(`${b.date}|${p}`); }));
    return { room: r, used: used.size, total, pct: total ? Math.round(used.size / total * 100) : 0 };
  });
}

/* 지금 몇 교시인지: 교시 시간 안이면 그 교시, 쉬는 시간이면 다음 교시, 끝났으면 null. hm: '13:30' */
export function currentPeriod(settings, hm) {
  const t = toMin(hm);
  for (const p of settings.periods || []) if (t < toMin(p.end)) return p.no;
  return null;
}

/* 예약 칸 글자 "6학년 체육" 옆에 붙는 사람·학년 */
export function bookingOwner(b) {
  return b.eventId ? (b.createdByName || '일정') : (b.createdByName || '');
}
