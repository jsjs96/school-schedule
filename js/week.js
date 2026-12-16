/* 이번 주 일정 (목업 Phone.dc.html): 주 머리(몇 주·날짜 띠), 변경 알림 띠, 날짜별 일정, + 버튼
   - 휴대폰 첫 화면이에요. PC에서도 #week 로 열 수 있어요.
   - 줄을 누르면 그 자리에서 자세히(일정 카드)가 펼쳐져요. 수정은 권한이 있을 때만 보여요. */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, U, store, A, FORM, C] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`),
  import(`./auth.js?v=${V}`), import(`./form.js?v=${V}`), import(`./cards.js?v=${V}`)
]);
const { $, $$, esc } = U;

// 왼쪽 색 막대 (목업 색)
export const BAR = { school: '#2E8A6E', grade: '#3B6CC2', dept: '#8A5AB8', duty: '#8D939A', holiday: '#C0362C' };
const NOTICE_DAYS = 7;          // 이 기간 안의 변경·삭제를 알림 띠로 보여 줘요
const md = (s) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`;

/* "1학기 2주" / 방학이면 "방학", 학년도 밖이면 빈 글자 */
export function semText(monday, settings) {
  if (!settings.firstMonday || monday < S.mondayOf(settings.firstMonday)) return '';
  if (S.inVacation(monday, settings) && S.inVacation(S.addDays(monday, 4), settings)) return '방학';
  const { semester, week } = S.semesterWeek(monday, settings);
  return week > 0 ? `${semester}학기 ${week}주` : '';
}

// 다른 화면에 갔다 와도 보던 주를 기억해요
const mem = { monday: null, sel: null };

export function mount(el) {
  const today = U.todayYmd();
  if (!mem.monday) { mem.monday = S.mondayOf(today); mem.sel = S.weekday(today) % 6 === 0 ? mem.monday : today; }
  let events = null, unwatch = null;
  const open = new Set();          // 펼친 일정

  el.innerHTML = `
  <section class="wk">
    <header class="wk-head">
      <div class="wk-top">
        <div class="wk-name">
          <span class="wk-sub" data-sub></span>
          <h1 class="wk-title" data-title aria-live="polite"></h1>
        </div>
        <div class="wk-nav">
          <button type="button" class="wk-today" data-today hidden>이번 주</button>
          <button type="button" class="wk-btn" data-nav="-1" aria-label="이전 주">${U.svg(U.ICON.prev, 20)}</button>
          <button type="button" class="wk-btn" data-nav="1" aria-label="다음 주">${U.svg(U.ICON.next, 20)}</button>
        </div>
      </div>
      <div class="wk-strip" role="group" aria-label="날짜 고르기" data-strip></div>
    </header>
    <div class="wk-notices" data-notices aria-live="polite"></div>
    <div class="wk-days" data-days></div>
    <button type="button" class="fab" data-add aria-label="일정 추가">${U.svg('<path d="M12 5v14M5 12h14"/>', 28)}</button>
  </section>`;

  const daysBox = $('[data-days]', el);
  C.bindCards(daysBox, (id) => events?.find(e => e.id === id));

  function watch() {
    unwatch?.(); events = null; draw();
    unwatch = store.watchEvents(mem.monday, S.addDays(mem.monday, 6), (list) => { events = list || []; draw(); });
  }

  function draw() {
    const settings = store.settingsOrDefault();
    const user = A.getUser();
    $('[data-sub]', el).textContent = [S.monthWeekLabel(mem.monday), semText(mem.monday, settings)].filter(Boolean).join(' · ');
    $('[data-title]', el).textContent = S.rangeLabel(mem.monday);
    $('[data-today]', el).hidden = mem.monday === S.mondayOf(today);

    const by = {};
    (events || []).forEach(e => { (by[e.date] ||= []).push(e); });
    $('[data-strip]', el).innerHTML = [0, 1, 2, 3, 4].map(i => {
      const d = S.addDays(mem.monday, i);
      const n = by[d]?.length || 0;
      const hol = by[d]?.some(e => e.kind === 'holiday');
      return `<button type="button" class="wk-day ${d === mem.sel ? 'on' : ''} ${d === today ? 'is-today' : ''} ${hol ? 'hol' : ''}" data-day="${d}" aria-pressed="${d === mem.sel}" aria-label="${esc(U.dayTitle(d))}${d === today ? ', 오늘' : ''}, 일정 ${n}개">
        <span class="dw">${S.DAYS[i]}</span><span class="dn">${+d.slice(8, 10)}</span><i class="dot" ${n ? '' : 'hidden'}></i></button>`;
    }).join('');

    drawNotices();

    if (events === null) { daysBox.innerHTML = '<p class="muted">불러오는 중이에요…</p>'; return; }
    // 일정이 있는 날 + 고른 날. 주말은 일정이 있을 때만.
    const days = [...new Set([...Object.keys(by), mem.sel])].filter(d => d >= mem.monday && d <= S.addDays(mem.monday, 6)).sort();
    daysBox.innerHTML = days.map(d => {
      const list = C.sortDay(by[d] || [], settings);
      return `<section class="wk-sec" data-date="${d}" aria-label="${esc(U.dayTitle(d))}">
        <h2 class="wk-date ${d === mem.sel ? 'sel' : ''}">${md(d)} (${S.WEEKDAY_KO[S.weekday(d)]})${d === today ? ' · 오늘' : ''}</h2>
        ${list.length ? `<div class="wk-box">${list.map(e => rowHtml(e, settings, user)).join('')}</div>`
          : `<div class="wk-empty">일정이 없어요 <button type="button" class="link-btn strong" data-add-day="${d}">+ 추가</button></div>`}
      </section>`;
    }).join('') || '<div class="empty">이번 주는 등록된 일정이 없어요</div>';
  }

  function rowHtml(ev, settings, user) {
    const key = S.scopeKey(ev);
    const mine = ev.createdBy === user?.id && ev.kind !== 'holiday';
    const tag = ev.kind === 'holiday' ? ev.holidayType : mine ? '내가 등록' : S.SCOPE_KEY_LABEL[key];
    const meta = [S.timeLabel(ev.time, settings), ev.kind === 'duty' ? ev.memo : '', S.placeLabel(ev.place, store.state.rooms), S.gradesLabel(ev.grades), tag].filter(Boolean).join(' · ');
    const lc = ev.lastChange?.at?.toDate?.();
    const changed = lc && Date.now() - lc.getTime() < NOTICE_DAYS * 86400000;
    const isOpen = open.has(ev.id);
    return `<div class="wk-item" data-ev="${esc(ev.id)}">
      <div class="wk-row">
        <button type="button" class="wk-open" data-toggle aria-expanded="${isOpen}">
          <span class="bar" style="background:${BAR[key]}"></span>
          <span class="wk-txt"><span class="t">${ev.kind === 'holiday' ? '*' : ''}${esc(ev.title)}${changed ? '<span class="chg">변경</span>' : ''}</span><span class="m">${esc(meta)}</span></span>
        </button>
        ${S.can(user, 'event.edit', ev) ? '<button type="button" class="wk-edit" data-act="edit">수정</button>' : ''}
      </div>
      ${isOpen ? `<div class="wk-detail">${C.cardHtml(ev)}</div>` : ''}
    </div>`;
  }

  /* 변경 알림 띠: 이번 주 일정이 최근에 바뀌었거나 지워졌으면 */
  function drawNotices() {
    const box = $('[data-notices]', el);
    const end = S.addDays(mem.monday, 6);
    const inWeek = (d) => d && d >= mem.monday && d <= end;
    const since = Date.now() - NOTICE_DAYS * 86400000;
    const seen = new Set();
    const items = store.state.recent.filter(a => {
      if (a.action !== 'update' && a.action !== 'delete') return false;
      const at = a.at?.toDate?.();
      if (!at || at.getTime() < since) return false;
      if (!inWeek(a.date) && !inWeek(a.changes?.date?.from)) return false;
      if (seen.has(a.docId)) return false;            // 같은 일정은 가장 최근 것만
      seen.add(a.docId); return true;
    }).slice(0, 2);
    box.innerHTML = items.map(a => `<p class="wk-notice"><b>${a.action === 'delete' ? '일정 삭제' : '일정 변경'}</b> · ${esc(S.noticeText(a))} <span class="who">${esc(a.byName)} · ${esc(U.whenText(a.at))}</span></p>`).join('');
  }

  el.addEventListener('click', (e) => {
    const t = e.target;
    const nav = t.closest('[data-nav]');
    if (nav) { mem.monday = S.addDays(mem.monday, 7 * +nav.dataset.nav); mem.sel = mem.monday; open.clear(); watch(); return; }
    if (t.closest('[data-today]')) { mem.monday = S.mondayOf(today); mem.sel = S.weekday(today) % 6 === 0 ? mem.monday : today; open.clear(); watch(); return; }
    const day = t.closest('[data-day]');
    if (day) {
      mem.sel = day.dataset.day; draw();
      $(`.wk-sec[data-date="${mem.sel}"]`, el)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const tog = t.closest('[data-toggle]');
    if (tog) { const id = tog.closest('[data-ev]').dataset.ev; open.has(id) ? open.delete(id) : open.add(id); draw(); return; }
    const addDay = t.closest('[data-add-day]');
    if (addDay) { FORM.openEventForm({ date: addDay.dataset.addDay }); return; }
    if (t.closest('[data-add]')) FORM.openEventForm({ date: mem.sel });
  });

  // 휴대폰: 목록을 옆으로 밀면 이전·다음 주
  let sx = null, sy = null;
  daysBox.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  daysBox.addEventListener('touchend', (e) => {
    if (sx === null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    sx = null;
    if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 2) $(`[data-nav="${dx < 0 ? 1 : -1}"]`, el).click();
  });

  const off = store.on((w) => { if (w === 'recent') drawNotices(); else if (w === 'rooms' || w === 'staff' || w === 'settings') draw(); });
  watch();
  return () => { unwatch?.(); off(); };
}
