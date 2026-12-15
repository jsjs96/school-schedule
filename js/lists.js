/* 근무상황 화면, 내가 등록한 일정 화면 */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, U, store, A, FORM, C] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`),
  import(`./auth.js?v=${V}`), import(`./form.js?v=${V}`), import(`./cards.js?v=${V}`)
]);
const { $, esc } = U;
const pad = (n) => String(n).padStart(2, '0');

/* ---------- 근무상황: 한 달 치 출장·연가·조퇴 ---------- */
let dutyYm = null;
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
    <button type="button" class="btn btn-primary" data-add>+ 근무상황 추가</button>
  </header>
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
    const box = $('[data-list]', el);
    if (list === null) { box.innerHTML = '<p class="muted">불러오는 중이에요…</p>'; return; }
    if (!list.length) { box.innerHTML = '<div class="empty">이 달은 등록된 근무상황이 없어요</div>'; return; }
    const settings = store.settingsOrDefault();
    const by = {}; list.forEach(e => { (by[e.date] ||= []).push(e); });
    box.innerHTML = Object.keys(by).sort().map(d => `<h2 class="list-day ${d === today ? 'today' : ''}">${esc(U.dayTitle(d))}</h2>${C.sortDay(by[d], settings).map(e => C.cardHtml(e)).join('')}`).join('');
  }
  el.addEventListener('click', (e) => {
    const nav = e.target.closest('[data-nav]');
    if (nav) { const [y, m] = dutyYm.split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1 + +nav.dataset.nav, 1)); dutyYm = `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}`; watch(); }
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
