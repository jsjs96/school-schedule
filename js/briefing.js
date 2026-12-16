/* 홈(브리핑): 오늘 하루를 한 화면에
   - 오늘 일정, 근무상황(출장·연가·조퇴), 내 수업, 특별실 예약, 겹침, 시수 확인, 다가오는 일정
   - 첫 화면이에요. 항목을 누르면 그 화면으로 가요. */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, U, store, A, FORM, C, TD, BK, TT, AL, W] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`),
  import(`./auth.js?v=${V}`), import(`./form.js?v=${V}`), import(`./cards.js?v=${V}`),
  import(`./timetable-data.js?v=${V}`), import(`./bookings.js?v=${V}`), import(`./timetable.js?v=${V}`),
  import(`./alerts.js?v=${V}`), import(`./week.js?v=${V}`)
]);
const { $, esc } = U;
const md = (s) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`;
const WD = ['일', '월', '화', '수', '목', '금', '토'];

function greet(name) {
  const h = new Date().getHours();
  const part = h < 11 ? '좋은 아침이에요' : h < 14 ? '점심 맛있게 드세요' : h < 18 ? '오후도 힘내세요' : '오늘도 수고 많으셨어요';
  return `${name} 선생님, ${part}`;
}

export function mount(el) {
  const me = A.getUser();
  const today = U.todayYmd();
  let st = store.settingsOrDefault();
  const mon = S.mondayOf(today), fri = S.addDays(mon, 4), until = S.addDays(today, 7);
  let events = null, bookings = null, tt = null, warns = null;
  const unE = store.watchEvents(mon < today ? mon : today, S.addDays(until, 14), (l) => { events = l || []; draw(); });   // 2주 더: 여러 날 일정의 끝날을 알려고
  const unB = BK.watchBookings(mon, fri, (l) => { bookings = l || []; draw(); });
  let unT = TD.watchYear(st.year, (x) => { tt = x; draw(); });
  AL.myHoursWarnings(me).then(l => { warns = l; draw(); }).catch(() => { warns = []; draw(); });

  el.innerHTML = `<div class="brief">
    <header class="brief-hero">
      <div><p class="brief-date" data-date></p><h1 class="brief-hello" data-hello></h1><p class="brief-week" data-week></p></div>
      <button type="button" class="btn btn-primary" data-add>+ 일정 추가</button>
    </header>
    <div class="brief-stats" data-stats></div>
    <div class="brief-grid" data-grid></div>
  </div>`;

  function week() {
    if (!tt?.ready || !events || !bookings) return null;
    const n = S.weekNo(today, st);
    if (n < 1 || n > S.lastWeekNo(st) || S.weekMonday(n, st) !== mon) return null;
    return { n, w: S.ttWeek({ settings: st, subjects: TT.subjectsWithNames(st), bases: tt.bases, weeks: tt.weeks, limits: tt.limits, events, bookings, rooms: store.state.rooms, week: n }) };
  }

  function draw() {
    st = store.settingsOrDefault();
    const wd = S.weekday(today);
    $('[data-date]', el).textContent = `${+today.slice(5, 7)}월 ${+today.slice(8, 10)}일 ${WD[wd]}요일`;
    $('[data-hello]', el).textContent = greet(me?.name || '');
    const semT = W.semText(mon, st);
    $('[data-week]', el).textContent = [S.monthWeekLabel(mon), semT].filter(Boolean).join(' · ');
    const grid = $('[data-grid]', el);
    if (events === null) { grid.innerHTML = '<p class="muted">불러오는 중이에요…</p>'; return; }
    const day = C.sortDay(events.filter(e => e.date === today), st);
    const hol = day.filter(e => e.kind === 'holiday');
    const evs = day.filter(e => e.kind === 'event');
    const duties = day.filter(e => e.kind === 'duty');
    const tw = week();
    const d = (wd + 6) % 7;                       // 월=0
    const todayConf = tw && d < 5 ? tw.w.conflicts.filter(c => c.d === d) : [];
    const lessonBk = tw && d < 5 ? S.lessonBookings(tw.w.lessons.filter(l => l.date === today)) : [];
    const roomsToday = bookings ? [...bookings.filter(b => b.date === today), ...lessonBk].sort((a, b) => a.p1 - b.p1 || String(a.roomName).localeCompare(String(b.roomName), 'ko')) : null;
    const mySubs = TT.subjectsWithNames(st).filter(s => s.teacherId === me?.id).map(s => s.id);
    const myLessons = tw && d < 5 ? tw.w.lessons.filter(l => l.date === today && mySubs.includes(l.subjectId)).sort((a, b) => a.p - b.p) : [];
    const upcoming = C.sortDay(events.filter(e => e.date > today && e.date <= until && e.kind !== 'duty'), st)
      .sort((a, b) => a.date.localeCompare(b.date) || S.startMinute(a.time, st) - S.startMinute(b.time, st))
      .filter((e, i, arr) => !e.groupId || arr.findIndex(x => x.groupId === e.groupId) === i).slice(0, 8);   // 여러 날 일정은 한 줄로
    const lastOf = (e) => (e.groupId ? events.filter(x => x.groupId === e.groupId).map(x => x.date).sort().at(-1) : e.date);
    const dayLabel = (e) => { const z = lastOf(e); const one = (d) => `${md(d)}(${WD[S.weekday(d)]})`; return z > e.date ? `${one(e.date)}~${one(z)}` : one(e.date); };
    const docN = S.can(me, 'holiday.edit') ? store.state.docChanges : 0;

    const stat = (n, label, href, tone = '') => `<a class="bstat ${tone}" href="${href}"><b>${n}</b><span>${label}</span></a>`;
    $('[data-stats]', el).innerHTML = [
      stat(evs.length, '오늘 일정', '#calendar'),
      stat(duties.length, '근무상황', '#duty'),
      stat(roomsToday ? roomsToday.length : '…', '특별실 예약', '#rooms'),
      stat(tw ? todayConf.length : '-', '겹침', '#timetable', todayConf.length ? 'warn' : ''),
      ...(mySubs.length ? [stat(myLessons.filter(l => l.liveGrades.length).length, '내 수업', '#mysubject')] : [])
    ].join('');

    const row = (time, title, sub = '', cls = '') => `<li class="brow ${cls}"><span class="brow-t">${esc(time)}</span><span class="brow-b"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></li>`;
    const card = (title, href, body, extra = '') => `<section class="card bcard ${extra}"><div class="bcard-h"><h2>${title}</h2>${href ? `<a href="${href}" class="bmore">더 보기</a>` : ''}</div>${body}</section>`;
    const empty = (t) => `<p class="bempty">${t}</p>`;
    const time = (e) => e.time?.type === 'allDay' ? '종일' : S.timeLabel(e.time, st).replace(/\s*\(.*\)$/, '');
    const parts = [];

    parts.push(card('오늘 일정', '#calendar', `${hol.length ? `<p class="bhol">${hol.map(h => esc(h.title)).join(', ')} · 쉬는 날</p>` : ''}${evs.length
      ? `<ul class="blist">${evs.map(e => row(time(e), e.title, [S.placeLabel(e.place, store.state.rooms), e.target || S.gradesLabel(e.grades), e.classImpact === 'drop' ? '수업 빠짐' : ''].filter(Boolean).join(' · '))).join('')}</ul>`
      : empty(wd === 0 || wd === 6 ? '주말이에요. 편히 쉬세요.' : '오늘은 등록된 일정이 없어요.')}`, 'span2'));

    parts.push(card('근무상황', '#duty', duties.length
      ? `<ul class="blist">${duties.map(e => row(e.dutyType || '근무', e.dutyStaffName || e.title, [time(e), S.placeLabel(e.place, store.state.rooms), e.memo].filter(Boolean).join(' · '), `duty-${e.dutyType || ''}`)).join('')}</ul>`
      : empty('오늘은 출장·연가·조퇴가 없어요.')));

    if (mySubs.length) parts.push(card('내 수업', '#mysubject', !tw ? empty(tt?.ready ? '이번 주는 학년도 밖이에요.' : '계산하는 중이에요…')
      : myLessons.length ? `<ul class="blist">${myLessons.map(l => row(`${l.p}교시`, l.text, [l.roomName, l.closed ? '휴업' : l.dropGrades.length ? `행사로 빠짐 (${l.dropBy.map(x => x.title).join(', ')})` : l.changed ? '바뀜' : ''].filter(Boolean).join(' · '), l.dropGrades.length || l.closed ? 'off' : '')).join('')}</ul>`
        : empty('오늘은 수업이 없어요.')));

    parts.push(card('특별실', '#rooms', roomsToday === null ? empty('불러오는 중이에요…') : roomsToday.length
      ? `<ul class="blist">${roomsToday.map(b => row(b.p1 === b.p2 ? `${b.p1}교시` : `${b.p1}~${b.p2}교시`, b.roomName || '', [b.title, b.createdByName].filter(Boolean).join(' · '))).join('')}</ul>`
      : empty('오늘은 특별실 예약이 없어요.')));

    parts.push(card('겹침', '#timetable', !tw ? empty(tt?.ready ? '이번 주는 시간표 대조 밖이에요.' : '계산하는 중이에요…') : todayConf.length
      ? `<ul class="blist">${todayConf.map(c => { const t = S.ttConflictText(c); return row(`${c.p}교시`, t.head, t.body, 'conf'); }).join('')}</ul>`
      : empty('오늘은 겹치는 곳이 없어요.'), todayConf.length ? 'alert' : ''));

    if (warns && warns.length) parts.push(card('시수 확인', '#mysubject', `<ul class="blist">${warns.map(w => row(`${w.grade}학년`, `${w.subject.name} 학년말 예상 ${w.total}시간 / 목표 ${w.target}`, `${S.TT_STATUS_LABEL[w.status]} · 오늘까지 ${w.done}시간`, `st-${w.status}`)).join('')}</ul>`, 'alert'));

    if (docN) parts.push(card('문서에서 바뀐 것', '#weekly', `<p class="bnote">주간·월간계획 문서에서 직접 고친 줄이 <b>${docN}건</b> 있어요. 확인하고 일정에 반영하거나 무시해 주세요.</p>`, 'alert'));

    parts.push(card('다가오는 일정', '#week', upcoming.length
      ? `<ul class="blist">${upcoming.map(e => row(dayLabel(e), `${e.kind === 'holiday' ? '*' : ''}${e.title}`, e.kind === 'holiday' ? '쉬는 날' : time(e), e.kind === 'holiday' ? 'hol' : '')).join('')}</ul>`
      : empty('일주일 안에 다가오는 일정이 없어요.'), 'span2'));

    grid.innerHTML = parts.join('');
  }

  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-add]')) FORM.openEventForm({ date: today });
  });
  const off = store.on((w) => {
    if (w === 'settings') { const y = store.settingsOrDefault().year; if (y !== st.year) { unT?.(); tt = null; unT = TD.watchYear(y, (x) => { tt = x; draw(); }); } draw(); }
    if (w === 'rooms' || w === 'staff' || w === 'docChanges') draw();
  });
  draw();
  return () => { unE(); unB(); unT?.(); off(); };
}
