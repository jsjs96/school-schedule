/* 특별실 활용 (목업 Rooms.dc.html): 하루 = 특별실 × 교시 표, 한 주 = 특별실 × 요일
   - 일정에서 장소를 특별실로 고르면 자동으로 들어와요(ev_일정id). "+ 특별실 예약"은 일정 없이 특별실만 잡아요.
   - 같은 특별실·같은 교시에 둘 이상이면 겹침(빨간 테두리). 막지는 않고 저장 전에 물어봐요.
   - 오른쪽: 고른 교시에 비어 있는 곳, 이번 주 이용률 */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, U, store, A, BK, FORM, { db, F }, TD] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`),
  import(`./auth.js?v=${V}`), import(`./bookings.js?v=${V}`), import(`./form.js?v=${V}`), import(`./firebase.js?v=${V}`),
  import(`./timetable-data.js?v=${V}`)
]);
const { $, $$, esc } = U;

/* 학년 색 (목업): 0 = 학년 없음 */
export const GRADE_COLOR = {
  0: ['#EEEFF1', '#4A4F57'], 1: ['#FDECEC', '#A12B2B'], 2: ['#FFF1DE', '#8A4B08'], 3: ['#E7F4E4', '#2F6A23'],
  4: ['#E3F0F8', '#1D5A84'], 5: ['#ECE9FA', '#4B3A9A'], 6: ['#F8E8F2', '#8A2D67']
};
const gradeColor = (b) => GRADE_COLOR[b.grades?.length === 1 ? b.grades[0] : 0];
const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const pp = (b) => b.p1 === b.p2 ? `${b.p1}교시` : `${b.p1}~${b.p2}교시`;
const errText = (x) => x?.message?.match(/[가-힣]/) ? x.message : '저장하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.';

// 다른 화면에 갔다 와도 보던 날·보기를 기억해요
const mem = { date: null, view: 'day', p: null };
const ctxNow = () => ({ settings: store.settingsOrDefault(), rooms: store.state.rooms });
const weekdayOf = (d, dir) => { let x = d; while (S.weekday(x) % 6 === 0) x = S.addDays(x, dir); return x; };   // 토·일이면 평일로

export function mount(el) {
  const today = U.todayYmd();
  if (!mem.date) mem.date = weekdayOf(today, 1);
  let bookings = null, holidays = [], unB = null, unH = null, key = '';
  let raw = null, weekEvents = [], tt = { bases: {}, weeks: {} };          // 예약 + 특별실에서 하는 수업(시간표에서 계산)
  const unTT = TD.watchYear(store.settingsOrDefault().year, (x) => { tt = x; merge(); });
  function merge() {
    if (raw === null) { bookings = null; draw(); return; }
    const st = store.settingsOrDefault();
    const week = S.weekNo(monday(), st);
    let lessons = [];
    if (st.firstMonday && week >= 1 && week <= S.lastWeekNo(st)) {
      const subjects = (st.subjects || []).map(x => ({ ...x, teacherName: x.teacherId ? store.staffName(x.teacherId) : '' }));
      lessons = S.ttWeekLessons({ settings: st, subjects, bases: tt.bases, weeks: tt.weeks, limits: tt.limits, events: weekEvents, rooms: store.state.rooms, week }).lessons;
    }
    bookings = [...raw, ...S.lessonBookings(lessons)];
    draw();
  }

  el.innerHTML = `
  <header class="cal-head rooms-head">
    <h1 class="page-title">특별실 활용</h1>
    <div class="cal-nav">
      <button type="button" class="icon-btn" data-nav="-1" aria-label="이전">${U.svg(U.ICON.prev, 20)}</button>
      <label class="date-pick"><span class="cal-title small" data-title aria-live="polite"></span>
        <input type="date" class="sr" data-date aria-label="날짜 고르기"></label>
      <button type="button" class="icon-btn" data-nav="1" aria-label="다음">${U.svg(U.ICON.next, 20)}</button>
      <button type="button" class="btn btn-sm" data-today>오늘</button>
    </div>
    <div class="seg-btns" role="group" aria-label="보기 방식">
      <button type="button" data-view="day">하루</button>
      <button type="button" data-view="week">한 주</button>
    </div>
    <button type="button" class="btn btn-primary" data-add>+ 특별실 예약</button>
  </header>
  <div class="msg msg-holiday" data-hol hidden></div>
  <div class="rooms-body">
    <section class="rgrid-wrap" aria-label="특별실별 교시 사용 현황" data-grid></section>
    <aside class="rooms-side">
      <section class="card side-card" aria-labelledby="freeT">
        <h2 id="freeT" data-free-title>비어 있는 곳</h2>
        <div class="pchips small-chips" role="group" aria-label="교시 고르기" data-pick></div>
        <div class="free-list" data-free aria-live="polite"></div>
      </section>
      <section class="card side-card" aria-labelledby="useT">
        <h2 id="useT">이번 주 이용률</h2>
        <span class="hint" data-use-hint></span>
        <div class="usage" data-usage></div>
      </section>
      <div class="msg msg-notice">일정을 입력할 때 장소를 특별실로 고르면 여기에 자동으로 예약돼요. 같은 교시에 이미 예약이 있으면 저장 전에 알려 줘요.</div>
    </aside>
  </div>`;

  const monday = () => S.mondayOf(mem.date);
  function watch() {
    const from = monday(), to = S.addDays(from, 4);
    if (key === from) return;
    key = from;
    unB?.(); unH?.(); bookings = null; raw = null; holidays = []; weekEvents = [];
    unB = BK.watchBookings(from, to, (l) => { raw = l || []; merge(); });
    unH = store.watchEvents(from, to, (l) => { weekEvents = l || []; holidays = weekEvents.filter(e => e.kind === 'holiday'); merge(); });
    draw();
  }

  function draw() {
    const st = store.settingsOrDefault();
    const n = st.periods.length;
    $$('[data-view]', el).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === mem.view)));
    const mon = monday(), fri = S.addDays(mon, 4);
    $('[data-title]', el).textContent = mem.view === 'day' ? U.dayTitle(mem.date) : S.rangeLabel(mon);
    $('[data-date]', el).value = mem.date;
    $('[data-nav="-1"]', el).setAttribute('aria-label', mem.view === 'day' ? '이전 날' : '이전 주');
    $('[data-nav="1"]', el).setAttribute('aria-label', mem.view === 'day' ? '다음 날' : '다음 주');
    const hol = holidays.filter(h => mem.view === 'day' ? h.date === mem.date : true);
    const holBox = $('[data-hol]', el);
    holBox.hidden = !hol.length;
    holBox.textContent = hol.length ? `휴일 · ${hol.map(h => `${mem.view === 'week' ? md(h.date) + ' ' : ''}${h.title}`).join(', ')}` : '';

    const grid = $('[data-grid]', el);
    if (bookings === null) { grid.innerHTML = '<p class="muted pad">불러오는 중이에요…</p>'; }
    else if (!store.state.rooms.length) { grid.innerHTML = '<div class="empty">특별실이 없어요. 관리자 화면에서 추가해 주세요.</div>'; }
    else grid.innerHTML = mem.view === 'day' ? dayHtml(st, n) : weekHtml(mon);

    // 오른쪽: 비어 있는 곳
    const nowP = mem.date === today ? S.currentPeriod(st, nowHm()) : null;
    if (!mem.p || mem.p > n) mem.p = nowP || 1;
    $('[data-pick]', el).innerHTML = S.range(1, n).map(p => `<button type="button" class="chip" data-pickp="${p}" aria-pressed="${p === mem.p}" aria-label="${p}교시${p === nowP ? ' (지금)' : ''}">${p}</button>`).join('');
    $('[data-free-title]', el).textContent = `${mem.view === 'day' && mem.date !== today ? md(mem.date) + ' ' : mem.view === 'week' ? md(mem.date) + ' ' : ''}${mem.p}교시에 비어 있는 곳${mem.p === nowP ? ' (지금)' : ''}`;
    const free = bookings ? S.freeRooms(store.state.rooms, bookings, mem.date, mem.p) : [];
    $('[data-free]', el).innerHTML = bookings === null ? '' : free.length
      ? free.map(r => `<button type="button" class="free-chip" data-quick="${esc(r.id)}" title="${esc(r.name)} ${mem.p}교시 예약하기">${esc(r.name)}</button>`).join('')
      : '<span class="muted small">비어 있는 특별실이 없어요</span>';

    // 이번 주 이용률 (휴일·방학 뺀 평일)
    const days = S.range(0, 4).map(i => S.addDays(mon, i)).filter(d => !holidays.some(h => h.date === d) && !S.inVacation(d, st));
    $('[data-use-hint]', el).textContent = `${S.rangeLabel(mon)} · 수업하는 날 ${days.length}일 × 예약 가능 교시 중 예약된 교시`;
    const use = bookings ? S.roomUsage(store.state.rooms, bookings, days) : [];
    $('[data-usage]', el).innerHTML = use.map(u => `<div class="use-row"><span class="nm">${esc(u.room.name)}</span>
      <span class="bar" role="img" aria-label="${esc(u.room.name)} ${u.pct}%"><span style="width:${u.pct}%"></span></span><span class="pct">${u.pct}%</span></div>`).join('');
  }

  function dayHtml(st, n) {
    const rows = S.roomDayRows(store.state.rooms, bookings, mem.date, n);
    const me = A.getUser();
    return `<div class="rgrid" style="--n:${n}" role="table" aria-label="${esc(U.dayTitle(mem.date))} 특별실 예약">
      <div class="rg-row rg-head" role="row"><span role="columnheader" class="rg-corner"><span class="sr">특별실</span></span>
        ${st.periods.map(p => `<span role="columnheader" class="rg-ph">${p.no}교시<small>${p.start}</small></span>`).join('')}</div>
      ${rows.map(r => `<div class="rg-row ${r.hidden ? 'is-hidden' : ''}" role="row">
        <span role="rowheader" class="rg-room"><b>${esc(r.room.name)}</b><small>${esc(r.hidden ? '숨김' : r.room.location || '')}</small></span>
        ${r.cells.map(c => `<div role="cell" class="rg-cell ${c.conflict ? 'conflict' : ''} ${c.allowed ? '' : 'no'}" data-room="${esc(r.room.id)}" data-p="${c.p}">
          ${c.conflict ? '<span class="clash">겹침</span>' : ''}
          ${c.list.map(b => { const [bg, fg] = gradeColor(b); return `<button type="button" class="bk${b.lesson ? ' bk-lesson' : ''}" data-bk="${esc(b.id)}" style="background:${bg};color:${fg}" aria-label="${esc(`${r.room.name} ${c.p}교시 ${b.title} ${S.bookingOwner(b)}`)}"><span class="t">${esc(b.title)}</span><span class="o">${esc(S.bookingOwner(b))}${b.createdBy === me?.id ? ' · 나' : ''}</span></button>`; }).join('')}
          ${!c.list.length ? (c.allowed && !r.hidden ? `<button type="button" class="bk-add" data-new aria-label="${esc(r.room.name)} ${c.p}교시 예약">+ 예약</button>` : `<span class="no-txt">${r.hidden ? '' : '예약 안 됨'}</span>`) : ''}
        </div>`).join('')}
      </div>`).join('')}
    </div>`;
  }

  function weekHtml(mon) {
    const days = S.range(0, 4).map(i => S.addDays(mon, i));
    const rooms = store.state.rooms.filter(r => r.active || bookings.some(b => b.roomId === r.id));
    return `<div class="rgrid rweek" style="--n:5" role="table" aria-label="${esc(S.rangeLabel(mon))} 특별실 예약">
      <div class="rg-row rg-head" role="row"><span role="columnheader" class="rg-corner"><span class="sr">특별실</span></span>
        ${days.map(d => `<span role="columnheader" class="rg-ph ${d === today ? 'today' : ''} ${holidays.some(h => h.date === d) ? 'hol' : ''}">${S.WEEKDAY_KO[S.weekday(d)]}<small>${md(d)}</small></span>`).join('')}</div>
      ${rooms.map(r => `<div class="rg-row ${r.active ? '' : 'is-hidden'}" role="row">
        <span role="rowheader" class="rg-room"><b>${esc(r.room?.name || r.name)}</b><small>${esc(r.active ? r.location || '' : '숨김')}</small></span>
        ${days.map(d => {
          const list = bookings.filter(b => b.roomId === r.id && b.date === d).sort((a, b) => a.p1 - b.p1);
          const clash = list.some(a => S.bookingConflicts(a, list, a.id).length);
          return `<div role="cell" class="rg-cell wk-cell ${clash ? 'conflict' : ''}" data-room="${esc(r.id)}" data-day="${d}">
            ${clash ? '<span class="clash">겹침</span>' : ''}
            ${list.map(b => { const [bg, fg] = gradeColor(b); return `<button type="button" class="bk bk-line${b.lesson ? ' bk-lesson' : ''}" data-bk="${esc(b.id)}" style="background:${bg};color:${fg}"><b>${pp(b).replace('교시', '')}</b> ${esc(b.title)}</button>`; }).join('')}
            ${r.active ? `<button type="button" class="bk-add" data-new aria-label="${esc(r.name)} ${md(d)} 예약">+</button>` : ''}
          </div>`;
        }).join('')}
      </div>`).join('')}
    </div>`;
  }

  /* 예약 하나 자세히: 일정 예약이면 일정으로, 직접 예약이면 고치기·지우기 */
  async function openBooking(b) {
    const me = A.getUser();
    const room = store.state.rooms.find(r => r.id === b.roomId);
    const sameSlot = (bookings || []).filter(x => x.id !== b.id && S.bookingConflicts(b, [x]).length);
    if (b.lesson) {
      await U.ask(b.title, `<b>${esc(room?.name || b.roomName)}</b> · ${esc(U.dayTitle(b.date))} · ${esc(S.timeLabel({ type: 'period', p1: b.p1, p2: b.p2 }, store.settingsOrDefault()))}<br>${esc(S.gradesLabel(b.grades))} · ${esc(b.createdByName || '')}
        ${sameSlot.length ? `<br><span class="err-txt">겹침: ${esc(sameSlot.map(x => `${pp(x)} ${x.title}`).join(', '))}</span>` : ''}
        <br><span class="muted small">시간표에서 온 수업이에요. 장소는 내 과목 시간표에서 바꿔요.</span>`, [{ label: '닫기', value: null, kind: 'primary' }]);
      return;
    }
    const body = `<b>${esc(room?.name || b.roomName)}</b> · ${esc(U.dayTitle(b.date))} · ${esc(S.timeLabel({ type: 'period', p1: b.p1, p2: b.p2 }, store.settingsOrDefault()))}<br>
      ${b.grades?.length ? esc(S.gradesLabel(b.grades)) + ' · ' : ''}${b.eventId ? '일정에서 예약' : '직접 예약'} · ${esc(b.createdByName || '')}
      ${b.memo ? `<br><span class="muted">${esc(b.memo)}</span>` : ''}
      ${sameSlot.length ? `<br><span class="err-txt">겹침: ${esc(sameSlot.map(x => `${pp(x)} ${x.title}`).join(', '))}</span>` : ''}`;
    if (b.eventId) {
      const choice = await U.ask(b.title, body + '<br><span class="muted small">일정에서 만든 예약은 일정에서 고치거나 지워요.</span>', [{ label: '닫기', value: null }, { label: '일정 보기', value: 'event', kind: 'primary' }]);
      if (choice !== 'event') return;
      const snap = await F.getDoc(F.doc(db, S.COL.events, b.eventId)).catch(() => null);
      if (!snap?.exists()) { U.toast('일정을 찾을 수 없어요.'); return; }
      const ev = { id: snap.id, ...snap.data() };
      if (S.can(me, 'event.edit', ev)) await FORM.openEventForm({ event: ev });
      else await U.ask(ev.title, `${esc(U.dayTitle(ev.date))} · ${esc(S.timeLabel(ev.time, store.settingsOrDefault()))}<br>등록 ${esc(ev.createdByName || '')}<br><span class="muted small">작성자와 편집 권한자만 수정할 수 있어요.</span>`, [{ label: '닫기', value: null, kind: 'primary' }]);
      return;
    }
    const canEdit = S.can(me, 'booking.edit', b);
    const choice = await U.ask(b.title, body + (canEdit ? '' : '<br><span class="muted small">예약한 사람과 편집 권한자만 고칠 수 있어요.</span>'),
      canEdit ? [{ label: '닫기', value: null }, { label: '지우기', value: 'del', kind: 'danger' }, { label: '고치기', value: 'edit', kind: 'primary' }] : [{ label: '닫기', value: null, kind: 'primary' }]);
    if (choice === 'edit') bookingForm({ booking: b });
    if (choice === 'del') {
      let n = 1; try { n = await BK.groupSize(b.groupId); } catch (x) { /* 하나만 */ }
      const how = n > 1
        ? await U.ask('예약 지우기', `${esc(b.title)}은(는) ${n}주 반복 예약이에요.`, [{ label: '취소', value: null }, { label: '이 날만 지우기', value: 'one', kind: 'danger' }, { label: `${n}개 모두 지우기`, value: 'all', kind: 'danger' }])
        : await U.ask('예약 지우기', `${esc(md(b.date))} ${esc(pp(b))} ${esc(b.title)} 예약을 지울까요?`, [{ label: '취소', value: null }, { label: '지우기', value: 'one', kind: 'danger' }]);
      if (!how) return;
      try { const k = await BK.deleteBooking(b, me, { group: how === 'all' }); U.toast(k > 1 ? `예약 ${k}개를 지웠어요.` : '예약을 지웠어요.'); } catch (x) { U.toast(errText(x)); }
    }
  }

  el.addEventListener('click', (e) => {
    const t = e.target;
    const nav = t.closest('[data-nav]');
    if (nav) {
      const dir = +nav.dataset.nav;
      mem.date = mem.view === 'day' ? weekdayOf(S.addDays(mem.date, dir), dir) : S.addDays(monday(), 7 * dir);
      watch(); draw(); return;
    }
    if (t.closest('[data-today]')) { mem.date = weekdayOf(today, 1); mem.p = null; watch(); draw(); return; }
    const v = t.closest('[data-view]');
    if (v) { mem.view = v.dataset.view; draw(); return; }
    const pk = t.closest('[data-pickp]');
    if (pk) { mem.p = +pk.dataset.pickp; draw(); return; }
    const q = t.closest('[data-quick]');
    if (q) { bookingForm({ roomId: q.dataset.quick, date: mem.date, p: mem.p }); return; }
    const bk = t.closest('[data-bk]');
    if (bk) { const b = bookings?.find(x => x.id === bk.dataset.bk); if (b) openBooking(b); return; }
    const nw = t.closest('[data-new]');
    if (nw) { const c = nw.closest('[data-room]'); bookingForm({ roomId: c.dataset.room, date: c.dataset.day || mem.date, p: c.dataset.p ? +c.dataset.p : null }); return; }
    if (t.closest('[data-add]')) bookingForm({ date: mem.date, p: mem.p });
  });
  $('[data-date]', el).addEventListener('change', (e) => { if (S.isValidYmd(e.target.value)) { mem.date = e.target.value; mem.p = null; watch(); draw(); } });
  $('.date-pick', el).addEventListener('click', () => { try { $('[data-date]', el).showPicker(); } catch (x) { /* 지원 안 함 */ } });

  const off = store.on((w) => { if (w === 'rooms' || w === 'settings') draw(); });
  watch();
  return () => { unB?.(); unH?.(); unTT(); off(); };
}

function nowHm() { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }

/* ---------- 예약 입력 창 (새로 / 고치기) ---------- */
export function bookingForm({ booking = null, roomId = null, date, p = null } = {}) {
  const st = store.settingsOrDefault();
  const rooms = store.state.rooms.filter(r => r.active || r.id === booking?.roomId);
  const b = booking || { roomId: roomId || rooms[0]?.id, date, p1: p || 1, p2: p || 1, title: '', grades: [], memo: '' };
  const n = st.periods.length;
  const opt = (sel) => S.range(1, n).map(x => `<option value="${x}" ${x === sel ? 'selected' : ''}>${x}교시 (${st.periods[x - 1].start})</option>`).join('');
  const body = `
    <div class="field"><label for="bkRoom">특별실</label><select class="input" id="bkRoom" name="room">${rooms.map(r => `<option value="${esc(r.id)}" ${r.id === b.roomId ? 'selected' : ''}>${esc(r.name)} · ${esc(S.periodsText(r.periods))}</option>`).join('')}</select></div>
    <div class="field"><label for="bkDate">날짜</label><input class="input" type="date" id="bkDate" name="date" value="${esc(b.date)}"></div>
    <div class="field"><span class="flabel" id="bkPL">교시</span><div class="row-tilde" role="group" aria-labelledby="bkPL">
      <select class="input" name="p1" aria-label="시작 교시">${opt(b.p1)}</select><span aria-hidden="true">~</span><select class="input" name="p2" aria-label="끝 교시">${opt(b.p2)}</select></div></div>
    <div class="field"><label for="bkTitle">무엇에 쓰나요</label><input class="input" id="bkTitle" name="title" maxlength="60" placeholder="예: 6학년 과학 실험" value="${esc(b.title)}"></div>
    <fieldset class="fs"><legend>학년 <span class="muted">(선택)</span></legend><div class="grades g6">${S.GRADES.map(g => `<button type="button" class="chip" data-g="${g}" aria-pressed="${(b.grades || []).includes(g)}" aria-label="${g}학년">${g}</button>`).join('')}</div></fieldset>
    <div class="field"><label for="bkMemo">메모 <span class="muted">(선택)</span></label><input class="input" id="bkMemo" name="memo" maxlength="100" value="${esc(b.memo || '')}"></div>
    ${booking ? '' : `<div class="field"><label for="bkRep">반복</label><select class="input" id="bkRep" name="repeat"><option value="1">이번만</option>${S.range(2, 20).map(k => `<option value="${k}">매주 같은 요일 ${k}주 동안</option>`).join('')}</select>
      <p class="hint">반복하면 휴일·방학인 날은 빼고 넣어요.</p></div>`}
    <div class="msg" data-room-msg hidden></div>`;

  let timer = null;
  const read = (f) => {
    const room = rooms.find(r => r.id === f.elements.room.value);
    return {
      room,
      input: { roomId: room?.id, roomName: room?.name || '', date: f.elements.date.value, p1: +f.elements.p1.value, p2: +f.elements.p2.value, title: f.elements.title.value, grades: $$('[data-g][aria-pressed="true"]', f).map(x => +x.dataset.g), memo: f.elements.memo.value.trim() },
      repeat: booking ? 1 : +f.elements.repeat.value
    };
  };
  async function datesFor(input, repeat) {
    if (repeat <= 1) return [input.date];
    const out = [];
    const last = S.addDays(input.date, 7 * (repeat - 1));
    const snap = await F.getDocs(F.query(F.collection(db, S.COL.events), F.where('date', '>=', input.date), F.where('date', '<=', last)));
    const hol = new Set(snap.docs.map(d => d.data()).filter(e => e.kind === 'holiday').map(e => e.date));
    for (let i = 0; i < repeat; i++) { const d = S.addDays(input.date, 7 * i); if (!hol.has(d) && !S.inVacation(d, st)) out.push(d); }
    return out;
  }
  // 고를 때마다 비어 있는지 바로 보여 줘요
  function check(f) {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const { room, input } = read(f);
      const box = $('[data-room-msg]', f);
      const errs = S.validateBooking({ ...input, title: input.title || '-' }, room);
      if (errs.length) { box.className = 'msg msg-err'; box.textContent = errs[0]; box.hidden = false; return; }
      try {
        const c = await BK.conflicts(input, [input.date], booking?.id, ctxNow());
        box.hidden = false;
        if (c.length) { box.className = 'msg msg-err'; box.textContent = `겹쳐요: ${c[0].list.map(x => `${pp(x)} ${x.title}`).join(', ')}`; }
        else { box.className = 'msg msg-ok'; box.textContent = `${room.name} ${md(input.date)} ${pp(input)} 비어 있어요`; }
      } catch (x) { box.hidden = true; }
    }, 250);
  }
  return U.sheetForm({
    title: booking ? '특별실 예약 고치기' : '특별실 예약', saveLabel: booking ? '고친 내용 저장' : '예약하기', body,
    onReady: (f) => {
      f.addEventListener('click', (e) => { const g = e.target.closest('[data-g]'); if (g) g.setAttribute('aria-pressed', String(g.getAttribute('aria-pressed') !== 'true')); });
      f.addEventListener('change', (e) => {
        if (e.target.name === 'p1' && +f.elements.p2.value < +e.target.value) f.elements.p2.value = e.target.value;
        if (e.target.name === 'p2' && +f.elements.p1.value > +e.target.value) f.elements.p1.value = e.target.value;
        check(f);
      });
      check(f);
      if (!booking) setTimeout(() => f.elements.title.focus(), 0);
    },
    onSubmit: async (f) => {
      const { room, input, repeat } = read(f);
      const errs = S.validateBooking(input, room);
      if (errs.length) return errs[0];
      const me = A.getUser();
      if (booking) {
        const c = await BK.conflicts(input, [input.date], booking.id, ctxNow());
        if (c.length && !(await askClash(c))) return 'stay';
        const changed = await BK.updateBooking(booking, input, me);
        U.toast(changed ? '예약을 고쳤어요.' : '바뀐 내용이 없어요.');
        return;
      }
      const dates = await datesFor(input, repeat);
      if (!dates.length) return '넣을 수 있는 날이 없어요 (휴일·방학).';
      const c = await BK.conflicts(input, dates, null, ctxNow());
      if (c.length && !(await askClash(c))) return 'stay';
      const k = await BK.createBookings(input, dates, me);
      U.toast(k > 1 ? `${room.name} ${k}주 예약했어요.` : `${room.name} ${md(input.date)} ${pp(input)} 예약했어요.`);
    }
  });
}

function askClash(c) {
  const t = c.map(x => `${md(x.date)} ${x.list.map(y => `${pp(y)} ${y.title}`).join(', ')}`).join(' / ');
  return U.ask('특별실 예약이 겹쳐요', `${esc(t)}<br>그래도 예약할까요? 특별실 활용표에 겹침으로 표시돼요.`,
    [{ label: '돌아가기', value: false }, { label: '그래도 예약', value: true, kind: 'primary' }]);
}
