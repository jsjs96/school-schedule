/* 시간표 대조 › 내 과목 시간표 (목업 MySubject.dc.html, 교과 선생님용)
   - 과목은 여러 개를 함께 골라 한 화면에서 고치고 한 번에 저장할 수 있어요 (위 과목 단추)
   - 주별 입력: 바뀐 것만 입력(흐린 글씨 = 기초시간표), 휴업 체크, 메모 → 오른쪽 "실제 수업(자동)"이 바로 바뀌어요
   - 기초시간표: 1·2학기 기초시간표와 학년별 목표 시수 · 시작 주 (목표를 채우면 그 뒤 수업은 자동으로 빠져요)
   - 고치기는 그 과목 담당 선생님과 관리자만 (can 'timetable.edit'). 다른 사람은 보기만 해요.
   - 휴대폰(v19): 내 과목 먼저(나머지는 "다른 과목"), 입력 방법은 ? 단추로 접고, 고친 것이 있을 때만 아래에 "고친 n칸 저장"
   - 오른쪽: 시수 현황 (목표, 오늘까지, 학년말 예상, 남은, 상태) */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, U, store, A, TD, BK, TT] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`),
  import(`./auth.js?v=${V}`), import(`./timetable-data.js?v=${V}`), import(`./bookings.js?v=${V}`), import(`./timetable.js?v=${V}`)
]);
const { $, $$, esc } = U;
const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const HELP_KEY = 'bonggang-ms-help';      // 이 기기에서 입력 방법을 한 번 봤는지
const errText = (x) => x?.message?.match(/[가-힣]/) ? x.message : '저장하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.';

export function mount(el) {
  const me = A.getUser();
  let st = store.settingsOrDefault();
  let tt = { bases: {}, weeks: {}, ready: false }, events = null, bookings = [], yearEvents = null;
  let unT = null, unE = null, unB = null, yearKey = null, weekKey = null;
  let drafts = {};          // 과목id → 고치는 중인 내용: 주별 { cells, closed, memo } / 기초 { sem1, sem2, targets, roomId, spans }
  let draftsKey = '';       // 무엇을 고치는 중인지 (탭·주). 바뀌면 drafts를 비워요
  if (!TD.mem.week) TD.mem.week = TT.thisWeek(st);

  const subs = () => TT.subjectsWithNames(st);
  const byId = (id) => subs().find(s => s.id === id) || null;
  /* 고른 과목들 (subjects 순서대로). 아무것도 없으면 내 과목 → 첫 과목 */
  const sel = () => {
    const list = subs();
    let ids = (TD.mem.subjectIds || (TD.mem.subjectId ? [TD.mem.subjectId] : [])).filter(id => list.some(s => s.id === id));
    if (!ids.length) {
      const mine = list.filter(s => s.teacherId === me?.id);
      ids = (mine.length ? mine : list.slice(0, 1)).map(s => s.id);
    }
    TD.mem.subjectIds = ids; TD.mem.subjectId = ids[0] || null;
    return list.filter(s => ids.includes(s.id));
  };
  const canEditSub = (s) => !!s && S.can(me, 'timetable.edit', s);
  const editable = () => sel().filter(canEditSub);

  el.innerHTML = `
  <header class="cal-head tt-head">
    <h1 class="page-title" data-h1>내 과목 시간표</h1>
    <div class="sub-chips" role="group" aria-label="과목 고르기 (여러 개 고를 수 있어요)" data-subjects></div>
    <div class="seg-btns" role="tablist" aria-label="입력 종류">
      <button type="button" role="tab" data-tab="base">기초시간표</button>
      <button type="button" role="tab" data-tab="week">주별 입력</button>
    </div>
    <button type="button" class="icon-btn phone-only ms-q" data-help aria-label="입력 방법" aria-expanded="false">?</button>
    <div class="cal-nav" data-weeknav>
      <button type="button" class="icon-btn" data-nav="-1" aria-label="이전 주">${U.svg(U.ICON.prev, 20)}</button>
      <span class="cal-title small" data-title aria-live="polite"></span>
      <button type="button" class="icon-btn" data-nav="1" aria-label="다음 주">${U.svg(U.ICON.next, 20)}</button>
      <button type="button" class="btn btn-sm" data-this>이번 주</button>
    </div>
    <span class="dirty" data-dirty aria-live="polite"></span>
    <button type="button" class="btn btn-primary" data-save>저장</button>
  </header>
  <div class="msg msg-notice" data-ro hidden></div>
  <div data-panel></div>
  <div class="save-bar ms-savebar" data-savebar hidden><button type="button" class="btn btn-primary btn-block" data-save-m>저장</button></div>`;
  /* 입력 방법(휴대폰): 이 기기에서 처음이면 펴 두고, 다음부터는 접어요 */
  function setHelp(on) { el.classList.toggle('help-open', on); $('[data-help]', el).setAttribute('aria-expanded', String(on)); }
  try { setHelp(!localStorage.getItem(HELP_KEY)); localStorage.setItem(HELP_KEY, '1'); } catch (e) { setHelp(false); }

  /* ---------- 데이터 ---------- */
  function watch() {
    st = store.settingsOrDefault();
    TD.mem.week = Math.min(Math.max(TD.mem.week, 1), S.lastWeekNo(st));
    if (yearKey !== st.year) {
      yearKey = st.year; unT?.(); tt = { bases: {}, weeks: {}, ready: false }; yearEvents = null;
      unT = TD.watchYear(st.year, (x) => {
        // 새 내용이 오면(다른 기기에서 고침·방금 저장) 손대지 않은 과목은 새 내용을 따라가요. 고치던 과목만 남겨요
        const keep = dirtySubs();
        for (const id of Object.keys(drafts)) if (!keep.includes(id)) delete drafts[id];
        tt = x; draw();
      });
      TD.loadYearEvents(st).then(l => { yearEvents = l; draw(); }).catch(() => { yearEvents = []; draw(); });
    }
    const mon = S.weekMonday(TD.mem.week, st), fri = S.addDays(mon, 4);
    if (weekKey !== mon) {
      weekKey = mon; unE?.(); unB?.(); events = null; bookings = [];
      unE = store.watchEvents(mon, fri, (l) => { events = l || []; draw(); });
      unB = BK.watchBookings(mon, fri, (l) => { bookings = l || []; draw(); });
    }
    draw();
  }

  const isWeek = () => TD.mem.tab === 'week';
  const savedWeek = (sid) => tt.weeks[sid]?.weeks?.[String(TD.mem.week)] || { cells: {}, closed: [], memo: '' };
  const savedBase = (sid) => { const b = tt.bases[sid]; return { sem1: { ...(b?.sem1 || {}) }, sem2: { ...(b?.sem2 || {}) }, targets: { ...(b?.targets || {}) }, roomId: b?.roomId || '',
    spans: Object.fromEntries(Object.entries(b?.spans || {}).map(([g, s]) => [g, { from: s?.from ?? null }])) }; };
  const semOfWeek = () => S.ttSemester(S.weekMonday(TD.mem.week, st), st);
  const keyNow = () => `${TD.mem.tab}|${isWeek() ? TD.mem.week : ''}`;
  const baseOf = (sid) => (tt.bases[sid] || {})[semOfWeek()] || {};
  function draftOf(sid) {
    if (draftsKey !== keyNow()) { draftsKey = keyNow(); drafts = {}; }
    if (!drafts[sid]) {
      const w = savedWeek(sid);
      drafts[sid] = isWeek() ? { cells: { ...(w.cells || {}) }, closed: [...(w.closed || [])], memo: w.memo || '' } : savedBase(sid);
    }
    return drafts[sid];
  }
  function isDirtySub(sid) {
    if (!drafts[sid] || draftsKey !== keyNow() || !tt.ready) return false;
    const d = drafts[sid];
    if (isWeek()) return JSON.stringify(S.cleanTtWeekEntry(d, baseOf(sid))) !== JSON.stringify(S.cleanTtWeekEntry(savedWeek(sid), baseOf(sid)));
    return JSON.stringify(normBase(d)) !== JSON.stringify(normBase(savedBase(sid)));
  }
  /* 고친 칸 수 (휴업 체크도 한 칸으로 세요. 메모·목표·장소는 세지 않아요) */
  function changedCells() {
    const diff = (a = {}, b = {}) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => String(a[k] ?? '').trim() !== String(b[k] ?? '').trim()).length;
    return dirtySubs().reduce((n, sid) => {
      const d = drafts[sid];
      if (!isWeek()) { const b = savedBase(sid); return n + diff(d.sem1, b.sem1) + diff(d.sem2, b.sem2); }
      const w = savedWeek(sid), c = w.closed || [];
      return n + diff(d.cells, w.cells || {}) + S.range(0, 4).filter(i => d.closed.includes(i) !== c.includes(i)).length;
    }, 0);
  }
  const dirtySubs = () => Object.keys(drafts).filter(isDirtySub);
  const isDirty = () => dirtySubs().length > 0;
  // 기초시간표 비교·저장용: 빈 칸 빼고 키 순서대로
  function normBase(b) {
    const cl = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, String(v ?? '').trim()]).filter(([, v]) => v).sort(([a], [b]) => a.localeCompare(b)));
    const tg = Object.fromEntries(Object.entries(b.targets || {}).map(([k, v]) => [k, v === '' || v == null ? null : Number(v)]).filter(([, v]) => Number.isInteger(v) && v >= 0).sort());
    const last = S.lastWeekNo(st), wk = (v) => { const n = Math.floor(+v); return v !== '' && v != null && n >= 1 && n <= last ? n : null; };
    const spans = {};
    for (const g of Object.keys(b.spans || {}).sort()) {
      const from = wk(b.spans[g]?.from);
      if (from) spans[g] = { from };
    }
    return { sem1: cl(b.sem1), sem2: cl(b.sem2), targets: tg, roomId: b.roomId || '', spans };
  }

  /* ---------- 그리기 ---------- */
  function draw() {
    st = store.settingsOrDefault();
    const list = subs(), chosen = sel();
    const box = $('[data-subjects]', el);
    box.innerHTML = list.map(s => `<button type="button" class="sub-chip ${s.teacherId === me?.id ? 'mine' : chosen.some(c => c.id === s.id) ? '' : 'other'}" data-sub="${esc(s.id)}" aria-pressed="${chosen.some(c => c.id === s.id)}">${esc(s.name)}${s.teacherName ? `<small>${esc(s.teacherName)}${s.teacherId === me?.id ? ' (나)' : ''}</small>` : ''}</button>`).join('')
      + (list.length > 2 ? `<button type="button" class="btn btn-sm sub-all" data-suball>${chosen.length === list.length ? '하나만' : '모두'}</button>` : '')
      + `<button type="button" class="sub-chip phone-only sub-more" data-others aria-expanded="${box.classList.contains('show-others')}" ${list.length < 2 ? 'hidden' : ''}>${box.classList.contains('show-others') ? '접기' : '다른 과목'}</button>`;
    box.hidden = list.length < 2;
    $('[data-h1]', el).textContent = chosen.length === 1 && list.length < 2 ? `내 과목 시간표 · ${chosen[0].name}` : '내 과목 시간표';
    $$('[data-tab]', el).forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === TD.mem.tab)));
    $('[data-weeknav]', el).hidden = !isWeek();
    { const [w0, ...rng] = S.ttWeekLabel(TD.mem.week, st).split(' · '); $('[data-title]', el).innerHTML = `<span>${esc(w0)}</span><span class="dot"> · </span><span class="rng">${esc(rng.join(' · '))}</span>`; }
    $('[data-nav="-1"]', el).disabled = TD.mem.week <= 1;
    $('[data-nav="1"]', el).disabled = TD.mem.week >= S.lastWeekNo(st);
    const ed = editable();
    $('[data-save]', el).hidden = !ed.length;
    $('[data-save]', el).textContent = ed.length > 1 ? `저장 (${ed.length}과목)` : '저장';
    const roSubs = chosen.filter(s => !canEditSub(s));
    const ro = $('[data-ro]', el);
    ro.hidden = !roSubs.length;
    ro.textContent = roSubs.length ? `보기만 할 수 있어요: ${roSubs.map(s => s.name).join(', ')}. 과목 시간표는 ${roSubs.length === 1 && roSubs[0].teacherName ? roSubs[0].teacherName + ' 선생님(담당)과 ' : '담당 선생님과 '}관리자만 고칠 수 있어요.${roSubs.some(s => !s.teacherId) ? ' 담당 선생님은 관리자 › 학년도 설정에서 정해요.' : ''}` : '';
    const panel = $('[data-panel]', el);
    if (!chosen.length) { panel.innerHTML = '<div class="empty">교과 담당 과목이 없어요. 관리자 › 학년도 설정에서 과목과 담당 선생님을 정해 주세요.</div>'; return; }
    if (!tt.ready || (isWeek() && events === null)) { panel.innerHTML = '<p class="muted pad">불러오는 중이에요…</p>'; return; }
    chosen.forEach(s => draftOf(s.id));
    const focus = document.activeElement?.dataset?.k ? `[data-k="${CSS.escape(document.activeElement.dataset.k)}"]` : null;
    panel.innerHTML = `<div class="ms-body"><div class="ms-main" data-main></div>
      <aside class="ms-side card" aria-labelledby="hrT"><div class="ms-side-head"><h2 id="hrT">시수 현황</h2><span class="muted small" data-asof></span></div><div data-hours></div>
      <span class="hint">오늘까지 = 오늘까지 들어간 시간 · 학년말 예상 = 2월까지 전부 · 목표 시수는 기초시간표 탭에서 넣어요</span></aside></div>`;
    if (isWeek()) drawWeek(); else { drawBase(); drawEnds(); }
    drawSide();
    if (focus) $(focus, el)?.focus();
    markDirty();
  }

  const inputGrid = (sub, vals, phs, offs, prefix) => {
    const n = st.periods.length, ro = !canEditSub(sub);
    return `<div class="ig" style="--n:${n}">${st.periods.map(p => `<span class="ig-ph">${p.no}교시</span>${S.range(0, 4).map(d => {
      const k = S.cellKey(d, p.no), v = vals[k] || '';
      return `<input class="ig-in ${v ? 'chg' : ''}" data-k="${esc(sub.id)}|${prefix}${k}" value="${esc(v)}" placeholder="${esc(offs?.[d] ? '' : phs?.[k] || '')}" aria-label="${esc(sub.name)} ${S.DAYS[d]} ${p.no}교시" maxlength="20" autocomplete="off" ${ro || offs?.[d] ? 'disabled' : ''}>`;
    }).join('')}`).join('')}</div>`;
  };

  const preview = () => sel().map(s => ({ subjectId: s.id, entry: S.cleanTtWeekEntry(draftOf(s.id), baseOf(s.id)) || {} }));
  /* 목표 채움 자리: 저장 전 이번 주 입력까지 넣어서 다시 계산해요 (일 년 일정을 읽기 전에는 저장된 것으로) */
  function limitsNow(ov) {
    if (yearEvents === null) return tt.limits || {};
    const weeks = { ...tt.weeks };
    for (const o of ov) weeks[o.subjectId] = { ...(weeks[o.subjectId] || {}), weeks: { ...(weeks[o.subjectId]?.weeks || {}), [String(TD.mem.week)]: o.entry } };
    return S.ttLimits({ settings: st, subjects: subs(), bases: tt.bases, weeks, events: yearEvents });
  }
  const calcWeek = () => { const ov = preview(); return S.ttWeek({ settings: st, subjects: subs(), bases: tt.bases, weeks: tt.weeks, limits: limitsNow(ov), events, bookings, rooms: store.state.rooms, week: TD.mem.week, override: ov }); };
  const ex = () => sel()[0].name;
  const errBox = (sid, errs) => `<div class="msg msg-err" data-cell-err="${esc(sid)}" ${errs.length ? '' : 'hidden'}>${errs.map(esc).join('<br>')}</div>`;

  function drawWeek() {
    const chosen = sel(), sem = semOfWeek(), multi = chosen.length > 1;
    const w = calcWeek();
    $('[data-main]', el).innerHTML = `
      <div class="tt-help"><span><b>비워 두면</b> 기초시간표대로</span><span><b>3${esc(ex())}</b> 그 시간 수업 바꿈</span><span><b>1,2${esc(ex())}</b> 여러 학년 함께</span><span><b>x</b> 이번 주만 그 시간 빼기</span><span><b>3${esc(ex())}@강당</b> 그 시간 장소 (선택)</span><span class="muted">공휴일·재량휴업일·방학은 달력에서 자동으로 빠져요</span></div>
      <div class="ms-grids ${multi ? 'multi' : ''}">
        <div class="ms-ins">${chosen.map(sub => {
          const d = draftOf(sub.id), ro = !canEditSub(sub);
          return `<section class="card ms-card ms-in" aria-label="${esc(sub.name)} 바뀐 것만 입력"><h2>${multi ? `<span class="sub-tag">${esc(sub.name)}</span> ` : ''}바뀐 것만 입력 <small class="muted">${sem === 'sem2' ? '2학기' : '1학기'} 기초 위에${ro ? ' · 보기만' : ''}</small></h2>
          <div class="ig-wrap"><div class="ig-head" style="--n:5"><span></span>${w.dates.map((dt, i) => `<span class="${w.off[i] ? 'off' : ''}">${S.DAYS[i]}${w.off[i] ? `<small>${esc(w.off[i])}</small>` : ''}</span>`).join('')}</div>
          ${inputGrid(sub, d.cells, baseOf(sub.id), w.off, '')}
          <div class="ig ig-closed"><span class="ig-ph">휴업</span>${S.range(0, 4).map(i => `<label class="ig-chk"><input type="checkbox" data-closed="${esc(sub.id)}|${i}" aria-label="${esc(sub.name)} ${S.DAYS[i]} 휴업" ${d.closed.includes(i) ? 'checked' : ''} ${ro || w.off[i] ? 'disabled' : ''}></label>`).join('')}</div></div>
          ${errBox(sub.id, cellErrors(sub, true))}
          <div class="ms-drop" data-drop="${esc(sub.id)}" hidden></div>
          <div class="field"><label for="msMemo-${esc(sub.id)}">${multi ? esc(sub.name) + ' ' : '이번 주 '}메모 <span class="muted">(보강·변경 사유)</span></label>
            <textarea class="input" id="msMemo-${esc(sub.id)}" data-memo="${esc(sub.id)}" rows="2" maxlength="300" ${ro ? 'disabled' : ''}>${esc(d.memo)}</textarea></div>
        </section>`;
        }).join('')}<span class="hint">흐린 글씨는 기초시간표예요. 고친 칸은 주황색이 돼요.</span></div>
        <div class="ms-outs">
          <section class="card ms-card ms-out" aria-labelledby="outT"><h2 id="outT">실제 수업 <span class="badge-green">자동</span>${multi ? ` <small class="muted">${chosen.map(s => esc(s.name)).join(' · ')}</small>` : ''}</h2>
            <div data-out></div>
            <span class="hint">빨간 테두리 = 겹침 · 빨간 줄긋기 = 행사로 빠짐 · 회색 = 휴업</span>
          </section>
          <section class="card ms-card"><div class="ms-partner" data-partner></div></section>
          <section class="card ms-card ms-makeup" aria-labelledby="mkT"><h2 id="mkT">행사로 빠진 수업 <span class="badge-green">보강 도우미</span></h2><div data-makeup></div></section>
        </div>
      </div>`;
    drawOut(w);
  }

  /* 실제 수업(자동)과 겹침 상대: 입력할 때마다 다시 계산해요 (고른 과목 모두) */
  function drawOut(w) {
    const out = $('[data-out]', el);
    if (!out) return;
    const chosen = sel(), ids = chosen.map(s => s.id), multi = chosen.length > 1;
    if (!w) w = calcWeek();
    const mineConf = w.conflicts.filter(c => ids.includes(c.a?.subjectId) || ids.includes(c.b?.subjectId));
    out.innerHTML = `<div class="og" style="--n:5"><span></span>${w.dates.map((d, i) => `<span class="og-h ${w.off[i] ? 'off' : ''}">${md(d)}</span>`).join('')}
      ${st.periods.map(p => `<span class="ig-ph">${p.no}교시</span>${S.range(0, 4).map(d => {
        if (w.off[d]) return '<span class="og-c off"></span>';
        const ls = w.cells[S.cellKey(d, p.no)].lessons.filter(x => ids.includes(x.subjectId));
        const clash = mineConf.some(c => c.d === d && c.p === p.no);
        return `<span class="og-c ${clash ? 'conflict' : ''} ${ls.length > 1 ? 'many' : ''}" data-out-cell="${d}-${p.no}">${ls.map(l => TT.lessonHtml(l, { showTeacher: false })).join('')}</span>`;
      }).join('')}`).join('')}
      <span class="ig-ph">시수</span>${S.range(0, 4).map(d => `<span class="og-sum">${w.lessons.filter(l => ids.includes(l.subjectId) && l.d === d).reduce((n, l) => n + l.liveGrades.length, 0)}</span>`).join('')}
    </div>${multi ? `<span class="hint">시수는 고른 ${chosen.length}과목을 합친 시간이에요.</span>` : ''}`;
    const pt = $('[data-partner]', el);
    pt.innerHTML = `<span class="flabel">겹침 상대</span>${mineConf.length
      ? `<div class="tt-list">${mineConf.map(c => { const t = S.ttConflictText(c); return `<div class="tt-li conf"><b>${esc(S.docDateLabel(c.date))} ${c.p}교시 · ${esc(t.head)}</b><span>${esc(t.body)}</span></div>`; }).join('')}</div>
         <span class="hint">저장 전에 상대 선생님과 시간을 맞춰 주세요. 겹쳐도 저장은 돼요.</span>`
      : '<span class="muted small">겹치는 곳이 없어요</span>'}`;
    drawMakeup(w, chosen);
  }

  /* 보강 도우미: 행사로 빠진 수업마다 이번 주에 넣을 수 있는 빈 교시(그 학년·선생님이 비어 있는 시간)를 보여 주고, 누르면 그 칸에 넣어요 */
  /* 이미 지난 시간은 보강 자리로 권하지 않아요 (오늘이면 시작 전인 교시만) */
  function notPast(x) {
    const today = U.todayYmd();
    if (x.date !== today) return x.date > today;
    const per = (st.periods || []).find(q => +q.no === x.p), now = new Date();
    return !per || S.startMinute({ type: 'clock', start: per.start }, st) > now.getHours() * 60 + now.getMinutes();
  }
  function drawMakeup(w, chosen) {
    const box = $('[data-makeup]', el);
    if (!box) return;
    const ids = chosen.map(s => s.id);
    const drops = w.dropped.filter(l => ids.includes(l.subjectId));
    // 휴대폰: 보강 도우미가 한참 아래라서, 입력 칸 바로 밑에 빠진 수업을 알려 줘요
    $$('[data-drop]', el).forEach(b => {
      const mine = drops.filter(l => l.subjectId === b.dataset.drop);
      b.hidden = !mine.length;
      b.innerHTML = mine.length ? `<span>${mine.map(l => `${S.DAYS[l.d]} ${l.p}교시 ${esc(l.dropGrades.join(','))}${esc(byId(l.subjectId)?.name || '')} · ${esc(l.dropBy.map(e => e.title).join(', '))}(으)로 빠져요`).join('<br>')}</span><button type="button" class="btn btn-sm" data-gomk>보강 자리 보기</button>` : '';
    });
    if (!drops.length) { box.innerHTML = '<span class="muted small">이번 주에 행사로 빠진 수업이 없어요</span>'; return; }
    box.innerHTML = `<div class="tt-list">${drops.map(l => {
      const sub = byId(l.subjectId), slots = S.ttMakeupSlots(w, l, st).filter(notPast), ed = canEditSub(sub);
      const text = `${l.dropGrades.join(',')}${sub?.name || ''}`;
      return `<div class="tt-li mk"><b>${esc(S.docDateLabel(l.date))} ${l.p}교시 · ${esc(text)}</b><span>${esc(l.dropBy.map(e => e.title).join(', '))}(으)로 빠짐</span>
        ${slots.length ? `<div class="mk-slots" role="group" aria-label="${esc(text)} 보강 넣을 시간">${slots.slice(0, 10).map(x => `<button type="button" class="mk-slot" data-mk="${esc(l.subjectId)}|${x.d}-${x.p}|${esc(text)}" ${ed ? '' : 'disabled'}>${S.DAYS[x.d]} ${x.p}교시</button>`).join('')}</div>`
          : '<span class="muted small">이번 주에는 남은 빈 시간이 없어요. 다음 주로 넘겨서 넣어 보세요.</span>'}</div>`;
    }).join('')}</div><span class="hint">빈 시간 = 그 학년 수업·행사가 없고 선생님도 수업이 없는 ${Math.min(st.allDayPeriods || 6, st.periods.length)}교시까지. 누르면 바뀐 것만 입력 칸에 들어가요(저장을 눌러야 들어가요).</span>`;
  }

  const countText = (sub) => { const cnt = S.ttWeeklyCount(draftOf(sub.id)[TD.mem.sem], sub.name); return `주당 ${Object.keys(cnt).length ? Object.entries(cnt).map(([g, n]) => `${g}학년 ${n}시간`).join(' · ') : '없음'}`; };

  function drawBase() {
    const chosen = sel(), sem = TD.mem.sem, multi = chosen.length > 1;
    const anyEdit = editable().length > 0;
    $('[data-main]', el).innerHTML = `
      <div class="tt-help"><span>한 번 넣으면 학기 모든 주에 깔려요</span><span><b>3${esc(ex())}</b> 3학년 ${esc(ex())}</span><span><b>1,2${esc(ex())}</b> 여러 학년 함께 (시수는 학년마다 1시간)</span><span><b>3${esc(ex())}@강당</b> 그 시간만 다른 장소 (선택)</span><span class="muted">바뀐 주는 주별 입력에서 고쳐요</span></div>
      <div class="ms-card-head ms-sembar"><div class="seg-btns" role="group" aria-label="학기">
          <button type="button" data-sem="sem1" aria-pressed="${sem === 'sem1'}">1학기</button><button type="button" data-sem="sem2" aria-pressed="${sem === 'sem2'}">2학기</button></div>
          ${sem === 'sem2' && anyEdit ? `<button type="button" class="btn btn-sm" data-copy>1학기 기초 가져오기${multi ? ' (고른 과목 모두)' : ''}</button>` : ''}
          <span class="muted small">${sem === 'sem1' ? `${md(st.firstMonday)}부터` : `${md(st.sem2Monday)}부터`}</span></div>
      ${chosen.map(sub => {
        const d = draftOf(sub.id), ro = !canEditSub(sub);
        return `<div class="ms-subblock">
        <section class="card ms-card" aria-label="${esc(sub.name)} 기초시간표">
          <h2>${multi ? `<span class="sub-tag">${esc(sub.name)}</span> ` : ''}${sem === 'sem1' ? '1학기' : '2학기'} 기초시간표${ro ? ' <small class="muted">보기만</small>' : ''}</h2>
          <div class="ig-wrap"><div class="ig-head" style="--n:5"><span></span>${S.DAYS.map(x => `<span>${x}</span>`).join('')}</div>
          ${inputGrid(sub, d[sem], {}, null, `${sem}:`)}</div>
          ${errBox(sub.id, cellErrors(sub, false))}
          <span class="hint" data-count="${esc(sub.id)}">${countText(sub)}</span>
        </section>
        <section class="card ms-card">
          <h2>${multi ? esc(sub.name) + ' ' : ''}수업 장소 <small class="muted">(선택)</small></h2>
          <label class="field-inline"><span>이 과목은 보통</span>
            <select class="input" data-room="${esc(sub.id)}" aria-label="${esc(sub.name)} 수업 장소" ${ro ? 'disabled' : ''}>
              <option value="">교실 (정하지 않음)</option>
              ${store.state.rooms.filter(r => r.active || r.id === d.roomId).map(r => `<option value="${esc(r.id)}" ${r.id === d.roomId ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}
            </select><span>에서 해요</span></label>
          <span class="hint">특별실을 고르면 이 과목 수업이 특별실 활용에 들어가요(겹치면 빨간 테두리). 몇 시간만 다르면 칸에 <b>3${esc(sub.name)}@강당</b>처럼 쓰고, <b>@교실</b>은 교실이에요.</span>
          <h2>${multi ? esc(sub.name) + ' ' : ''}학년별 목표 시수·시작 <small class="muted">(1년)</small></h2>
          <div class="gplan">${S.GRADES.map(g => gradeRow(sub, d, g, ro)).join('')}</div>
          <span class="hint">이 과목을 배우지 않는 학년은 목표를 비워 두세요. <b>시작</b> 주부터 기초시간표가 깔리고, <b>목표 시간을 다 채우면 그 뒤 수업은 자동으로 빠져요</b>. 행사로 빠진 시간·휴업은 세지 않아서 끝나는 날이 그만큼 뒤로 밀려요. 목표를 비우면 학년말까지 계속 깔려요.</span>
        </section></div>`;
      }).join('')}`;
  }

  /* 기초시간표 탭 학년 한 줄: 목표 · 시작 주 · 끝나는 때 */
  const weekOpts = (sel, none) => `<option value="">${none}</option>` + S.range(1, S.lastWeekNo(st)).map(n => { const mon = S.weekMonday(n, st); return `<option value="${n}" ${+sel === n ? 'selected' : ''}>${S.monthWeekLabel(mon)} (${md(mon)})</option>`; }).join('');
  function gradeRow(sub, d, g, ro) {
    const id = `${esc(sub.id)}|${g}`, sp = d.spans?.[g] || {}, dis = ro ? 'disabled' : '';
    return `<div class="gp-row"><span class="gp-g">${g}학년</span>
      <label class="gp-f"><span>목표</span><input class="input gp-t" type="number" inputmode="numeric" min="0" max="999" data-target="${id}" value="${esc(d.targets[g] ?? '')}" aria-label="${esc(sub.name)} ${g}학년 목표 시수" ${dis}><span>시간</span></label>
      <span class="gp-f gp-span"><span>시작</span><select class="input" data-span="${id}|from" aria-label="${esc(sub.name)} ${g}학년 시작 주" ${dis}>${weekOpts(sp.from, '처음부터')}</select></span>
      <span class="gp-end muted small" data-end="${id}"></span></div>`;
  }
  /* 끝나는 때: 저장 전 입력으로 계산 ("3/2~5/14 · 10시간") */
  function drawEnds() {
    if (TD.mem.tab !== 'base') return;
    for (const sub of sel()) {
      const d = draftOf(sub.id);
      const h = yearEvents === null ? null : S.ttHours({ settings: st, subject: sub, base: normBase(d), weekDoc: tt.weeks[sub.id], events: yearEvents, today: U.todayYmd() });
      for (const g of S.GRADES) {
        const box = $(`[data-end="${CSS.escape(sub.id)}|${g}"]`, el);
        if (!box) continue;
        const r = h?.[g];
        box.textContent = h === null ? '계산하는 중…'
          : !r || !r.total ? '수업 없음'
          : `${md(r.first)}~${md(r.last)} · ${r.total}시간${r.target == null ? ' (목표 없음 · 학년말까지)' : r.total < r.target ? ` · 학년말까지 ${r.target - r.total}시간 모자라요` : ' · 목표 채우고 멈춤'}`;
      }
    }
  }

  function drawSide() {
    const box = $('[data-hours]', el);
    if (!box) return;
    const chosen = sel();
    const today = U.todayYmd();
    $('[data-asof]', el).textContent = `오늘 ${md(today)} 기준`;
    if (!chosen.length || !tt.ready || yearEvents === null) { box.innerHTML = '<p class="muted small">계산하는 중이에요…</p>'; return; }
    const rows = chosen.flatMap(sub => Object.entries(S.ttHours({ settings: st, subject: sub, base: tt.bases[sub.id], weekDoc: tt.weeks[sub.id], events: yearEvents, today })).map(([g, x]) => [g, x, sub]));
    box.innerHTML = rows.length ? `<table class="hours-tbl"><thead><tr><th scope="col">학년·과목</th><th scope="col">목표</th><th scope="col">오늘까지</th><th scope="col">학년말 예상</th><th scope="col">남은</th><th scope="col">상태</th></tr></thead>
      <tbody>${rows.map(([g, x, sub]) => `<tr><th scope="row">${g}${esc(sub.name)}${x.last && x.target != null ? `<small class="muted">${md(x.first)}~${md(x.last)}</small>` : ''}</th><td>${x.target ?? '-'}</td><td>${x.done}</td><td>${x.total}</td><td>${x.left ?? '-'}</td><td><span class="st st-${x.status}">${S.TT_STATUS_LABEL[x.status]}</span></td></tr>`).join('')}</tbody></table>`
      : '<p class="muted small">기초시간표를 넣으면 계산해요.</p>';
  }

  /* ---------- 입력 ---------- */
  function cellErrors(sub, weekly) {
    const out = [], d = draftOf(sub.id);
    const cells = weekly ? d.cells : d[TD.mem.sem];
    for (const [k, v] of Object.entries(cells || {}).sort()) {
      const e = S.ttCellError(v, sub, st.subjects, weekly, store.state.rooms);
      if (e) { const [dd, p] = k.split('-').map(Number); out.push(`${S.DAYS[dd]} ${p}교시 "${String(v).trim()}": ${e}`); }
    }
    if (!weekly) for (const sem of ['sem1', 'sem2']) if (sem !== TD.mem.sem) {
      const bad = Object.values(d[sem] || {}).some(v => S.ttCellError(v, sub, st.subjects, false, store.state.rooms));
      if (bad) out.push(`${sem === 'sem1' ? '1' : '2'}학기 기초시간표에도 고칠 칸이 있어요.`);
    }
    return out;
  }
  /* 고칠 칸 보이기. 저장할 과목(고칠 수 있는 과목)의 오류를 모아 돌려줘요 */
  function showErrs() {
    const all = [];
    for (const sub of sel()) {
      const errs = cellErrors(sub, isWeek());
      const box = $(`[data-cell-err="${CSS.escape(sub.id)}"]`, el);
      if (box) { box.hidden = !errs.length; box.innerHTML = errs.map(esc).join('<br>'); }
      if (canEditSub(sub)) all.push(...errs.map(e => sel().length > 1 ? `${sub.name} ${e}` : e));
    }
    $$('.ig-in', el).forEach(i => {
      const sub = byId(i.dataset.k.split('|')[0]);
      i.classList.toggle('bad', !!sub && !!S.ttCellError(i.value, sub, st.subjects, isWeek(), store.state.rooms));
    });
    return all;
  }
  function markDirty() {
    const n = dirtySubs().length;
    $('[data-dirty]', el).textContent = n ? (sel().length > 1 ? `저장하지 않은 입력이 있어요 (${dirtySubs().map(id => byId(id)?.name).filter(Boolean).join(', ')})` : '저장하지 않은 입력이 있어요') : '';
    const c = n ? changedCells() : 0;
    $('[data-savebar]', el).hidden = !n || !editable().length;
    $('[data-save-m]', el).textContent = c ? `고친 ${c}칸 저장` : '고친 내용 저장';
    return n > 0;
  }

  el.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.k !== undefined) {
      const [sid, rest] = t.dataset.k.split('|');
      const d = draftOf(sid);
      if (isWeek()) d.cells[rest] = t.value;
      else { const [sem, k] = rest.split(':'); d[sem][k] = t.value; }
      t.classList.toggle('chg', !!t.value.trim());
      showErrs();
      if (isWeek()) drawOut();
      else { const sub = byId(sid), c = $(`[data-count="${CSS.escape(sid)}"]`, el); if (sub && c) c.textContent = countText(sub); drawEnds(); }
    } else if (t.dataset.memo !== undefined) draftOf(t.dataset.memo).memo = t.value;
    else if (t.dataset.target) { const [sid, g] = t.dataset.target.split('|'); draftOf(sid).targets[g] = t.value === '' ? '' : Math.max(0, Math.floor(+t.value)); drawEnds(); }
    markDirty();
  });
  el.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.closed !== undefined) {
      const [sid, ds] = t.dataset.closed.split('|'), d = +ds, dr = draftOf(sid);
      dr.closed = t.checked ? [...new Set([...dr.closed, d])] : dr.closed.filter(x => x !== d);
      drawOut(); markDirty();
    }
    if (t.dataset.room !== undefined) { draftOf(t.dataset.room).roomId = t.value; markDirty(); }
    if (t.dataset.span !== undefined) {
      const [sid, g, end] = t.dataset.span.split('|'), d = draftOf(sid);
      d.spans = d.spans || {}; d.spans[g] = { ...(d.spans[g] || {}), [end]: t.value === '' ? null : +t.value };
      drawEnds(); markDirty();
    }
  });
  /* 저장하지 않은 입력이 있으면 물어보고 넘어가요. only: 그 과목들만 확인 (과목을 빼는 경우) */
  async function leave(go, only = null) {
    const dirty = dirtySubs().filter(id => !only || only.includes(id));
    if (dirty.length) {
      const names = dirty.map(id => byId(id)?.name).filter(Boolean).join(', ');
      const ok = await U.ask('저장하지 않은 입력이 있어요', `${names ? names + ': ' : ''}저장하지 않고 넘어가면 지금 입력한 내용이 사라져요.`, [{ label: '돌아가기', value: false }, { label: '저장하지 않고 넘어가기', value: true, kind: 'danger' }]);
      if (!ok) return;
    }
    if (only) only.forEach(id => { delete drafts[id]; }); else drafts = {};
    go();
  }
  function setSubjects(ids) { TD.mem.subjectIds = ids; TD.mem.subjectId = ids[0] || null; draw(); }

  el.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('[data-help]')) { setHelp(!el.classList.contains('help-open')); return; }
    if (t.closest('[data-others]')) { $('[data-subjects]', el).classList.toggle('show-others'); draw(); return; }
    if (t.closest('[data-gomk]')) { $('.ms-makeup', el)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    const chip = t.closest('[data-sub]');
    if (chip) {
      const id = chip.dataset.sub, cur = sel().map(s => s.id);
      if (!cur.includes(id)) { setSubjects(subs().map(s => s.id).filter(x => x === id || cur.includes(x))); return; }
      if (cur.length === 1) return;          // 하나는 남겨요
      leave(() => setSubjects(cur.filter(x => x !== id)), [id]);
      return;
    }
    if (t.closest('[data-suball]')) {
      const cur = sel().map(s => s.id), all = subs().map(s => s.id);
      if (cur.length === all.length) { const keep = sel().find(s => s.teacherId === me?.id)?.id || cur[0]; leave(() => setSubjects([keep]), cur.filter(x => x !== keep)); }
      else setSubjects(all);
      return;
    }
    const nav = t.closest('[data-nav]');
    if (nav) { leave(() => { TD.mem.week += +nav.dataset.nav; watch(); }); return; }
    if (t.closest('[data-this]')) { leave(() => { TD.mem.week = TT.thisWeek(st); watch(); }); return; }
    const tab = t.closest('[data-tab]');
    if (tab && tab.dataset.tab !== TD.mem.tab) { leave(() => { TD.mem.tab = tab.dataset.tab; watch(); }); return; }
    const sm = t.closest('[data-sem]');
    if (sm) { TD.mem.sem = sm.dataset.sem; drawBase(); drawEnds(); showErrs(); return; }
    if (t.closest('[data-copy]')) { editable().forEach(s => { const d = draftOf(s.id); d.sem2 = { ...d.sem1 }; }); drawBase(); drawEnds(); markDirty(); U.toast('1학기 기초시간표를 가져왔어요. 저장을 눌러야 들어가요.'); return; }
    const mk = t.closest('[data-mk]');
    if (mk) {
      const [sid, k, text] = mk.dataset.mk.split('|');
      const d = draftOf(sid);
      if (String(d.cells[k] || '').trim()) { U.toast('그 칸에는 이미 입력이 있어요.'); return; }
      d.cells[k] = text;
      drawWeek(); showErrs(); markDirty();
      const [dd, p] = k.split('-').map(Number);
      U.toast(`${S.DAYS[dd]} ${p}교시에 ${text}을(를) 넣었어요. 저장을 눌러야 들어가요.`);
      return;
    }
    if (t.closest('[data-save], [data-save-m]')) save();
  });

  async function save() {
    const targets = editable();
    if (!targets.length || !tt.ready) return;
    const errs = showErrs();
    if (errs.length) { U.toast('고칠 칸이 있어요. 빨간 칸을 확인해 주세요.'); return; }
    const btns = $$('[data-save], [data-save-m]', el); btns.forEach(b => { b.disabled = true; });
    const done = [], failed = [];
    for (const sub of targets) {
      if (!isDirtySub(sub.id)) continue;
      try {
        const d = drafts[sub.id];
        const changed = isWeek()
          ? await TD.saveWeek({ subject: sub, week: TD.mem.week, entry: S.cleanTtWeekEntry(d, baseOf(sub.id)), weekDoc: tt.weeks[sub.id] || null, user: me, settings: st })
          : await TD.saveBase({ subject: sub, data: normBase(d), baseDoc: tt.bases[sub.id] || null, user: me, settings: st });
        if (changed) done.push(sub.name);
        delete drafts[sub.id];
      } catch (x) { console.error(x); failed.push([sub.name, x]); }
    }
    if (done.length) window.dispatchEvent(new Event('hours-changed'));
    if (failed.length) U.toast(`${failed.map(f => f[0]).join(', ')}: ${errText(failed[0][1])}`);
    else U.toast(done.length ? (targets.length > 1 ? `저장했어요 (${done.join(', ')}).` : '저장했어요.') : '바뀐 내용이 없어요.');
    btns.forEach(b => { b.disabled = false; });
    draw();
  }

  const off = store.on((w) => { if (w === 'settings') watch(); if (w === 'staff') draw(); });
  watch();
  return () => { unT?.(); unE?.(); unB?.(); off(); };
}
