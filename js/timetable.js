/* 시간표 대조 › 주간 보기 (목업 Timetable.dc.html)
   - 1~N교시 × 월~금. 과목 수업(기초시간표 + 주별 입력)과 행사(달력의 일정)를 함께 보여 줘요.
   - 주황 = 바뀐 수업, 빨간 줄긋기 = 행사로 빠짐, 빨간 테두리 = 겹침, 회색 = 휴업·쉬는 날
   - 오른쪽: 겹침(같은 학년·같은 선생님·근무상황·특별실), 행사로 빠진 수업, 이번 주 과목별 시수, 메모 */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, U, store, A, TD, BK] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`),
  import(`./auth.js?v=${V}`), import(`./timetable-data.js?v=${V}`), import(`./bookings.js?v=${V}`)
]);
const { $, $$, esc } = U;
const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;

/* 과목 목록 + 담당 선생님 이름 */
export function subjectsWithNames(st) {
  return (st.subjects || []).map(s => ({ ...s, teacherName: s.teacherId ? store.staffName(s.teacherId) : '' }));
}
/* 오늘이 든 주 (학년도 밖이면 1주 또는 마지막 주) */
export function thisWeek(st) {
  const n = S.weekNo(U.todayYmd(), st), last = S.lastWeekNo(st);
  return Math.min(Math.max(n, 1), last);
}

/* 칸 안 수업 한 줄 */
export function lessonHtml(l, { showTeacher = true } = {}) {
  const cls = l.closed ? 'closed' : l.dropGrades.length ? 'drop' : l.changed ? 'chg' : '';
  const why = l.closed ? ' (휴업)' : l.dropGrades.length ? ` (행사로 빠짐: ${l.dropBy.map(e => e.title).join(', ')})` : l.changed ? ' (바뀜)' : '';
  return `<span class="tt-it ${cls}" title="${esc(`${l.text}${l.roomName ? ' @' + l.roomName : ''}${l.teacherName ? ' · ' + l.teacherName : ''}${why}`)}">${esc(l.text)}${l.roomName ? `<em>${esc(l.roomName)}</em>` : ''}${showTeacher && l.teacherName ? `<small>${esc(l.teacherName)}</small>` : ''}<span class="sr">${esc(why)}</span></span>`;
}

export function mount(el) {
  const me = A.getUser();
  let st = store.settingsOrDefault();
  let tt = { bases: {}, weeks: {}, ready: false }, events = null, bookings = [];
  let unT = null, unE = null, unB = null, yearKey = null, weekKey = null;
  if (!TD.mem.week) TD.mem.week = thisWeek(st);
  const mine = () => (st.subjects || []).some(s => s.teacherId === me?.id);

  el.innerHTML = `
  <header class="cal-head tt-head">
    <h1 class="page-title">시간표 대조</h1>
    <div class="cal-nav">
      <button type="button" class="icon-btn" data-nav="-1" aria-label="이전 주">${U.svg(U.ICON.prev, 20)}</button>
      <span class="cal-title small" data-title aria-live="polite"></span>
      <button type="button" class="icon-btn" data-nav="1" aria-label="다음 주">${U.svg(U.ICON.next, 20)}</button>
      <button type="button" class="btn btn-sm" data-this>이번 주</button>
    </div>
    <span class="hint" data-sub></span>
    <button type="button" class="btn btn-sm print-btn" data-print="landscape" aria-label="인쇄">인쇄</button>
    <a class="btn btn-green" href="#mysubject" data-mine-link>내 과목 바뀐 것 입력</a>
  </header>
  <div class="tt-bar">
    <div class="filters" role="group" aria-label="학년 거르기" data-grades></div>
    <div class="tt-legend" aria-label="표시 뜻">
      <span><i class="lg chg"></i>바뀐 수업</span><span><i class="lg ev"></i>행사</span>
      <span><i class="lg drop">수업</i>행사로 빠짐</span><span><i class="lg clash"></i>겹침</span><span><i class="lg off"></i>휴업</span>
    </div>
  </div>
  <div class="msg msg-notice" data-nosub hidden></div>
  <div class="tt-body">
    <section class="tt-wrap" aria-label="주간 실제 시간표" data-grid></section>
    <aside class="tt-side">
      <section class="card side-card" aria-labelledby="ttC"><h2 id="ttC">겹침 <span class="badge-red" data-ccount></span> <small class="muted">같은 학년이 두 곳에</small></h2><div class="tt-list" data-conf></div></section>
      <section class="card side-card" aria-labelledby="ttD"><h2 id="ttD">행사로 빠진 수업 <span class="badge-gray" data-dcount></span></h2><div class="tt-list" data-drop></div>
        <span class="hint">보강은 과목 선생님이 내 과목 시간표에서 직접 넣어요</span></section>
      <section class="card side-card" aria-labelledby="ttH"><h2 id="ttH">이번 주 과목별 시수</h2><div class="tt-hours" data-hours></div></section>
      <section class="card side-card" aria-labelledby="ttM"><h2 id="ttM">이번 주 메모</h2><div class="tt-list" data-memo></div></section>
    </aside>
  </div>`;

  function watch() {
    st = store.settingsOrDefault();
    const last = S.lastWeekNo(st);
    TD.mem.week = Math.min(Math.max(TD.mem.week, 1), last);
    if (yearKey !== st.year) { yearKey = st.year; unT?.(); tt = { bases: {}, weeks: {}, ready: false }; unT = TD.watchYear(st.year, (x) => { tt = x; draw(); }); }
    const mon = S.weekMonday(TD.mem.week, st), fri = S.addDays(mon, 4);
    if (weekKey !== mon) {
      weekKey = mon; unE?.(); unB?.(); events = null; bookings = [];
      unE = store.watchEvents(mon, fri, (l) => { events = l || []; draw(); });
      unB = BK.watchBookings(mon, fri, (l) => { bookings = l || []; draw(); });
    }
    draw();
  }

  function draw() {
    st = store.settingsOrDefault();
    const subs = subjectsWithNames(st);
    const g = TD.mem.grade;
    const week = TD.mem.week, last = S.lastWeekNo(st);
    $('[data-title]', el).textContent = S.ttWeekLabel(week, st);
    $('[data-nav="-1"]', el).disabled = week <= 1;
    $('[data-nav="1"]', el).disabled = week >= last;
    const sw = S.semesterWeek(S.weekMonday(week, st), st);
    $('[data-sub]', el).textContent = `${sw.semester}학기 ${sw.week}주 · 학년별 한 반 기준 · 교과 ${subs.length}과목 + 행사`;
    $('[data-mine-link]', el).hidden = !(mine() || S.can(me, 'admin'));
    $('[data-grades]', el).innerHTML = [0, ...S.GRADES].map(n => `<button type="button" class="pill" data-g="${n}" style="--c:#165A49" aria-pressed="${n === g}">${n ? n + '학년' : '전체 학년'}</button>`).join('');
    const nosub = $('[data-nosub]', el);
    nosub.hidden = subs.length > 0;
    nosub.textContent = '교과 담당 과목이 없어요. 관리자 › 학년도 설정에서 과목과 담당 선생님을 정해 주세요.';

    const grid = $('[data-grid]', el);
    if (!tt.ready || events === null) { grid.innerHTML = '<p class="muted pad">불러오는 중이에요…</p>'; return; }
    const w = S.ttWeek({ settings: st, subjects: subs, bases: tt.bases, weeks: tt.weeks, limits: tt.limits, events, bookings, rooms: store.state.rooms, week });
    const inG = (gs) => !g || gs.includes(g);
    const lunch = S.lunchAfter(st);
    const today = U.todayYmd();
    grid.innerHTML = `<div class="tt-grid" role="table" aria-label="${esc(S.ttWeekLabel(week, st))} 실제 시간표">
      <div class="tt-row tt-hd" role="row"><span role="columnheader" class="tt-ph"><span class="sr">교시</span></span>
        ${w.dates.map((d, i) => `<span role="columnheader" class="tt-dh ${d === today ? 'today' : ''} ${w.off[i] ? 'off' : ''}">${esc(S.docDateLabel(d))}${w.off[i] ? `<small>${esc(w.off[i])}</small>` : ''}</span>`).join('')}</div>
      ${st.periods.map(p => `<div class="tt-row" role="row">
        <span role="rowheader" class="tt-ph"><b>${p.no}교시</b><small>${p.start}</small></span>
        ${w.dates.map((d, i) => {
          if (w.off[i]) return `<div role="cell" class="tt-cell off">${p.no === 1 ? `<span class="off-txt">${esc(w.off[i])}</span>` : ''}</div>`;
          const c = w.cells[S.cellKey(i, p.no)];
          const ls = c.lessons.filter(l => inG(l.grades));
          const es = c.events.filter(e => !g || !e.grades.length || e.grades.includes(g));
          const cf = w.conflicts.filter(x => x.d === i && x.p === p.no && x.kind !== 'room' && inG(x.grades));
          return `<div role="cell" class="tt-cell ${cf.length ? 'conflict' : ''}" data-cell="${i}-${p.no}">
            ${cf.length ? `<span class="clash">겹침 · ${esc([...new Set(cf.map(x => S.ttConflictText(x).head))].join(', '))}</span>` : ''}
            ${ls.map(l => lessonHtml(l, { showTeacher: false })).join('')}
            ${es.map(e => `<span class="tt-it ev" title="${esc(`${e.title} (${e.impact === 'drop' ? '수업 빠짐' : '행사만'})`)}">행사 ${esc(e.title)}</span>`).join('')}
          </div>`;
        }).join('')}
      </div>${p.no === lunch ? `<div class="tt-lunch" role="row"><span role="cell">점심 ${esc(st.lunch.start)}~${esc(st.lunch.end)}</span></div>` : ''}`).join('')}
    </div>`;

    // 오른쪽
    const conf = w.conflicts.filter(x => inG(x.grades));
    $('[data-ccount]', el).textContent = `${conf.length}건`;
    $('[data-conf]', el).innerHTML = conf.length ? conf.map(x => { const t = S.ttConflictText(x); return `<div class="tt-li conf"><b>${esc(S.docDateLabel(x.date))} ${x.p}교시 · ${esc(t.head)}</b><span>${esc(t.body)}</span></div>`; }).join('')
      : '<span class="muted small">겹침이 없어요</span>';
    const dr = w.dropped.filter(l => inG(l.dropGrades));
    $('[data-dcount]', el).textContent = `${dr.reduce((n, l) => n + l.dropGrades.length, 0)}시간`;
    $('[data-drop]', el).innerHTML = dr.length ? dr.map(l => `<div class="tt-li"><span>${esc(md(l.date))} ${l.p}교시 <s>${esc(l.text)}</s> · ${esc(l.dropBy.map(e => e.title).join(', '))}</span></div>`).join('')
      : '<span class="muted small">없어요</span>';
    $('[data-hours]', el).innerHTML = subs.length ? subs.map(s => {
      const n = g ? w.lessons.filter(l => l.subjectId === s.id && l.liveGrades.includes(g)).length : w.hours[s.id];
      return `<span class="tt-hr"><span>${esc(s.name)}</span><b>${n}</b></span>`;
    }).join('') : '<span class="muted small">과목이 없어요</span>';
    $('[data-memo]', el).innerHTML = w.memos.length ? w.memos.map(m => `<div class="tt-li"><span><b>${esc(m.subject.name)}</b> ${esc(m.memo)}</span></div>`).join('')
      : '<span class="muted small">메모가 없어요</span>';
  }

  el.addEventListener('click', (e) => {
    const t = e.target;
    const nav = t.closest('[data-nav]');
    if (nav) { TD.mem.week += +nav.dataset.nav; watch(); return; }
    if (t.closest('[data-this]')) { TD.mem.week = thisWeek(st); watch(); return; }
    const gb = t.closest('[data-g]');
    if (gb) { TD.mem.grade = +gb.dataset.g; draw(); }
  });
  const off = store.on((w) => { if (w === 'settings') watch(); if (w === 'staff') draw(); });
  watch();
  return () => { unT?.(); unE?.(); unB?.(); off(); };
}
