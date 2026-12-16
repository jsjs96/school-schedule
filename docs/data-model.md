# 데이터 구조 (Firestore)

마지막 정리: 2026-12-15 · 3단계

코드는 `js/schema.js`, 보안 규칙은 `firestore.rules`에 있어요. 구조를 바꾸면 세 곳을 함께 고쳐요.

## 원칙

- **날짜는 `'YYYY-MM-DD'` 문자열**로 저장해요. 시간대 문제가 없고, 날짜 범위로 바로 찾을 수 있어요.
- **작성·수정 시각은 서버 시각**(`serverTimestamp`)으로 저장해요.
- **무료 요금제(하루 읽기 5만·쓰기 2만) 안에서** 쓰도록, 자주 같이 읽는 작은 값은 문서 하나로 묶었어요. 예: 교시 시각·방학·과목은 모두 `settings/app` 하나에 있어서 앱을 열 때 1번만 읽어요.
- **복합 색인이 필요 없는 조회만** 써요. 콘솔에서 색인을 따로 만들 필요가 없어요.
- 일정을 고치면 **같은 묶음 쓰기(batch)** 안에서 일정·특별실 예약·수정 이력을 한꺼번에 저장해요. 하나라도 실패하면 아무것도 저장되지 않아요.

## 컬렉션 한눈에

| 컬렉션 | 문서 id | 내용 |
|---|---|---|
| `staff` | 자동 | 교직원 명단과 로그인 비밀번호 |
| `events` | 자동 | 일정 · 근무상황 · 휴일(공휴일·재량휴업일) |
| `rooms` | 자동 | 특별실 목록 |
| `roomBookings` | 자동 또는 `ev_일정id` | 특별실 예약 |
| `settings` | `app`, `docs` | 학년도·교시·방학·과목 설정 / 구글 문서 연동 설정 |
| `timetableBase` | `학년도_과목id` | 과목별 1·2학기 기초시간표와 목표 시수 |
| `timetableWeeks` | `학년도_과목id` | 과목별 주별 변경(바뀐 것만) |
| `docChanges` | `문서종류_칸_날짜` | 문서에서 사람이 고친 칸 (확인 후 반영) |
| `auditLog` | 자동 | 수정 이력 (추가만 돼요) |

처음 설계의 `periods` 컬렉션은 따로 만들지 않고 `settings/app.periods`에 넣었어요. 교시는 8개뿐이고 늘 설정과 함께 읽기 때문이에요.

## staff

```js
{
  name: '한결',              // 로그인 이름 (겹치지 않게)
  position: '6학년 담임',     // 소속 (명단 표의 "소속")
  role: 'user',              // 'user' 일반 | 'editor' 편집 권한자 | 'admin' 관리자
  pw: '0000',                // 숫자 4자리 (VEGA 방식)
  pwVer: 0,                  // 비밀번호를 바꿀 때마다 1씩 올려요. 기기에 저장한 번호와 다르면 그 기기는 로그아웃돼요
  pwChangedAt,               // 마지막으로 비밀번호를 바꾼 시각
  mustChangePw: true,        // 초기 비밀번호면 첫 로그인 때 바꾸라고 안내
  grade: 6,                  // 담임 학년 (없으면 null)
  dept: '교무부',             // 부서 (없으면 null)
  order: 10,                 // 명단 순서
  active: true,              // 전출·퇴직은 false (지우지 않아요: 이력의 이름을 지키려고)
  lastSeen: { at, device }   // 최근 접속 (명단 표의 "최근 접속": '오늘 08:42 · PC')
}
```
- 교과 담당은 여기가 아니라 `settings/app.subjects[].teacherId`에 있어요.
- 로그인: `where('name', '==', 이름)`으로 찾고 `pw`를 비교해요. 같은 이름이 둘이면 비밀번호로 구분해요. `active: false`면 들어올 수 없어요.
- 기기에는 `{ id, name, role, position, grade, dept, pwVer }`만 저장해요(`bg_user`). 비밀번호는 저장하지 않아요.
- **관리자가 비밀번호를 초기화할 때**(5단계)는 `pw: '0000'`, `mustChangePw: true`, `pwVer`를 1 올려요. 그 선생님의 기기들이 로그아웃되고, 다시 들어오면 바꾸기 창이 떠요.
- 권한(`role`)을 바꾸거나 `active`를 끄면, 열려 있는 화면에도 바로 반영돼요(본인 문서를 지켜봐요).

## events

```js
{
  kind: 'event',               // 'event' 일정 | 'duty' 근무상황 | 'holiday' 휴일
  title: '학부모 총회',
  date: '2027-03-09',
  groupId: null,               // 여러 날 일정(출장 2일 등)은 날짜마다 문서를 만들고 같은 groupId로 묶어요
  time: { type: 'period', p1: 6, p2: 7 },   // 교시
  //    { type: 'allDay' }                  // 종일 → 1~settings.allDayPeriods 교시로 봐요
  //    { type: 'clock', start: '14:00', end: '15:00' }   // 시각 직접 입력 → 겹치는 교시로 봐요
  grades: [3, 4],              // 대상 학년. [] = 학년 없음(학부모·교직원 행사), 전체 = [1..6]
  target: null,                // 주간계획에 쓸 대상 글자(예: 전 교직원, 신입생). null이면 학년에서 만들어요(3~6학년, 전교생)
  owner: null,                 // 월간계획 "담당" 칸에 쓸 이름. null이면 등록한 사람(createdByName)
  classImpact: 'drop',         // 'drop' 수업 빠짐 | 'keep' 행사만 | null(학년 없음)
  place: { type: 'room', roomId: '...' },   // 'none' | 'room' | 'classroom' | 'text'(+ text)
  scope: 'school',             // 'school' 전교 | 'grade' 학년 | 'dept' 부서 (근무상황·휴일은 null)
  dept: '교무부',               // 담당 부서
  dutyType: null,              // 근무상황: '출장' | '연가' | '조퇴' …
  dutyStaffId: null, dutyStaffName: null,   // 근무상황 대상자
  holidayType: null,           // 휴일: '공휴일' | '재량휴업일'
  docSync: { weekly: true, monthly: false },   // 구글 문서 자동 입력 체크 (휴일은 둘 다 false)
  docState: null,              // { weekly: 'done'|'error'|null, monthly: …, at, error } · null = 반영 예정
  memo: '',                    // 근무상황은 "내용"(예: 교육청 회의)
  lastChange: { text: '날짜 변경 3/10 → 3/9', byName: '김교무', at },   // 마지막 수정 요약. 14일 동안 카드에 "변경" 띠로 보여요
  createdBy, createdByName, createdAt,     // 작성자는 바꿀 수 없어요 (규칙으로 막음)
  updatedBy, updatedByName, updatedAt
}
```
- **교시 시각은 저장하지 않아요.** `p1·p2`만 저장하고 화면에서 `settings/app.periods`로 시각을 계산해요. 관리자가 교시 시각을 바꾸면 모든 일정이 새 시각으로 보여요.
- **휴일(`holiday`)** 은 시간표 대조에서 그날을 전 학년 휴업으로 봐요. 문서에는 쓰지 않아요(문서의 `*삼일절` 줄은 그대로 둬요).
- 근무상황의 제목은 `대상자 이름 + 종류`(예: `박서윤 출장`)로 자동으로 만들어요. 문서 줄은 `박서윤 출장(교육청 회의)`.
- 휴일은 편집 권한자 이상만 넣고 고쳐요. 늘 종일·장소 없음이에요.
- 조회: `where('date', '>=', 시작) && where('date', '<=', 끝)` — 달력은 보이는 칸(앞뒤 달 포함), 근무상황은 한 달. 종류로 거르는 것은 받은 뒤 화면에서 해요(복합 색인이 필요 없게).
- 내가 등록한 일정: `where('createdBy', '==', 내 id)`.
- 고칠 때 바뀐 게 없으면 저장하지 않아요(이력도 남기지 않아요).

## rooms

```js
{ name: '강당', location: '본관 1층', periods: [1,2,3,4,5,6,7,8], active: true, note: '', order: 1 }
```
- 숨김 = `active: false`. 예약 목록에서만 빠지고 지난 예약은 남아요.

## roomBookings

```js
{
  roomId, roomName: '강당',      // roomName은 이름이 바뀌어도 지난 기록이 읽히게 저장 시점 이름을 남겨요
  date: '2027-03-09', p1: 6, p2: 7,
  title: '학부모 총회', grades: [],
  eventId: 'abc' | null,          // 일정에서 만든 예약이면 일정 id
  createdBy, createdByName, createdAt, updatedAt
}
```
- 일정에서 자동으로 만든 예약은 **문서 id가 `ev_일정id`** 예요. 일정을 고치면 같은 id로 덮어쓰고, 지우면 같이 지워요.
- "+ 특별실 예약"으로 직접 넣은 예약은 자동 id, `eventId: null`이에요.
- 겹침: 같은 `roomId`·`date`에서 교시 범위가 겹치면 겹침이에요. 저장 전에 알려 줘요(막지는 않아요).

## settings/app

```js
{
  year: 2027, schoolName: '봉강초등학교',
  periods: [{ no: 1, start: '09:00', end: '09:40' }, … 8개],
  lunch: { start: '12:20', end: '13:20' },
  allDayPeriods: 6,               // 종일 행사가 덮는 교시 (관리자 설정, 기본 6 = 기존 시트와 같음)
  firstMonday: '2027-03-01',      // 학년도 1주 월요일 (주 번호의 기준)
  sem2Monday: '2027-08-23',       // 2학기 1주 월요일
  vacations: [{ name: '여름방학', start, end }, …],
  depts: ['교무부', '연구부', '생활인권부', '방과후부'],
  dutyTypes: ['출장', '연가', '조퇴'],
  subjects: [{ id: 'sci', name: '과학', teacherId: 'staff id' | null }, …],
  updatedAt, updatedBy
}
```
- **주 번호**: `firstMonday`가 있는 주가 1주예요. 2학기 주는 `sem2Monday` 기준으로 다시 1주부터 세서 보여 줘요("1학기 2주").

## settings/docs

```js
{
  gasUrl: '',                     // 앱스 스크립트 웹 앱 주소 (…/exec)
  monthlyDocId: '문서 ID',
  weeklyDocIds: { '3': '문서 ID', '4': '문서 ID', … },
  lastSync: null,                 // 마지막으로 보낸 것 { at, label: '3/9(화)', ok, error }
  lastCheck: null                 // 문서 검사 결과 { at, issues: [{ doc, tab, text }] }
}
```

- 일정을 저장·수정·삭제하면 그 날짜의 칸 내용을 모두 만들어 앱스 스크립트로 보내요(`js/docsync.js`). 앱스 스크립트(`gas/Code.gs`)가 날짜 글자로 칸을 찾아 다시 써요. `*` 공휴일 줄과 사람이 넣은 줄은 남겨요.
- 문서 ID는 코드에 넣지 않고 관리자 › 문서 연동에서 넣어요.

## docChanges/{문서종류_칸_날짜}

앱스 스크립트가 10분마다 문서를 읽어, 앱이 쓴 내용과 다른 칸을 올려요(REST, 웹 API 키). 예: `weekly_act_2027-03-09`

```js
{
  date: '2027-03-09',
  docKind: 'weekly',              // 'weekly' | 'monthly'
  field: 'act',                   // 주간: 'act'(주요 교육 활동) | 'duty'(근무상황) / 월간: 'event'(주요 행사) | 'owner'(담당)
  appLines: ['…'],                // 앱이 마지막으로 쓴 줄
  docLines: ['…'],                // 지금 문서의 줄
  fromApp: true,                  // 앱이 쓴 적 있는 칸인지
  status: 'new',                  // 'new' | 'applied'(반영 끝) | 'ignored'(무시)
  foundAt, resolvedBy, resolvedByName, resolvedAt
}
```

- 편집 권한자가 주간 교육활동 계획 화면에서 "일정으로 넣기"(입력 화면을 미리 채워 열어요)·"일정 열기"로 고친 뒤 "반영 끝" 또는 "무시"를 눌러요. 이력에는 "문서에서 가져옴"/"문서 변경 무시"로 남아요.
- "반영 끝"을 누르면 그 칸을 앱 내용으로 다시 써서(사람이 넣은 줄 정리) 같은 줄이 두 번 생기지 않게 해요.

## timetableBase/{학년도_과목id}

```js
{
  year: 2027, subjectId: 'sci',
  sem1: { '0-1': '3과학', '0-3': '6과학', … },   // 칸 키 = '요일-교시' (요일 0=월 … 4=금)
  sem2: { … },
  targets: { '3': 102, '4': 102, … },            // 학년별 목표 시수
  spans: { '3': { from: 2, to: 12 } },           // (v16, 선택) 그 학년은 기초시간표를 2~12주에만 깔아요. from·to는 null이면 처음부터·끝까지
  stops: { '3': true },                          // (v16, 선택) 목표 시수를 채우면 그 뒤 수업을 빼요 (행사로 빠진 시간·휴업은 안 셈)
  roomId: null,                                   // 수업 장소(선택): 특별실 id. 칸에 '3과학@강당'처럼 쓰면 그 칸만 다른 장소, '@교실'은 교실
                                                  // 특별실에서 하는 수업은 저장하지 않고 계산해서 특별실 활용·겹침에 넣어요
  updatedBy, updatedAt
}
```

## timetableWeeks/{학년도_과목id}

```js
{
  year: 2027, subjectId: 'sci',
  weeks: {
    '2': {                        // 학년도 주 번호
      cells: { '3-3': '5과학', '3-6': 'x' },   // 바뀐 칸만. 'x' = 이번 주만 빼기, '1,2체육' = 합반
      closed: [2],                // 휴업 체크한 요일
      memo: '5과학 6교시 → 3교시로 옮김 (과학실 점검)'
    }
  },
  updatedBy, updatedAt
}
```
- 과목 하나의 1년치 변경을 문서 하나에 모았어요. 시수 현황(1년 전체 계산)을 열 때 과목당 2번만 읽으면 돼요. 5과목이면 10번이에요.
- 한 과목은 그 과목 선생님만 고치니까, 같은 문서를 여러 사람이 동시에 고칠 일이 거의 없어요.
- 칸 글자: `3과학`(학년 숫자 맨 앞), `1,2체육`(합반, 시수는 학년마다 1), `x`(이번 주만 빼기). 학년만 써도 돼요(`3` = 3학년 그 과목). 다른 과목 이름은 받지 않아요.
- 주별 입력은 기초와 같은 칸을 빼고 바뀐 것만 저장해요. 그 주에 남은 게 없으면 `weeks.주번호` 필드를 지워요.
- 시수 현황은 이 두 문서 + 학년도의 휴일(`kind == 'holiday'`)과 수업 빠짐 일정(`classImpact == 'drop'`)만 읽어서 계산해요(필드 하나로 찾아서 색인이 필요 없어요).

## auditLog

```js
{
  at,                             // 서버 시각 (규칙으로 강제)
  by: 'staff id', byName: '김교무',
  action: 'update',               // 'create' | 'update' | 'delete'
  col: 'events', docId: 'abc',
  label: '학부모 총회', date: '2027-03-09',
  summary: '학부모 총회 날짜 변경 3/10 → 3/9',
  changes: { date: { from: '2027-03-10', to: '2027-03-09' } },
  before: null                    // 지울 때만 지운 문서 전체 (되살리기용)
}
```
- 고치거나 지울 수 없어요(규칙으로 막음). 비밀번호 값은 남기지 않아요(`****`).
- "최근 변경" 띠: `orderBy('at', 'desc').limit(20)`. 일정 상세의 변경 이력: `where('docId', '==', id)`.

## 보안 규칙 요약 (`firestore.rules`)

Firebase Auth를 쓰지 않아서 규칙은 "누가" 쓰는지는 몰라요. 권한(본인 일정만 수정 등)은 앱 화면에서 지켜요. 규칙은 다음을 막아요.
- 정해진 9개 컬렉션 밖의 읽기·쓰기
- 필수 항목이 빠지거나 형식이 틀린 쓰기 (날짜 형식, 권한 값, 비밀번호 4자리 등)
- 일정의 작성자 바꾸기
- 수정 이력 고치기·지우기, 이력 시각 꾸미기
- 설정·교직원 문서 지우기
