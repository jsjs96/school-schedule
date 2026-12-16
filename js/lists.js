/* 근무상황 화면, 내가 등록한 일정 화면 */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, U, store, A, FORM, C] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`),
  import(`./auth.js?v=${V}`), import(`./form.js?v=${V}`), import(`./cards.js?v=${V}`)
]);
const { $, $$, esc } = U;
const pad = (n) => String(n).padStart(2, '0');

/* ---------- 근무상황: 한 달 치 출장·연가·조퇴 (목록 / 달력) ---------- */
let dutyYm = null;
let dutyView = 'cal';
const DUTY_TONE = { 출장: 'd-trip', 연가: 'd-leave', 조퇴: 'd-early' };
export function mountDuty(el) {
  const today = U.todayYmd();
  dutyYm ||= today.slice(0, 7);
  let list = null, unwatch = null;
  el.innerHTML = `
  <header class="page-head">
    <h1 class="page-title">근무상황</h1>
    <div class="cal-nav">
      <button type="button" class="icon-btn" data-nav="-1" aria-label="이전 달">${U.svg(U.ICON.prev, 20)}</button>
      <h2 class="cal-title small" data-title aria-live="polite"></h2>
      <button type="button" class="icon-btn" data-nav="1" aria-label="다음 달">${U.svg(U.ICON.next, 20)}</button>
    </div>
    <div class="seg-btns" role="group" aria-label="보기 방식"><button type="button" data-view="cal">달력</button><button type="button" data-view="list">목록</button></div>
    <button type="button" class="btn btn-sm print-btn" data-print="landscape" aria-label="인쇄">인쇄</button>
    <button type="button" class="btn btn-primary" data-add>+ 근무상황 추가</button>
  </header>
  <section class="cal-grid-wrap duty-cal" aria-label="근무상황 달력" data-cal hidden>
    <div class="cal-week">${['일', '월', '화', '수', '목', '금', '토'].map((d, i) => `<span class="${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${d}</span>`).join('')}</div>
    <div class="cal-grid" data-grid></div>
  </section>
  <p class="duty-legend" data-legend hidden><span class="dchip d-trip">출장</span><span class="dchip d-leave">연가</span><span class="dchip d-early">조퇴</span><span class="muted small">날짜를 누르면 그날 자세히 보여요</span></p>
  <section class="day-list" data-list aria-live="polite"></section>`;
  C.bindCards($('[data-list]', el), (id) => list?.find(e => e.id === id));

  function watch() {
    unwatch?.(); list = null; draw();
    const [y, m] = dutyYm.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    unwatch = store.watchEvents(`${dutyYm}-01`, `${dutyYm}-${pad(last)}`, (all) => {
      list = (all || []).filter(e => e.kind === 'duty'); draw();
    });
  }
  function draw() {
    const [y, m] = dutyYm.split('-').map(Number);
    $('[data-title]', el).textContent = `${y}년 ${m}월`;
    $$('[data-view]', el).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === dutyView)));
    $('[data-cal]', el).hidden = dutyView !== 'cal';
    $('[data-legend]', el).hidden = dutyView !== 'cal';
    const box = $('[data-list]', el);
    if (list === null) { box.innerHTML = '<p class="muted">불러오는 중이에요…</p>'; return; }
    const settings = store.settingsOrDefault();
    const by = {}; list.forEach(e => { (by[e.date] ||= []).push(e); });
    if (dutyView === 'cal') drawCal(y, m, by, settings);
    const days = dutyView === 'cal' ? (sel && by[sel] ? [sel] : []) : Object.keys(by).sort();
    if (!list.length) { box.innerHTML = '<div class="empty">이 달은 등록된 근무상황이 없어요</div>'; return; }
    if (!days.length) { box.innerHTML = dutyView === 'cal' ? '' : '<div class="empty">이 달은 등록된 근무상황이 없어요</div>'; return; }
    box.innerHTML = days.map(d => `<h2 class="list-day ${d === today ? 'today' : ''}">${esc(U.dayTitle(d))}</h2>${C.sortDay(by[d], settings).map(e => C.cardHtml(e)).join('')}`).join('');
  }
  /* 달력: 칸마다 그날 근무상황 사람 이름 (출장 파랑 · 연가 초록 · 조퇴 주황) */
  function drawCal(y, m, by, settings) {
    const first = `${dutyYm}-01`, start = S.addDays(first, -S.weekday(first));
    const n = new Date(Date.UTC(y, m, 0)).getUTCDate(), rows = Math.ceil((S.weekday(first) + n) / 7);
    const grid = $('[data-grid]', el);
    grid.style.gridTemplateRows = `repeat(${rows}, minmax(0, 1fr))`;
    grid.innerHTML = Array.from({ length: rows * 7 }, (_, i) => S.addDays(start, i)).map(d => {
      const inM = d.slice(0, 7) === dutyYm, wd = S.weekday(d), l = inM ? C.sortDay(by[d] || [], settings) : [];
      const cls = ['cal-cell', inM ? '' : 'out', d === today ? 'today' : '', d === sel ? 'sel' : '', wd === 0 ? 'red' : wd === 6 ? 'blue' : ''].join(' ');
      return `<button type="button" class="${cls}" data-date="${d}" ${inM ? '' : 'tabindex="-1"'} aria-label="${esc(U.dayTitle(d))} 근무상황 ${l.length}건"><span class="num">${+d.slice(8)}</span>${l.slice(0, 4).map(e => `<span class="dchip ${DUTY_TONE[e.dutyType] || ''}">${esc(e.dutyStaffName || e.title)} ${esc(e.dutyType || '')}</span>`).join('')}${l.length > 4 ? `<span class="more">+${l.length - 4}</span>` : ''}${l.length ? `<span class="dots" aria-hidden="true">${l.slice(0, 4).map(e => `<i class="${DUTY_TONE[e.dutyType] || ''}"></i>`).join('')}</span>` : ''}</button>`;
    }).join('');
  }
  let sel = today.slice(0, 7) === dutyYm ? today : null;

  el.addEventListener('click', (e) => {
    const v = e.target.closest('[data-view]');
    if (v) { dutyView = v.dataset.view; draw(); return; }
    const cell = e.target.closest('[data-date]');
    if (cell) { if (cell.dataset.date.slice(0, 7) === dutyYm) { sel = cell.dataset.date; draw(); $('[data-list]', el).scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } return; }
    const nav = e.target.closest('[data-nav]');
    if (nav) { const [y, m] = dutyYm.split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1 + +nav.dataset.nav, 1)); dutyYm = `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}`; sel = today.slice(0, 7) === dutyYm ? today : null; watch(); }
    if (e.target.closest('[data-add]')) FORM.openEventForm({ kind: 'duty', date: dutyYm === today.slice(0, 7) ? today : `${dutyYm}-01` });
  });
  const off = store.on((w) => { if (w === 'rooms' || w === 'staff') draw(); });
  watch();
  return () => { unwatch?.(); off(); };
}

/* ---------- 내가 등록한 일정 ---------- */
export function mountMine(el) {
  const today = U.todayYmd();
  let list = null, showPast = 20;
  el.innerHTML = `
  <header class="page-head">
    <h1 class="page-title">내가 등록한 일정</h1>
    <button type="button" class="btn btn-primary" data-add>+ 일정 추가</button>
  </header>
  <section data-list aria-live="polite"></section>`;
  C.bindCards($('[data-list]', el), (id) => list?.find(e => e.id === id));
  const unwatch = store.watchMine(A.getUser().id, (l) => { list = l || []; draw(); });

  function draw() {
    const box = $('[data-list]', el);
    if (list === null) { box.innerHTML = '<p class="muted">불러오는 중이에요…</p>'; return; }
    const settings = store.settingsOrDefault();
    const byTime = (a, b) => a.date.localeCompare(b.date) || S.startMinute(a.time, settings) - S.startMinute(b.time, settings);
    const up = list.filter(e => e.date >= today).sort(byTime);
    const past = list.filter(e => e.date < today).sort((a, b) => byTime(b, a));
    box.innerHTML = `
      <h2 class="sec-title">다가오는 일정 <span class="muted">${up.length}개</span></h2>
      ${up.length ? up.map(e => C.cardHtml(e, { showDate: true })).join('') : '<div class="empty">다가오는 일정이 없어요</div>'}
      <h2 class="sec-title">지난 일정 <span class="muted">${past.length}개</span></h2>
      ${past.length ? past.slice(0, showPast).map(e => C.cardHtml(e, { showDate: true })).join('') : '<div class="empty">지난 일정이 없어요</div>'}
      ${past.length > showPast ? '<button type="button" class="btn btn-block" data-more>더 보기</button>' : ''}`;
  }
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-more]')) { showPast += 20; draw(); }
    if (e.target.closest('[data-add]')) FORM.openEventForm({ date: today });
  });
  const off = store.on((w) => { if (w === 'rooms' || w === 'staff') draw(); });
  return () => { unwatch(); off(); };
}
