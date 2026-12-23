/* 달력 화면 (목업 Main.dc.html): 월간 달력 + 오른쪽 그날 일정, 목록 보기, 보기 범위 거르기
   "월간계획" 단추: 월간계획 구글 문서를 새 창에서 그 달 탭으로 열어요 */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, U, store, A, FORM, C] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`),
  import(`./auth.js?v=${V}`), import(`./form.js?v=${V}`), import(`./cards.js?v=${V}`)
]);
const { $, $$, esc } = U;

// 다른 화면에 갔다 와도 보던 달·날짜·보기를 기억해요
const mem = { ym: null, sel: null, view: 'month', filter: 'all' };
const FILTERS = [['all', '전체'], ['school', '전교'], ['grade', '학년'], ['dept', '부서'], ['duty', '근무상황']];
const pad = (n) => String(n).padStart(2, '0');

function monthGrid(y, m) {                  // m: 1~12. 일요일부터 시작하는 칸들
  const first = `${y}-${pad(m)}-01`;
  const start = S.addDays(first, -S.weekday(first));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const rows = Math.ceil((S.weekday(first) + days) / 7);
  return Array.from({ length: rows * 7 }, (_, i) => S.addDays(start, i));
}

export function mount(el) {
  const today = U.todayYmd();
  if (!mem.ym) { mem.ym = today.slice(0, 7); mem.sel = today; }
  let events = null;               // null = 불러오는 중
  let unwatch = null;
  let watchKey = '';

  el.innerHTML = `
  <header class="cal-head">
    <div class="cal-nav">
      <button type="button" class="icon-btn" data-nav="-1" aria-label="이전 달">${U.svg(U.ICON.prev, 20)}</button>
      <h1 class="cal-title" data-title aria-live="polite"></h1>
      <button type="button" class="icon-btn" data-nav="1" aria-label="다음 달">${U.svg(U.ICON.next, 20)}</button>
      <button type="button" class="btn btn-sm" data-today>오늘</button>
      <button type="button" class="btn btn-sm phone-only" data-tools-btn aria-expanded="false" aria-controls="calTools">보기</button>
    </div>
    <div class="cal-tools" id="calTools" data-tools>
    <div class="seg-btns" role="group" aria-label="보기 방식">
      <button type="button" data-view="month">월</button>
      <button type="button" data-view="list">목록</button>
    </div>
    <div class="filters" role="group" aria-label="보기 범위">
      ${FILTERS.map(([k, l]) => `<button type="button" class="pill" data-filter="${k}" style="--c:${k === 'all' ? '#165A49' : U.SCOPE_COLOR[k][1]}">${l}</button>`).join('')}
    </div>
    <button type="button" class="btn btn-sm print-btn" data-print="landscape" aria-label="인쇄">인쇄</button>
    <a class="btn btn-sm doc-link" data-doclink target="_blank" rel="noopener" hidden>월간계획 문서 <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg><span class="sr">(새 창)</span></a>
    </div>
    <button type="button" class="btn btn-primary cal-add" data-add>+ 일정 추가</button>
  </header>
  <div class="cal-body">
    <section class="cal-grid-wrap" aria-label="월간 달력" data-month>
      <div class="cal-week">${['일', '월', '화', '수', '목', '금', '토'].map((d, i) => `<span class="${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${d}</span>`).join('')}</div>
      <div class="cal-grid" data-grid></div>
    </section>
    <section class="cal-list" aria-label="이 달 일정 목록" data-list hidden></section>
    <aside class="cal-side" aria-label="선택한 날 일정" data-side></aside>
  </div>
  <button type="button" class="fab phone-only" data-add aria-label="일정 추가">${U.svg('<path d="M12 5v14M5 12h14"/>', 28)}</button>`;

  const lookup = (id) => events?.find(e => e.id === id);
  C.bindCards($('[data-side]', el), lookup);
  C.bindCards($('[data-list]', el), lookup);

  function visible() {
    if (!events) return [];
    return events.filter(e => mem.filter === 'all' || e.kind === 'holiday' || S.scopeKey(e) === mem.filter);
  }

  function rewatch() {
    const [y, m] = mem.ym.split('-').map(Number);
    const cells = monthGrid(y, m);
    const key = `${cells[0]}_${cells.at(-1)}`;
    if (key === watchKey) return;
    watchKey = key;
    unwatch?.();
    events = null;
    unwatch = store.watchEvents(cells[0], cells.at(-1), (list) => {
      events = list || [];
      if (list === null) U.toast('일정을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.');
      draw();
    });
  }

  function draw() {
    const [y, m] = mem.ym.split('-').map(Number);
    const settings = store.settingsOrDefault();
    $('[data-title]', el).textContent = `${y}년 ${m}월`;
    $$('[data-view]', el).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === mem.view)));
    $$('[data-filter]', el).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.filter === mem.filter)));
    $('[data-tools-btn]', el).textContent = mem.filter === 'all' ? '보기' : `보기: ${FILTERS.find(f => f[0] === mem.filter)[1]}`;   // 거르는 중이면 접혀 있어도 알 수 있게
    $('[data-month]', el).hidden = mem.view !== 'month';
    $('[data-list]', el).hidden = mem.view !== 'list';
    $('[data-side]', el).hidden = mem.view !== 'month';
    const vis = visible();
    const byDate = {};
    vis.forEach(e => { (byDate[e.date] ||= []).push(e); });

    if (mem.view === 'month') {
      const cells = monthGrid(y, m);
      const grid = $('[data-grid]', el);
      grid.style.gridTemplateRows = `repeat(${cells.length / 7}, minmax(0, 1fr))`;
      grid.innerHTML = cells.map(d => {
        const inMonth = d.slice(0, 7) === mem.ym;
        const list = C.sortDay(byDate[d] || [], settings);
        const wd = S.weekday(d);
        const holiday = list.some(e => e.kind === 'holiday');
        const num = +d.slice(8);
        const label = inMonth ? num : `${+d.slice(5, 7)}/${num}`;
        const cls = ['cal-cell', inMonth ? '' : 'out', d === mem.sel ? 'sel' : '', d === today ? 'today' : '', holiday || wd === 0 ? 'red' : wd === 6 ? 'blue' : ''].join(' ');
        const shown = list.slice(0, 3);
        return `<button type="button" class="${cls}" data-date="${d}" aria-label="${esc(U.dayTitle(d))} 일정 ${list.length}개" ${d === mem.sel ? 'aria-current="date"' : ''}>
          <span class="num">${label}</span>
          ${shown.map(e => { const [bg, fg] = U.SCOPE_COLOR[S.scopeKey(e)]; return `<span class="chip-ev" style="background:${bg};color:${fg}">${e.kind === 'holiday' ? '*' : ''}${esc(e.title)}</span>`; }).join('')}
          ${list.length > 3 ? `<span class="more">+${list.length - 3}</span>` : ''}
          ${list.length ? `<span class="dots" aria-hidden="true">${list.slice(0, 4).map(e => `<i style="background:${U.SCOPE_COLOR[S.scopeKey(e)][1]}"></i>`).join('')}</span>` : ''}
        </button>`;
      }).join('');
      drawSide(byDate, settings);
    } else {
      const days = Object.keys(byDate).filter(d => d.slice(0, 7) === mem.ym).sort();
      $('[data-list]', el).innerHTML = events === null ? '<p class="muted">불러오는 중이에요…</p>'
        : days.length ? days.map(d => `<h2 class="list-day ${d === today ? 'today' : ''}">${esc(U.dayTitle(d))}</h2>${C.sortDay(byDate[d], settings).map(e => C.cardHtml(e)).join('')}`).join('')
          : '<div class="empty">이 달은 등록된 일정이 없어요</div>';
    }
  }

  /* 월간계획 문서 링크: 문서 ID는 settings/docs, 그 달 탭은 앱스 스크립트에 물어봐요(못 받으면 첫 탭) */
  let docInfo = null, linkSeq = 0;
  async function drawDocLink() {
    const a = $('[data-doclink]', el), seq = ++linkSeq;
    const m = +mem.ym.slice(5, 7);
    try {
      const DS = await import(`./docsync.js?v=${V}`);
      if (!docInfo) docInfo = await DS.docsSettings();
      if (seq !== linkSeq) return;
      if (!docInfo.monthlyDocId) { a.hidden = true; return; }
      a.href = DS.docUrl(docInfo.monthlyDocId, '', 'edit');
      a.title = `${m}월 월간계획을 새 창에서 열어요`;
      a.hidden = false;
      const tab = DS.monthTabId(await DS.docTabs(docInfo.monthlyDocId), m);
      if (seq === linkSeq && tab) a.href = DS.docUrl(docInfo.monthlyDocId, tab, 'edit');
    } catch (x) { console.warn(x); }
  }

  function drawSide(byDate, settings) {
    const side = $('[data-side]', el);
    const list = C.sortDay(byDate[mem.sel] || [], settings);
    side.innerHTML = `<div class="side-head"><h2>${esc(U.dayTitle(mem.sel))}</h2><span class="muted">${list.length ? `일정 ${list.length}개` : ''}</span></div>
      ${events === null ? '<p class="muted">불러오는 중이에요…</p>'
        : list.length ? list.map(e => C.cardHtml(e)).join('') : '<div class="empty">이 날은 등록된 일정이 없어요</div>'}`;
  }

  function go(ym, sel) {
    mem.ym = ym; mem.sel = sel || (ym === today.slice(0, 7) ? today : `${ym}-01`);
    rewatch(); draw(); drawDocLink();
  }

  el.addEventListener('click', (e) => {
    const t = e.target;
    const cell = t.closest('[data-date]');
    if (cell) {
      const d = cell.dataset.date;
      if (d.slice(0, 7) !== mem.ym) { go(d.slice(0, 7), d); return; }
      mem.sel = d; draw();
      if (!window.matchMedia('(min-width: 1100px)').matches) $('[data-side]', el).scrollIntoView({ behavior: 'smooth', block: 'nearest' });   // 이미 보이면 움직이지 않아요
      return;
    }
    const nav = t.closest('[data-nav]');
    if (nav) { const [y, m] = mem.ym.split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1 + +nav.dataset.nav, 1)); go(`${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}`); return; }
    const tb = t.closest('[data-tools-btn]');          // 휴대폰: 보기 방식·거르기·인쇄·문서 링크를 접었다 펴요
    if (tb) { const on = $('[data-tools]', el).classList.toggle('open'); tb.setAttribute('aria-expanded', String(on)); return; }
    if (t.closest('[data-today]')) { go(today.slice(0, 7), today); return; }
    const v = t.closest('[data-view]'); if (v) { mem.view = v.dataset.view; draw(); return; }
    const f = t.closest('[data-filter]'); if (f) { mem.filter = f.dataset.filter; draw(); return; }
    if (t.closest('[data-add]')) FORM.openEventForm({ date: mem.sel });
  });

  const off = store.on((what) => { if (what === 'rooms' || what === 'settings' || what === 'staff') draw(); });
  rewatch(); draw(); drawDocLink();
  return () => { unwatch?.(); off(); };
}
