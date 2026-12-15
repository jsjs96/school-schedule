/* 시간표 대조 › 내 과목 시간표 (목업 MySubject.dc.html, 교과 선생님용)
   - 주별 입력: 바뀐 것만 입력(흐린 글씨 = 기초시간표), 휴업 체크, 메모 → 오른쪽 "실제 수업(자동)"이 바로 바뀌어요
   - 기초시간표: 1·2학기 기초시간표와 학년별 목표 시수
   - 고치기는 그 과목 담당 선생님과 관리자만 (can 'timetable.edit'). 다른 사람은 보기만 해요.
   - 오른쪽: 시수 현황 (목표, 오늘까지, 학년말 예상, 남은, 상태) */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, U, store, A, TD, BK, TT] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`),
  import(`./auth.js?v=${V}`), import(`./timetable-data.js?v=${V}`), import(`./bookings.js?v=${V}`), import(`./timetable.js?v=${V}`)
]);
const { $, $$, esc } = U;
const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const errText = (x) => x?.message?.match(/[가-힣]/) ? x.message : '저장하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.';

export function mount(el) {
  const me = A.getUser();
  let st = store.settingsOrDefault();
  let tt = { bases: {}, weeks: {}, ready: false }, events = null, bookings = [], yearEvents = null;
  let unT = null, unE = null, unB = null, yearKey = null, weekKey = null;
  let draft = null;         // 고치는 중인 내용: 주별 { cells, closed, memo } / 기초 { sem1, sem2, targets }
  let draftKey = '';        // 무엇을 고치는 중인지 (과목·탭·주)
  if (!TD.mem.week) TD.mem.week = TT.thisWeek(st);

  const subs = () => TT.subjectsWithNames(st);
  const subject = () => {
    const list = subs();
    if (!list.some(s => s.id === TD.mem.subjectId)) TD.mem.subjectId = (list.find(s => s.teacherId === me?.id) || list[0])?.id || null;
    return list.find(s => s.id === TD.mem.subjectId) || null;
  };
  const canEdit = () => !!subject() && S.can(me, 'timetable.edit', subject());

  el.innerHTML = `
  <header class="cal-head tt-head">
    <h1 class="page-title" data-h1>내 과목 시간표</h1>
    <select class="input sel-sub" data-subject aria-label="과목 고르기"></select>
    <div class="seg-btns" role="tablist" aria-label="입력 종류">
      <button type="button" role="tab" data-tab="base">기초시간표</button>
      <button type="button" role="tab" data-tab="week">주별 입력</button>
    </div>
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
  <div data-panel></div>`;

  /* ---------- 데이터 ---------- */
  function watch() {
    st = store.settingsOrDefault();
    TD.mem.week = Math.min(Math.max(TD.mem.week, 1), S.lastWeekNo(st));
    if (yearKey !== st.year) {
      yearKey = st.year; unT?.(); tt = { bases: {}, weeks: {}, ready: false }; yearEvents = null;
      unT = TD.watchYear(st.year, (x) => { tt = x; draw(); });
      TD.loadYearEvents(st).then(l => { yearEvents = l; drawSide(); }).catch(() => { yearEvents = []; drawSide(); });
    }
    const mon = S.weekMonday(TD.mem.week, st), fri = S.addDays(mon, 4);
    if (weekKey !== mon) {
      weekKey = mon; unE?.(); unB?.(); events = null; bookings = [];
      unE = store.watchEvents(mon, fri, (l) => { events = l || []; draw(); });
      unB = BK.watchBookings(mon, fri, (l) => { bookings = l || []; draw(); });
    }
    draw();
  }

  const savedWeek = () => tt.weeks[TD.mem.subjectId]?.weeks?.[String(TD.mem.week)] || { cells: {}, closed: [], memo: '' };
  const savedBase = () => { const b = tt.bases[TD.mem.subjectId]; return { sem1: { ...(b?.sem1 || {}) }, sem2: { ...(b?.sem2 || {}) }, targets: { ...(b?.targets || {}) }, roomId: b?.roomId || '' }; };
  const semOfWeek = () => S.ttSemester(S.weekMonday(TD.mem.week, st), st);
  const keyNow = () => `${TD.mem.subjectId}|${TD.mem.tab}|${TD.mem.tab === 'week' ? TD.mem.week : ''}`;
  function ensureDraft() {
    if (draftKey === keyNow() && draft) return;
    draftKey = keyNow();
    const w = savedWeek();
    draft = TD.mem.tab === 'week' ? { cells: { ...(w.cells || {}) }, closed: [...(w.closed || [])], memo: w.memo || '' } : savedBase();
  }
  function isDirty() {
    if (!draft || draftKey !== keyNow() || !tt.ready) return false;
    if (TD.mem.tab === 'week') {
      const base = (tt.bases[TD.mem.subjectId] || {})[semOfWeek()] || {};
      return JSON.stringify(S.cleanTtWeekEntry(draft, base)) !== JSON.stringify(S.cleanTtWeekEntry(savedWeek(), base));
    }
    return JSON.stringify(normBase(draft)) !== JSON.stringify(normBase(savedBase()));
  }
  // 기초시간표 비교·저장용: 빈 칸 빼고 키 순서대로
  function normBase(b) {
    const cl = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, String(v ?? '').trim()]).filter(([, v]) => v).sort(([a], [b]) => a.localeCompare(b)));
    const tg = Object.fromEntries(Object.entries(b.targets || {}).map(([k, v]) => [k, v === '' || v == null ? null : Number(v)]).filter(([, v]) => Number.isInteger(v) && v >= 0).sort());
    return { sem1: cl(b.sem1), sem2: cl(b.sem2), targets: tg, roomId: b.roomId || '' };
  }

  /* ---------- 그리기 ---------- */
  function draw() {
    st = store.settingsOrDefault();
    const list = subs(), sub = subject();
    $('[data-subject]', el).innerHTML = list.map(s => `<option value="${esc(s.id)}" ${s.id === sub?.id ? 'selected' : ''}>${esc(s.name)}${s.teacherName ? ' · ' + esc(s.teacherName) : ''}${s.teacherId === me?.id ? ' (나)' : ''}</option>`).join('');
    $('[data-subject]', el).hidden = list.length < 2;
    $('[data-h1]', el).textContent = sub && list.length < 2 ? `내 과목 시간표 · ${sub.name}` : '내 과목 시간표';
    $$('[data-tab]', el).forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === TD.mem.tab)));
    $('[data-weeknav]', el).hidden = TD.mem.tab !== 'week';
    $('[data-title]', el).textContent = S.ttWeekLabel(TD.mem.week, st);
    $('[data-nav="-1"]', el).disabled = TD.mem.week <= 1;
    $('[data-nav="1"]', el).disabled = TD.mem.week >= S.lastWeekNo(st);
    $('[data-save]', el).hidden = !canEdit();
    const ro = $('[data-ro]', el);
    ro.hidden = !sub || canEdit();
    ro.textContent = sub ? `보기만 할 수 있어요. ${sub.name} 시간표는 ${sub.teacherName ? sub.teacherName + ' 선생님(담당)과 ' : '담당 선생님과 '}관리자만 고칠 수 있어요.${sub.teacherId ? '' : ' 담당 선생님은 관리자 › 학년도 설정에서 정해요.'}` : '';
    const panel = $('[data-panel]', el);
    if (!sub) { panel.innerHTML = '<div class="empty">교과 담당 과목이 없어요. 관리자 › 학년도 설정에서 과목과 담당 선생님을 정해 주세요.</div>'; return; }
    if (!tt.ready || (TD.mem.tab === 'week' && events === null)) { panel.innerHTML = '<p class="muted pad">불러오는 중이에요…</p>'; return; }
    ensureDraft();
    const focus = document.activeElement?.dataset?.k ? `[data-k="${document.activeElement.dataset.k}"]` : null;
    panel.innerHTML = `<div class="ms-body"><div class="ms-main" data-main></div>
      <aside class="ms-side card" aria-labelledby="hrT"><div class="ms-side-head"><h2 id="hrT">시수 현황</h2><span class="muted small" data-asof></span></div><div data-hours></div>
      <span class="hint">오늘까지 = 오늘까지 들어간 시간 · 학년말 예상 = 2월까지 전부 · 목표 시수는 기초시간표 탭에서 넣어요</span></aside></div>`;
    if (TD.mem.tab === 'week') drawWeek(); else drawBase();
    drawSide();
    if (focus) $(focus, el)?.focus();
    markDirty();
  }

  const ro = () => !canEdit();
  const inputGrid = (vals, phs, offs, prefix) => {
    const n = st.periods.length;
    return `<div class="ig" style="--n:${n}">${st.periods.map(p => `<span class="ig-ph">${p.no}교시</span>${S.range(0, 4).map(d => {
      const k = S.cellKey(d, p.no), v = vals[k] || '';
      return `<input class="ig-in ${v ? 'chg' : ''}" data-k="${prefix}${k}" value="${esc(v)}" placeholder="${esc(offs?.[d] ? '' : phs?.[k] || '')}" aria-label="${S.DAYS[d]} ${p.no}교시" maxlength="20" autocomplete="off" ${ro() || offs?.[d] ? 'disabled' : ''}>`;
    }).join('')}`).join('')}</div>`;
  };

  const preview = () => ({ subjectId: TD.mem.subjectId, entry: S.cleanTtWeekEntry(draft, (tt.bases[TD.mem.subjectId] || {})[semOfWeek()] || {}) || {} });

  function drawWeek() {
    const sub = subject();
    const sem = semOfWeek();
    const base = (tt.bases[sub.id] || {})[sem] || {};
    const w = S.ttWeek({ settings: st, subjects: subs(), bases: tt.bases, weeks: tt.weeks, events, bookings, rooms: store.state.rooms, week: TD.mem.week, override: preview() });
    const errs = cellErrors(true);
    $('[data-main]', el).innerHTML = `
      <div class="tt-help"><span><b>비워 두면</b> 기초시간표대로</span><span><b>3${esc(sub.name)}</b> 그 시간 수업 바꿈</span><span><b>1,2${esc(sub.name)}</b> 여러 학년 함께</span><span><b>x</b> 이번 주만 그 시간 빼기</span><span><b>3${esc(sub.name)}@강당</b> 그 시간 장소 (선택)</span><span class="muted">공휴일·재량휴업일·방학은 달력에서 자동으로 빠져요</span></div>
      <div class="ms-grids">
        <section class="card ms-card" aria-labelledby="inT"><h2 id="inT">바뀐 것만 입력 <small class="muted">${sem === 'sem2' ? '2학기' : '1학기'} 기초 위에</small></h2>
          <div class="ig-wrap"><div class="ig-head" style="--n:5"><span></span>${w.dates.map((d, i) => `<span class="${w.off[i] ? 'off' : ''}">${S.DAYS[i]}${w.off[i] ? `<small>${esc(w.off[i])}</small>` : ''}</span>`).join('')}</div>
          ${inputGrid(draft.cells, base, w.off, '')}
          <div class="ig ig-closed"><span class="ig-ph">휴업</span>${S.range(0, 4).map(d => `<label class="ig-chk"><input type="checkbox" data-closed="${d}" aria-label="${S.DAYS[d]} 휴업" ${draft.closed.includes(d) ? 'checked' : ''} ${ro() || w.off[d] ? 'disabled' : ''}></label>`).join('')}</div></div>
          <div class="msg msg-err" data-cell-err ${errs.length ? '' : 'hidden'}>${errs.map(esc).join('<br>')}</div>
          <span class="hint">흐린 글씨는 기초시간표예요. 고친 칸은 주황색이 돼요.</span>
        </section>
        <section class="card ms-card" aria-labelledby="outT"><h2 id="outT">실제 수업 <span class="badge-green">자동</span></h2>
          <div data-out></div>
          <span class="hint">빨간 테두리 = 겹침 · 빨간 줄긋기 = 행사로 빠짐 · 회색 = 휴업</span>
        </section>
      </div>
      <section class="card ms-card ms-memo">
        <div class="field"><label for="msMemo">이번 주 메모 <span class="muted">(보강·변경 사유)</span></label>
          <textarea class="input" id="msMemo" data-memo rows="3" maxlength="300" ${ro() ? 'disabled' : ''}>${esc(draft.memo)}</textarea></div>
        <div class="ms-partner" data-partner></div>
      </section>`;
    drawOut(w);
  }

  /* 실제 수업(자동)과 겹침 상대: 입력할 때마다 다시 계산해요 */
  function drawOut(w) {
    const sub = subject();
    if (!w) w = S.ttWeek({ settings: st, subjects: subs(), bases: tt.bases, weeks: tt.weeks, events, bookings, rooms: store.state.rooms, week: TD.mem.week, override: preview() });
    const mineConf = w.conflicts.filter(c => c.a?.subjectId === sub.id || c.b?.subjectId === sub.id);
    const out = $('[data-out]', el);
    if (!out) return;
    out.innerHTML = `<div class="og" style="--n:5"><span></span>${w.dates.map((d, i) => `<span class="og-h ${w.off[i] ? 'off' : ''}">${md(d)}</span>`).join('')}
      ${st.periods.map(p => `<span class="ig-ph">${p.no}교시</span>${S.range(0, 4).map(d => {
        if (w.off[d]) return '<span class="og-c off"></span>';
        const l = w.cells[S.cellKey(d, p.no)].lessons.find(x => x.subjectId === sub.id);
        const clash = mineConf.some(c => c.d === d && c.p === p.no);
        return `<span class="og-c ${clash ? 'conflict' : ''}" data-out-cell="${d}-${p.no}">${l ? TT.lessonHtml(l, { showTeacher: false }) : ''}</span>`;
      }).join('')}`).join('')}
      <span class="ig-ph">시수</span>${S.range(0, 4).map(d => `<span class="og-sum">${w.lessons.filter(l => l.subjectId === sub.id && l.d === d).reduce((n, l) => n + l.liveGrades.length, 0)}</span>`).join('')}
    </div>`;
    const pt = $('[data-partner]', el);
    pt.innerHTML = `<span class="flabel">겹침 상대</span>${mineConf.length
      ? `<div class="tt-list">${mineConf.map(c => { const t = S.ttConflictText(c); return `<div class="tt-li conf"><b>${esc(S.docDateLabel(c.date))} ${c.p}교시 · ${esc(t.head)}</b><span>${esc(t.body)}</span></div>`; }).join('')}</div>
         <span class="hint">저장 전에 상대 선생님과 시간을 맞춰 주세요. 겹쳐도 저장은 돼요.</span>`
      : '<span class="muted small">겹치는 곳이 없어요</span>'}`;
  }

  function drawBase() {
    const sub = subject();
    const sem = TD.mem.sem;
    const cnt = S.ttWeeklyCount(draft[sem], sub.name);
    const errs = cellErrors(false);
    $('[data-main]', el).innerHTML = `
      <div class="tt-help"><span>한 번 넣으면 학기 모든 주에 깔려요</span><span><b>3${esc(sub.name)}</b> 3학년 ${esc(sub.name)}</span><span><b>1,2${esc(sub.name)}</b> 여러 학년 함께 (시수는 학년마다 1시간)</span><span><b>3${esc(sub.name)}@강당</b> 그 시간만 다른 장소 (선택)</span><span class="muted">바뀐 주는 주별 입력에서 고쳐요</span></div>
      <section class="card ms-card">
        <div class="ms-card-head"><div class="seg-btns" role="group" aria-label="학기">
          <button type="button" data-sem="sem1" aria-pressed="${sem === 'sem1'}">1학기</button><button type="button" data-sem="sem2" aria-pressed="${sem === 'sem2'}">2학기</button></div>
          ${sem === 'sem2' && !ro() ? '<button type="button" class="btn btn-sm" data-copy>1학기 기초 가져오기</button>' : ''}
          <span class="muted small">${sem === 'sem1' ? `${md(st.firstMonday)}부터` : `${md(st.sem2Monday)}부터`}</span></div>
        <div class="ig-wrap"><div class="ig-head" style="--n:5"><span></span>${S.DAYS.map(d => `<span>${d}</span>`).join('')}</div>
        ${inputGrid(draft[sem], {}, null, `${sem}:`)}</div>
        <div class="msg msg-err" data-cell-err ${errs.length ? '' : 'hidden'}>${errs.map(esc).join('<br>')}</div>
        <span class="hint" data-count>주당 ${Object.keys(cnt).length ? Object.entries(cnt).map(([g, n]) => `${g}학년 ${n}시간`).join(' · ') : '없음'}</span>
      </section>
      <section class="card ms-card">
        <h2>수업 장소 <small class="muted">(선택)</small></h2>
        <label class="field-inline"><span>이 과목은 보통</span>
          <select class="input" data-room aria-label="수업 장소" ${ro() ? 'disabled' : ''}>
            <option value="">교실 (정하지 않음)</option>
            ${store.state.rooms.filter(r => r.active || r.id === draft.roomId).map(r => `<option value="${esc(r.id)}" ${r.id === draft.roomId ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}
          </select><span>에서 해요</span></label>
        <span class="hint">특별실을 고르면 이 과목 수업이 특별실 활용에 들어가요(겹치면 빨간 테두리). 몇 시간만 다르면 칸에 <b>3${esc(sub.name)}@강당</b>처럼 쓰고, <b>@교실</b>은 교실이에요.</span>
      </section>
      <section class="card ms-card">
        <h2>학년별 목표 시수 <small class="muted">(1년)</small></h2>
        <div class="targets">${S.GRADES.map(g => `<label class="tg"><span>${g}학년</span><input class="input" type="number" inputmode="numeric" min="0" max="999" data-target="${g}" value="${esc(draft.targets[g] ?? '')}" ${ro() ? 'disabled' : ''}></label>`).join('')}</div>
        <span class="hint">이 과목을 배우지 않는 학년은 비워 두세요.</span>
      </section>`;
  }

  function drawSide() {
    const box = $('[data-hours]', el);
    if (!box) return;
    const sub = subject();
    const today = U.todayYmd();
    $('[data-asof]', el).textContent = `오늘 ${md(today)} 기준`;
    if (!sub || !tt.ready || yearEvents === null) { box.innerHTML = '<p class="muted small">계산하는 중이에요…</p>'; return; }
    const r = S.ttHours({ settings: st, subject: sub, base: tt.bases[sub.id], weekDoc: tt.weeks[sub.id], events: yearEvents, today });
    const rows = Object.entries(r);
    box.innerHTML = rows.length ? `<table class="hours-tbl"><thead><tr><th scope="col">학년·과목</th><th scope="col">목표</th><th scope="col">오늘까지</th><th scope="col">학년말 예상</th><th scope="col">남은</th><th scope="col">상태</th></tr></thead>
      <tbody>${rows.map(([g, x]) => `<tr><th scope="row">${g}${esc(sub.name)}</th><td>${x.target ?? '-'}</td><td>${x.done}</td><td>${x.total}</td><td>${x.left ?? '-'}</td><td><span class="st st-${x.status}">${S.TT_STATUS_LABEL[x.status]}</span></td></tr>`).join('')}</tbody></table>`
      : '<p class="muted small">기초시간표를 넣으면 계산해요.</p>';
  }

  /* ---------- 입력 ---------- */
  function cellErrors(weekly) {
    const sub = subject(), out = [];
    const cells = weekly ? draft.cells : draft[TD.mem.sem];
    for (const [k, v] of Object.entries(cells || {}).sort()) {
      const e = S.ttCellError(v, sub, st.subjects, weekly, store.state.rooms);
      if (e) { const [d, p] = k.split('-').map(Number); out.push(`${S.DAYS[d]} ${p}교시 "${String(v).trim()}": ${e}`); }
    }
    if (!weekly) for (const sem of ['sem1', 'sem2']) if (sem !== TD.mem.sem) {
      const bad = Object.values(draft[sem] || {}).some(v => S.ttCellError(v, sub, st.subjects, false, store.state.rooms));
      if (bad) out.push(`${sem === 'sem1' ? '1' : '2'}학기 기초시간표에도 고칠 칸이 있어요.`);
    }
    return out;
  }
  function showErrs() {
    const errs = cellErrors(TD.mem.tab === 'week');
    const box = $('[data-cell-err]', el);
    if (box) { box.hidden = !errs.length; box.innerHTML = errs.map(esc).join('<br>'); }
    $$('.ig-in', el).forEach(i => {
      const weekly = TD.mem.tab === 'week';
      i.classList.toggle('bad', !!S.ttCellError(i.value, subject(), st.subjects, weekly, store.state.rooms));
    });
    return errs;
  }
  function markDirty() { const d = isDirty(); $('[data-dirty]', el).textContent = d ? '저장하지 않은 입력이 있어요' : ''; return d; }

  el.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.k !== undefined) {
      if (TD.mem.tab === 'week') draft.cells[t.dataset.k] = t.value;
      else { const [sem, k] = t.dataset.k.split(':'); draft[sem][k] = t.value; }
      t.classList.toggle('chg', !!t.value.trim());
      showErrs();
      if (TD.mem.tab === 'week') drawOut();
      else $('[data-count]', el).textContent = `주당 ${Object.entries(S.ttWeeklyCount(draft[TD.mem.sem], subject().name)).map(([g, n]) => `${g}학년 ${n}시간`).join(' · ') || '없음'}`;
    } else if (t.dataset.memo !== undefined) draft.memo = t.value;
    else if (t.dataset.target) draft.targets[t.dataset.target] = t.value === '' ? '' : Math.max(0, Math.floor(+t.value));
    markDirty();
  });
  el.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.closed !== undefined) {
      const d = +t.dataset.closed;
      draft.closed = t.checked ? [...new Set([...draft.closed, d])] : draft.closed.filter(x => x !== d);
      drawOut(); markDirty();
    }
    if (t.matches('[data-room]')) { draft.roomId = t.value; markDirty(); return; }
    if (t.matches('[data-subject]')) leave(() => { TD.mem.subjectId = t.value; draft = null; draw(); }, () => { t.value = TD.mem.subjectId; });
  });
  /* 저장하지 않은 입력이 있으면 물어보고 넘어가요 */
  async function leave(go, back) {
    if (isDirty()) {
      const ok = await U.ask('저장하지 않은 입력이 있어요', '저장하지 않고 넘어가면 지금 입력한 내용이 사라져요.', [{ label: '돌아가기', value: false }, { label: '저장하지 않고 넘어가기', value: true, kind: 'danger' }]);
      if (!ok) { back?.(); return; }
    }
    draft = null; go();
  }

  el.addEventListener('click', (e) => {
    const t = e.target;
    const nav = t.closest('[data-nav]');
    if (nav) { leave(() => { TD.mem.week += +nav.dataset.nav; watch(); }); return; }
    if (t.closest('[data-this]')) { leave(() => { TD.mem.week = TT.thisWeek(st); watch(); }); return; }
    const tab = t.closest('[data-tab]');
    if (tab && tab.dataset.tab !== TD.mem.tab) { leave(() => { TD.mem.tab = tab.dataset.tab; watch(); }); return; }
    const sm = t.closest('[data-sem]');
    if (sm) { TD.mem.sem = sm.dataset.sem; drawBase(); showErrs(); return; }
    if (t.closest('[data-copy]')) { draft.sem2 = { ...draft.sem1 }; drawBase(); markDirty(); U.toast('1학기 기초시간표를 가져왔어요. 저장을 눌러야 들어가요.'); return; }
    if (t.closest('[data-save]')) save();
  });

  async function save() {
    const sub = subject();
    if (!canEdit() || !tt.ready) return;
    const errs = showErrs();
    if (errs.length) { U.toast('고칠 칸이 있어요. 빨간 칸을 확인해 주세요.'); return; }
    const btn = $('[data-save]', el); btn.disabled = true;
    try {
      let changed;
      if (TD.mem.tab === 'week') {
        const base = (tt.bases[sub.id] || {})[semOfWeek()] || {};
        const entry = S.cleanTtWeekEntry(draft, base);
        changed = await TD.saveWeek({ subject: sub, week: TD.mem.week, entry, weekDoc: tt.weeks[sub.id] || null, user: me, settings: st });
      } else {
        changed = await TD.saveBase({ subject: sub, data: normBase(draft), baseDoc: tt.bases[sub.id] || null, user: me, settings: st });
      }
      U.toast(changed ? '저장했어요.' : '바뀐 내용이 없어요.');
      draft = null; draftKey = '';
      draw();
    } catch (x) { console.error(x); U.toast(errText(x)); }
    btn.disabled = false;
  }

  const off = store.on((w) => { if (w === 'settings') watch(); if (w === 'staff') draw(); });
  watch();
  return () => { unT?.(); unE?.(); unB?.(); off(); };
}
