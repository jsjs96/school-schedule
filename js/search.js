/* 일정 찾기 + 지난 학년도 일정 가져오기
   - 학년도(올해·작년·재작년)를 고르고 제목·장소·대상·담당·등록자·메모로 찾아요(띄어쓰기로 여러 낱말).
   - 카드마다 "복사"(일정 카드에 있어요)로 하나씩 새 일정 창을 열 수 있어요.
   - 지난 학년도에서는 여러 개를 골라 "올해로 가져오기": 같은 주·같은 요일로 날짜를 옮겨 한 번에 넣어요.
     옮긴 날이 휴일이거나 같은 제목이 이미 있으면 알려 주고 빼요. */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, U, store, A, C, EV] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`),
  import(`./auth.js?v=${V}`), import(`./cards.js?v=${V}`), import(`./events.js?v=${V}`)
]);
const { $, $$, esc } = U;
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const md = (s) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}(${WD[S.weekday(s)]})`;
const mem = { year: null, q: '', kind: 'all' };
const LIMIT = 200;

export function mount(el) {
  const me = A.getUser();
  const st0 = store.settingsOrDefault();
  if (!mem.year) mem.year = st0.year;
  let list = null, unwatch = null;
  const picked = new Set();

  el.innerHTML = `
  <header class="page-head">
    <h1 class="page-title">일정 찾기</h1>
    <button type="button" class="btn btn-sm" data-print aria-label="찾은 일정 인쇄">인쇄</button>
  </header>
  <div class="card srch">
    <div class="srch-row">
      <input class="input srch-q" type="search" data-q placeholder="예: 운동회, 강당, 6학년, 김공선" aria-label="찾을 말" autocomplete="off">
      <select class="input srch-year" data-year aria-label="학년도"></select>
    </div>
    <div class="seg-btns" role="group" aria-label="종류">
      <button type="button" data-kind="all">전체</button><button type="button" data-kind="event">일정</button><button type="button" data-kind="duty">근무상황</button><button type="button" data-kind="holiday">휴일</button>
    </div>
    <p class="hint" data-hint></p>
  </div>
  <div class="srch-bar" data-bar hidden>
    <label class="check"><input type="checkbox" data-all> <span>보이는 것 모두 고르기</span></label>
    <span class="muted small" data-count></span>
    <button type="button" class="btn btn-primary" data-import>올해로 가져오기</button>
  </div>
  <section class="srch-list" data-list aria-live="polite"></section>`;
  C.bindCards($('[data-list]', el), (id) => list?.find(e => e.id === id));

  $('[data-q]', el).value = mem.q;
  const thisYear = () => store.settingsOrDefault().year;
  const past = () => mem.year < thisYear();
  function drawYears() {
    const y = thisYear();
    $('[data-year]', el).innerHTML = [y, y - 1, y - 2].map(v => `<option value="${v}" ${v === mem.year ? 'selected' : ''}>${v}학년도${v === y ? ' (올해)' : ''}</option>`).join('');
  }
  function watch() {
    unwatch?.(); list = null; picked.clear(); draw();
    const r = S.schoolYearRange(mem.year);
    unwatch = store.watchEvents(r.from, r.to, (l) => { list = l || []; draw(); });
  }
  function found() {
    if (!list) return [];
    const st = store.settingsOrDefault();
    const byKind = list.filter(e => mem.kind === 'all' ? e.kind !== 'holiday' || mem.q : e.kind === mem.kind);
    return S.searchEvents(byKind, mem.q, store.state.rooms)
      .sort((a, b) => a.date.localeCompare(b.date) || S.startMinute(a.time, st) - S.startMinute(b.time, st));
  }
  function draw() {
    drawYears();
    $$('[data-kind]', el).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === mem.kind)));
    const canImport = past() && S.can(me, 'event.create');
    $('[data-hint]', el).textContent = canImport
      ? `지난 학년도예요. 가져올 일정을 고르고 "올해로 가져오기"를 누르면 ${thisYear()}학년도의 같은 주·같은 요일로 옮겨 넣어요.`
      : '띄어쓰기로 여러 낱말을 쓰면 모두 들어 있는 일정만 찾아요.';
    const box = $('[data-list]', el);
    if (list === null) { box.innerHTML = '<p class="muted">불러오는 중이에요…</p>'; $('[data-bar]', el).hidden = true; return; }
    const all = found(), shown = all.slice(0, LIMIT);
    $('[data-bar]', el).hidden = !canImport;
    $('[data-count]', el).textContent = `${picked.size}개 고름`;
    $('[data-import]', el).disabled = !picked.size;
    $('[data-all]', el).checked = shown.length > 0 && shown.every(e => picked.has(e.id));
    if (!all.length) { box.innerHTML = `<div class="empty">${mem.q ? `"${esc(mem.q)}"(이)가 들어간 일정이 없어요` : '이 학년도에는 일정이 없어요'}</div>`; return; }
    let month = '';
    box.innerHTML = `<p class="muted small">${all.length}개${all.length > LIMIT ? ` 중 ${LIMIT}개만 보여요. 낱말을 더 넣어 좁혀 보세요.` : ''}</p>` + shown.map(e => {
      const m = e.date.slice(0, 7);
      const head = m !== month ? `<h2 class="list-day">${+m.slice(0, 4)}년 ${+m.slice(5)}월</h2>` : '';
      month = m;
      const pick = canImport && e.kind !== 'holiday' ? `<label class="srch-pick"><input type="checkbox" data-pick="${esc(e.id)}" ${picked.has(e.id) ? 'checked' : ''} aria-label="${esc(e.title)} 고르기"></label>` : '';
      return `${head}<div class="srch-item">${pick}${C.cardHtml(e, { showDate: true })}</div>`;
    }).join('');
  }

  let qTimer;
  el.addEventListener('input', (e) => {
    if (e.target.matches('[data-q]')) { clearTimeout(qTimer); qTimer = setTimeout(() => { mem.q = e.target.value.trim(); draw(); }, 180); }
  });
  el.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-year]')) { mem.year = +t.value; watch(); }
    if (t.matches('[data-pick]')) { t.checked ? picked.add(t.dataset.pick) : picked.delete(t.dataset.pick); draw(); }
    if (t.matches('[data-all]')) { found().slice(0, LIMIT).filter(x => x.kind !== 'holiday').forEach(x => t.checked ? picked.add(x.id) : picked.delete(x.id)); draw(); }
  });
  el.addEventListener('click', (e) => {
    const k = e.target.closest('[data-kind]');
    if (k) { mem.kind = k.dataset.kind; draw(); return; }
    if (e.target.closest('[data-import]')) importPicked();
  });

  /* 지난 학년도 → 올해: 묶음(여러 날)은 같이 옮겨 하나의 여러 날 일정으로 넣어요 */
  async function importPicked() {
    const years = thisYear() - mem.year;
    const evs = list.filter(e => picked.has(e.id));
    if (!evs.length) return;
    const r = S.schoolYearRange(thisYear());
    let target = [];
    try {
      target = await new Promise((resolve) => { let un = null; un = store.watchEvents(r.from, r.to, (l) => { resolve(l || []); setTimeout(() => un?.(), 0); }); });
    } catch (x) { target = []; }
    const holidays = new Set(target.filter(e => e.kind === 'holiday').map(e => e.date));
    const exists = new Set(target.map(e => `${e.date}|${String(e.title).replace(/\s/g, '')}`));
    // 묶음별로
    const groups = new Map();
    for (const e of evs) { const k = e.groupId || e.id; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
    const plan = [...groups.values()].map(g => {
      g.sort((a, b) => a.date.localeCompare(b.date));
      const dates = g.map(e => S.shiftYearSameWeekday(e.date, years));
      const skip = dates.filter(d => holidays.has(d) || exists.has(`${d}|${String(g[0].title).replace(/\s/g, '')}`));
      return { ev: g[0], from: g.map(e => e.date), dates: dates.filter(d => !skip.includes(d)), skip, why: skip.map(d => holidays.has(d) ? `${md(d)} 휴일` : `${md(d)} 이미 있음`) };
    });
    const ok = plan.filter(p => p.dates.length);
    const lines = plan.map(p => `<li>${esc(p.ev.title)} · ${p.from.map(md).join(', ')} → ${p.dates.length ? p.dates.map(md).join(', ') : '<b>빼요</b>'}${p.why.length ? ` <span class="muted">(${esc(p.why.join(', '))})</span>` : ''}</li>`).join('');
    const go = await U.ask(`${thisYear()}학년도로 가져오기`, `<ul class="imp-list">${lines}</ul>같은 주·같은 요일로 옮겼어요. 시간·장소·대상은 그대로예요. 저장하면 주간·월간계획 문서에도 들어가요(그 일정의 문서 설정대로).`,
      [{ label: '취소', value: false }, { label: `${ok.length}개 넣기`, value: true, kind: 'primary' }]);
    if (!go || !ok.length) return;
    const btn = $('[data-import]', el); btn.disabled = true;
    const ctx = { settings: store.settingsOrDefault(), rooms: store.state.rooms };
    let done = 0; const fail = [];
    for (const p of ok) {
      try { await EV.createEvents(S.copyDraft(p.ev), p.dates, ctx, me); done++; }
      catch (x) { console.error(x); fail.push(p.ev.title); }
    }
    picked.clear();
    U.toast(fail.length ? `${done}개 넣었어요. 못 넣은 것: ${fail.join(', ')}` : `${done}개 일정을 ${thisYear()}학년도에 넣었어요.`);
    draw();
  }

  const off = store.on((w) => { if (w === 'rooms' || w === 'staff') draw(); if (w === 'settings') draw(); });
  watch();
  setTimeout(() => $('[data-q]', el)?.focus(), 50);
  return () => { unwatch?.(); off(); clearTimeout(qTimer); };
}
