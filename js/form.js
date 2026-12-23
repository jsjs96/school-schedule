/* 일정 입력·수정 화면 (목업 Form.dc.html)
   PC에서는 가운데 창, 휴대폰에서는 화면 전체로 열려요.
   v19: 꼭 필요한 것(제목·날짜·교시·학년·수업 빠짐·장소)만 먼저 보이고, 나머지는 "자세히"로 접어요(접은 줄에 지금 값을 적어요) */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, U, store, EV, A] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`),
  import(`./events.js?v=${V}`), import(`./auth.js?v=${V}`)
]);
const { $, $$, esc } = U;

let openCount = 0;

/* opts: { date, kind, event: 고칠 일정({id, ...}) } → 저장하면 true, 취소하면 false */
export function openEventForm(opts = {}) {
  return new Promise((resolve) => {
    const user = A.getUser();
    const settings = store.settingsOrDefault();
    const ev = opts.event || opts.draft || null;      // draft: 문서에서 가져온 줄로 미리 채운 새 일정
    const editing = !!opts.event;
    const canHoliday = S.can(user, 'holiday.edit');
    const kind0 = ev?.kind || opts.kind || 'event';
    const periods = settings.periods || [];
    let staff = store.state.staff;
    const t0 = ev?.time || (kind0 === 'duty' ? { type: 'allDay', p1: 1, p2: 1 } : { type: 'period', p1: 1, p2: 1 });
    const p0 = t0.p1 || periods[0]?.no || 1;
    const placeSel0 = !ev ? 'none' : ev.place?.type === 'room' ? `room:${ev.place.roomId}` : (ev.place?.type || 'none');
    // 숨긴 특별실에 있는 일정을 고칠 때도 목록에 보여야 해요
    const roomOptsNow = () => {
      const list = [...store.activeRooms()];
      if (ev?.place?.type === 'room' && !list.some(r => r.id === ev.place.roomId)) {
        const r = store.state.rooms.find(x => x.id === ev.place.roomId);
        list.push(r || { id: ev.place.roomId, name: '(지운 특별실)' });
      }
      return list;
    };
    const placeOptions = (sel) => `<option value="none">없음</option>
      ${roomOptsNow().map(r => `<option value="room:${r.id}" ${sel === `room:${r.id}` ? 'selected' : ''}>${esc(r.name)} (특별실)</option>`).join('')}
      <option value="classroom" ${sel === 'classroom' ? 'selected' : ''}>교실</option>
      <option value="text" ${sel === 'text' ? 'selected' : ''}>직접 입력</option>`;
    const staffOptions = (sel) => staff.map(s => `<option value="${s.id}" ${sel === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
    const opener = document.activeElement;
    const id = `f${++openCount}`;

    const back = document.createElement('div');
    back.className = 'sheet-back';
    back.innerHTML = `
    <form class="sheet" role="dialog" aria-modal="true" aria-labelledby="${id}T" novalidate>
      <header class="sheet-head">
        <button type="button" class="link-btn" data-act="cancel">취소</button>
        <h2 id="${id}T">${editing ? '일정 고치기' : '새 일정'}</h2>
        <button type="submit" class="link-btn strong">저장</button>
      </header>
      <div class="sheet-body">
        ${editing && ev.groupId ? '<p class="msg msg-notice">여러 날 일정이에요. 이 날 하나만 고쳐요.</p>' : ''}
        <div class="seg" role="radiogroup" aria-label="종류">
          ${[['event', '일정'], ['duty', '근무상황 (출장·연가)'], ...(canHoliday ? [['holiday', '휴일']] : [])].map(([v, l]) =>
            `<label><input type="radio" name="kind" value="${v}" ${kind0 === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}
        </div>

        <div class="field" data-show="event holiday">
          <label for="${id}title" data-lbl-title>제목</label>
          <input class="input" id="${id}title" name="title" maxlength="100" value="${esc(kind0 !== 'duty' ? ev?.title || '' : '')}" autocomplete="off">
        </div>

        <div class="grid2" data-show="duty">
          <div class="field">
            <label for="${id}dutyType">근무 종류</label>
            <select class="input" id="${id}dutyType" name="dutyType">
              ${(settings.dutyTypes || ['출장', '연가', '조퇴']).map(t => `<option ${ev?.dutyType === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="${id}dutyStaff">대상자</label>
            <select class="input" id="${id}dutyStaff" name="dutyStaff">${staffOptions(ev?.dutyStaffId || user.id)}</select>
          </div>
        </div>
        <div class="field" data-show="duty">
          <label for="${id}memo">내용 <span class="muted">(선택, 예: 교육청 회의)</span></label>
          <input class="input" id="${id}memo" name="memo" maxlength="60" value="${esc(ev?.kind === 'duty' ? ev.memo || '' : '')}" autocomplete="off">
        </div>

        <div class="field" data-show="holiday">
          <label for="${id}holidayType">휴일 종류</label>
          <select class="input" id="${id}holidayType" name="holidayType">
            ${S.HOLIDAY_TYPES.map(t => `<option ${ev?.holidayType === t ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </div>

        <div class="field">
          <label for="${id}date">날짜</label>
          <div class="date-row">
            ${editing ? '' : `<button type="button" class="chip" data-day="0" aria-pressed="false">오늘</button><button type="button" class="chip" data-day="1" aria-pressed="false">내일</button>`}
            <input class="input" id="${id}date" name="date" type="date" value="${esc(ev?.date || opts.date || U.todayYmd())}" required>
          </div>
        </div>

        <fieldset class="fs" data-show="event duty">
          <legend>시간 (교시) <span class="muted">· 시작과 끝을 차례로 눌러요</span></legend>
          <input type="hidden" name="timeType" value="${t0.type}">
          <input type="hidden" name="p1" value="${p0}">
          <input type="hidden" name="p2" value="${Math.max(p0, t0.type === 'period' ? t0.p2 || p0 : p0)}">
          <div class="pgrid">
            ${periods.map(p => `<button type="button" class="chip" data-p="${p.no}" aria-pressed="false" aria-label="${p.no}교시">${p.no}</button>`).join('')}
            <button type="button" class="chip wide" data-tt="allDay" aria-pressed="false">종일</button>
            <button type="button" class="chip wide" data-tt="clock" aria-pressed="false" aria-label="시각 직접 입력">시각</button>
          </div>
          <div class="row-tilde" data-time="clock">
            <input class="input" type="time" name="start" aria-label="시작 시각" value="${esc(t0.start || '')}">
            <span aria-hidden="true">~</span>
            <input class="input" type="time" name="end2" aria-label="끝 시각" value="${esc(t0.end || '')}">
          </div>
          <p class="hint" data-time-hint aria-live="polite"></p>
        </fieldset>

        <fieldset class="fs" data-show="event">
          <legend>대상 학년 <span class="muted">· 겹침 확인에 쓰여요</span></legend>
          <div class="grades">
            <button type="button" class="chip" data-grade="all" aria-pressed="false">전체</button>
            ${S.GRADES.map(g => `<button type="button" class="chip" data-grade="${g}" aria-pressed="${(ev?.grades || []).includes(g)}" aria-label="${g}학년">${g}</button>`).join('')}
          </div>
          <p class="hint">학부모·교직원 행사는 비워 두세요</p>
        </fieldset>

        <fieldset class="fs" data-show="event" data-impact>
          <legend>그 시간 교과 수업은</legend>
          <div class="cards2" role="radiogroup">
            <label><input type="radio" name="impact" value="drop" ${ev?.classImpact === 'drop' ? 'checked' : ''}><span><b>수업 빠짐</b><small>시수에서 빼고 보강 확인</small></span></label>
            <label><input type="radio" name="impact" value="keep" ${ev?.classImpact !== 'drop' ? 'checked' : ''}><span><b>행사만</b><small>수업 그대로, 겹치면 표시</small></span></label>
          </div>
        </fieldset>

        <div class="field" data-show="event duty">
          <label for="${id}place">장소</label>
          <select class="input" id="${id}place" name="place">${placeOptions(placeSel0)}</select>
          <input class="input" name="placeText" maxlength="40" placeholder="예: 순천 실내수영장" aria-label="장소 직접 입력" value="${esc(ev?.place?.type === 'text' ? ev.place.text : '')}" data-place-text hidden>
          <div class="msg" data-room-msg role="status" hidden></div>
        </div>

        <button type="button" class="more-btn" data-more aria-expanded="${!!opts.draft}" aria-controls="${id}more" ${editing && kind0 === 'holiday' ? 'hidden' : ''}>
          <span class="more-t"><b data-more-t>자세히</b><small data-more-sum></small></span>${U.svg('<path d="M6 9l6 6 6-6"/>', 20)}</button>
        <div class="more-box" id="${id}more" data-more-box ${opts.draft ? '' : 'hidden'}>
        ${editing ? '' : `
        <label class="check"><input type="checkbox" name="multi"> 여러 날 (끝 날짜까지)</label>
        <div class="grid2" data-multi hidden>
          <div class="field">
            <label for="${id}end">끝 날짜</label>
            <input class="input" id="${id}end" name="end" type="date">
          </div>
          <label class="check" style="align-self:end"><input type="checkbox" name="skipWeekend" checked> 토·일 빼기</label>
        </div>`}

        <div class="field" data-show="event">
          <label for="${id}target">대상 <span class="muted">· 주간계획에 쓸 말</span></label>
          <input class="input" id="${id}target" name="target" maxlength="40" placeholder="예: 전 교직원, 신입생, 학교 운영위원" value="${esc(ev?.target || '')}">
          <p class="hint">비워 두면 대상 학년으로 써요 (예: 3~6학년, 전교생)</p>
        </div>

        <div class="grid2" data-show="event">
          <div class="field">
            <label for="${id}scope">공유 범위</label>
            <select class="input" id="${id}scope" name="scope">
              ${S.SCOPES.map(s => `<option value="${s}" ${(ev?.scope || 'school') === s ? 'selected' : ''}>${S.SCOPE_LABEL[s]}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="${id}dept">담당</label>
            <select class="input" id="${id}dept" name="dept">
              <option value="">없음</option>
              ${(settings.depts || []).map(d => `<option ${(ev ? ev.dept : user.dept) === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
            </select>
          </div>
        </div>

        <section class="docbox" data-show="event duty" aria-label="구글 문서 자동 입력">
          <b>구글 문서에 자동 입력</b>
          <label class="check"><input type="checkbox" name="docWeekly" ${ev ? (ev.docSync?.weekly ? 'checked' : '') : 'checked'}> <span data-doc-weekly>주간계획</span></label>
          <label class="check" data-show="event"><input type="checkbox" name="docMonthly" ${ev?.docSync?.monthly ? 'checked' : ''}> <span data-doc-monthly>월간계획</span></label>
          <div class="field" data-owner-field hidden>
            <label for="${id}owner">담당자 <span class="muted">· 월간계획 "담당" 칸</span></label>
            <input class="input" id="${id}owner" name="owner" maxlength="20" autocomplete="off" placeholder="비우면 등록한 사람(${esc(ev?.createdByName || user.name)})" value="${esc(ev?.owner || '')}">
          </div>
          <p class="preview" data-preview></p>
          <p class="hint">저장하면 문서의 그 날짜 칸에 써요. 결과는 일정 카드에서 볼 수 있어요.</p>
        </section>
        </div>

        <div class="msg msg-err" data-err role="alert" hidden></div>
      </div>
      <footer class="sheet-foot">
        <button type="submit" class="btn btn-green btn-block" data-save>${editing ? '고친 내용 저장' : '저장하고 공유하기'}</button>
      </footer>
    </form>`;
    document.body.appendChild(back);
    document.body.classList.add('no-scroll');
    const form = $('form', back);
    const val = (n) => form.elements[n]?.value;
    const checked = (n) => !!form.elements[n]?.checked;

    /* ---------- 지금 입력값 → 일정 입력값 ---------- */
    function read() {
      const kind = form.querySelector('[name=kind]:checked').value;
      const timeType = val('timeType');
      const grades = $$('[data-grade]:not([data-grade=all])', form).filter(b => b.getAttribute('aria-pressed') === 'true').map(b => +b.dataset.grade);
      const ps = val('place');
      const staffSel = staff.find(s => s.id === val('dutyStaff'));
      return {
        kind,
        title: val('title'),
        date: val('date'),
        time: timeType === 'period' ? { type: 'period', p1: +val('p1'), p2: +val('p2') }
          : timeType === 'clock' ? { type: 'clock', start: val('start'), end: val('end2') } : { type: 'allDay' },
        grades,
        target: val('target'),
        owner: val('owner'),
        classImpact: form.querySelector('[name=impact]:checked')?.value || 'keep',
        place: ps.startsWith('room:') ? { type: 'room', roomId: ps.slice(5) } : ps === 'text' ? { type: 'text', text: val('placeText') } : { type: ps },
        scope: val('scope'),
        dept: kind === 'event' ? (val('dept') || null) : (ev?.dept ?? user.dept ?? null),
        dutyType: val('dutyType'), dutyStaffId: staffSel?.id || null, dutyStaffName: staffSel?.name || '',
        holidayType: val('holidayType'),
        memo: kind === 'duty' ? val('memo') : (ev?.kind !== 'duty' ? ev?.memo || '' : ''),
        docSync: { weekly: checked('docWeekly'), monthly: kind === 'event' && checked('docMonthly') }
      };
    }
    let gspan = null;   // 고치는 일정이 여러 날이면 { start, end }
    if (editing && ev.groupId) import(`./docsync.js?v=${V}`).then(DS => DS.groupSpans([ev.groupId])).then(g => { gspan = g[ev.groupId] || null; if (gspan && gspan.dates.length > 1 && form.isConnected) update(); else gspan = null; }).catch(() => {});
    const dates = () => {
      const d = val('date');
      if (checked('multi') && !(S.isValidYmd(val('end')) && val('end') >= d)) return [];      // 끝 날짜가 없으면 하루로 저장하지 않고 물어봐요
      return checked('multi') ? S.dateRange(d, val('end'), checked('skipWeekend')) : [d];
    };

    /* ---------- 화면 맞추기 ---------- */
    let roomTimer, roomSeq = 0;
    let anchor = 0;      // 방금 누른 시작 교시. 이어서 더 뒤 교시를 누르면 그 사이를 묶어요
    function setMore(on) {
      $('[data-more-box]', form).hidden = !on;
      $('[data-more]', form).setAttribute('aria-expanded', String(on));
      $('[data-more-t]', form).textContent = on ? '자세히 접기' : '자세히';
    }
    function update() {
      const inp = read();
      const kind = inp.kind;
      $$('[data-show]', form).forEach(el => { el.hidden = !el.dataset.show.split(' ').includes(kind); });
      $('[data-lbl-title]', form).textContent = kind === 'holiday' ? '휴일 이름 (예: 삼일절)' : '제목';
      // 시간
      const tt = inp.time.type;
      $$('[data-time]', form).forEach(el => { el.hidden = el.dataset.time !== tt; });
      $$('[data-p]', form).forEach(b => b.setAttribute('aria-pressed', String(tt === 'period' && +b.dataset.p >= inp.time.p1 && +b.dataset.p <= inp.time.p2)));
      $$('[data-tt]', form).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tt === tt)));
      $$('[data-day]', form).forEach(b => b.setAttribute('aria-pressed', String(inp.date === S.addDays(U.todayYmd(), +b.dataset.day))));
      const hint = $('[data-time-hint]', form);
      if (tt === 'period') hint.textContent = `${S.timeLabel(inp.time, settings)}${anchor && anchor < periods[periods.length - 1]?.no ? ' · 더 길면 끝 교시를 이어서 눌러요' : ''}`;
      else if (tt === 'allDay') hint.textContent = `종일 · 시간표 대조에서는 1~${settings.allDayPeriods || 6}교시로 봐요`;
      else hint.textContent = inp.time.start && inp.time.end ? `${inp.time.start}~${inp.time.end}` : '시작·끝 시각을 넣어 주세요';
      // 학년
      const all = inp.grades.length === 6;
      $('[data-grade=all]', form).setAttribute('aria-pressed', String(all));
      $('[data-impact]', form).hidden = kind !== 'event' || !inp.grades.length;
      // 장소
      $('[data-place-text]', form).hidden = val('place') !== 'text';
      // 여러 날
      const multiBox = $('[data-multi]', form);
      if (multiBox) multiBox.hidden = !checked('multi');
      // 문서 미리보기
      const ne = { ...S.normalizeEvent({ ...inp, date: inp.date }), createdByName: ev?.createdByName || user.name };
      const dl = S.isValidYmd(inp.date) ? S.docDateLabel(inp.date) : '';
      $('[data-doc-weekly]', form).textContent = `주간계획 · ${dl} 칸 · ${kind === 'duty' ? '근무상황' : '주요 교육 활동'}`;
      $('[data-doc-monthly]', form).textContent = `월간계획 · ${inp.date ? +inp.date.slice(5, 7) + '월' : ''} · 주요 행사`;
      const rooms = store.state.rooms;
      const ds = dates();
      // 접은 줄: 열지 않아도 지금 값을 알 수 있게
      const docs = [inp.docSync.weekly && '주간계획', inp.docSync.monthly && '월간계획'].filter(Boolean);
      const sum = [];
      if (!editing) sum.push(!checked('multi') ? '하루' : ds.length ? `${S.docDateLabel(ds[0])}~${S.docDateLabel(ds[ds.length - 1])} ${ds.length}일` : '끝 날짜를 넣어 주세요');
      if (kind === 'event') sum.push(`${S.SCOPE_LABEL[inp.scope]} 공유`, inp.dept && `담당 ${inp.dept}`, inp.target.trim() && `대상 ${inp.target.trim()}`);
      if (kind !== 'holiday') sum.push(docs.length ? `${docs.join('·')}에 입력` : '문서에는 안 넣음');
      $('[data-more-sum]', form).textContent = sum.filter(Boolean).join(' · ');
      // 여러 날 일정의 하루를 고칠 때: 문서에는 첫날에만 기간과 함께 써요 (docsync와 같은 규칙)
      const later = editing && gspan && inp.date !== gspan.start;
      const span = ds.length > 1 ? { start: ds[0], end: ds[ds.length - 1] } : (editing && gspan && !later ? gspan : null);
      const wLines = kind === 'duty' ? S.docDutyLines([ne], settings, rooms) : S.docActLines(ne, settings, rooms, span);
      const prev = [];
      if (inp.docSync.weekly) prev.push(kind === 'duty' && !wLines.length ? `주간계획에는 ${esc(ne.dutyType || '')}을(를) 쓰지 않아요 (출장만 써요)` : `주간계획 · ${esc(dl)} 칸에<br><b class="pre">${wLines.map(esc).join('<br>')}</b>`);
      if (inp.docSync.monthly && kind === 'event') prev.push(`월간계획 · ${+inp.date.slice(8, 10)}일 칸에<br><b class="pre">${esc(S.docMonthLine(ne, settings, rooms, span))}</b> <span class="muted">· 담당 ${esc(S.docOwner(ne))}</span>`);
      $('[data-owner-field]', form).hidden = !(inp.docSync.monthly && kind === 'event');
      $('[data-preview]', form).innerHTML = dl && ne.title ? (later && kind === 'event' ? `여러 날 일정이라 문서에는 첫날(${esc(S.docDateLabel(gspan.start))}) 칸에만 써요.` : prev.join('<br>')) : '';
      $('[data-preview]', form).hidden = !$('[data-preview]', form).innerHTML;
      // 특별실 확인 (잠깐 기다렸다가)
      clearTimeout(roomTimer);
      roomTimer = setTimeout(() => checkRoom(ne), 250);
    }

    async function checkRoom(ne) {
      const box = $('[data-room-msg]', form);
      if (ne.place.type !== 'room' || !S.isValidYmd(ne.date) || ne.kind === 'holiday') { box.hidden = true; return; }
      const room = store.state.rooms.find(r => r.id === ne.place.roomId);
      const ps = S.eventPeriods(ne.time, settings);
      if (!ps.length) { show(box, 'warn', '특별실은 교시 시간 안에서만 예약돼요. 교시나 종일을 골라 주세요.'); return; }
      const pText = ps.length > 1 ? `${Math.min(...ps)}~${Math.max(...ps)}교시` : `${ps[0]}교시`;
      const md = `${+ne.date.slice(5, 7)}/${+ne.date.slice(8, 10)}`;
      const notAllowed = room?.periods ? ps.filter(p => !room.periods.includes(p)) : [];
      const seq = ++roomSeq;
      let conf = [];
      try { conf = await EV.roomConflicts(ne, { settings, rooms: store.state.rooms }, editing ? ev.id : null); } catch (e) { /* 연결 안 됨: 저장할 때 다시 봐요 */ }
      if (seq !== roomSeq) return;
      if (conf.length) {
        show(box, 'err', `${esc(room?.name || '특별실')} ${md} ${pText}에 이미 예약이 있어요: ${conf.map(c => `<b>${esc(c.title)}</b>(${c.p1 === c.p2 ? c.p1 : c.p1 + '~' + c.p2}교시${c.createdByName ? ', ' + esc(c.createdByName) : ''})`).join(', ')}. 그래도 저장하면 겹침으로 표시돼요.`);
      } else if (notAllowed.length) {
        show(box, 'warn', `${esc(room?.name || '특별실')}은(는) ${notAllowed.join('·')}교시에 예약할 수 없게 되어 있어요.`);
      } else {
        show(box, 'ok', `${esc(room?.name || '특별실')} ${md} ${pText} 비어 있어요. 저장하면 특별실 활용표에 예약돼요.`);
      }
    }
    function show(box, kind, html) { box.className = `msg msg-${kind === 'ok' ? 'ok' : kind === 'warn' ? 'notice' : 'err'}`; box.innerHTML = html; box.hidden = false; }

    /* 특별실·교직원 목록이 늦게 오거나 바뀌면 고른 값은 그대로 두고 목록만 다시 채워요 */
    const offStore = store.on((what) => {
      if (what === 'rooms') { const cur = val('place'); form.elements.place.innerHTML = placeOptions(cur); update(); }
      if (what === 'staff') { const cur = val('dutyStaff') || ev?.dutyStaffId || user.id; staff = store.state.staff; form.elements.dutyStaff.innerHTML = staffOptions(cur); update(); }
    });

    /* ---------- 이벤트 ---------- */
    form.addEventListener('input', update);
    form.addEventListener('change', (e) => {
      // 새 일정에서 근무상황으로 바꾸면 처음 시간은 "종일"이 자연스러워요 (출장·연가)
      if (!editing && e.target.name === 'kind') {
        const tt = e.target.value === 'duty' ? 'allDay' : 'period';
        form.elements.timeType.value = tt; anchor = 0;
      }
      update();
    });
    form.addEventListener('click', (e) => {
      const g = e.target.closest('[data-grade]');
      if (g) {
        if (g.dataset.grade === 'all') {
          const on = g.getAttribute('aria-pressed') !== 'true';
          $$('[data-grade]', form).forEach(b => b.setAttribute('aria-pressed', String(on)));
        } else {
          g.setAttribute('aria-pressed', String(g.getAttribute('aria-pressed') !== 'true'));
        }
        update();
      }
      const pb = e.target.closest('[data-p]');
      if (pb) {
        const n = +pb.dataset.p;
        form.elements.timeType.value = 'period';
        if (anchor && n > anchor) { form.elements.p1.value = anchor; form.elements.p2.value = n; anchor = 0; }
        else { form.elements.p1.value = form.elements.p2.value = n; anchor = n; }
        update();
      }
      const tb = e.target.closest('[data-tt]');
      if (tb) { form.elements.timeType.value = tb.dataset.tt; anchor = 0; update(); if (tb.dataset.tt === 'clock') form.elements.start.focus(); }
      const db = e.target.closest('[data-day]');
      if (db) { form.elements.date.value = S.addDays(U.todayYmd(), +db.dataset.day); update(); }
      if (e.target.closest('[data-more]')) setMore($('[data-more-box]', form).hidden);
      if (e.target.closest('[data-act=cancel]')) close(false);
    });
    back.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.querySelector('[data-ask]')) close(false); });

    let saving = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (saving) return;
      const err = $('[data-err]', form);
      err.hidden = true;
      const inp = read();
      const ds = editing ? [inp.date] : dates();
      const ne = S.normalizeEvent({ ...inp, date: ds[0] || inp.date });
      const errs = S.validateEvent(ne, settings);
      if (!ds.length) errs.push(checked('multi') ? '여러 날 일정의 끝 날짜를 확인해 주세요.' : '날짜를 확인해 주세요.');
      if (!ds.length && checked('multi')) setMore(true);      // 끝 날짜 칸이 접혀 있으면 펴서 보여 줘요
      if (errs.length) { err.textContent = errs.join(' '); err.hidden = false; err.scrollIntoView({ block: 'nearest' }); return; }
      const ctx = { settings, rooms: store.state.rooms };
      saving = true;
      const btn = $('[data-save]', form); btn.disabled = true; btn.textContent = '저장하는 중…';
      try {
        // 특별실 겹침: 날짜마다 확인하고, 있으면 물어봐요 (막지는 않아요)
        if (ne.place.type === 'room') {
          const clashes = [];
          for (const d of ds) {
            const c = await EV.roomConflicts({ ...ne, date: d }, ctx, editing ? ev.id : null);
            if (c.length) clashes.push(`${+d.slice(5, 7)}/${+d.slice(8, 10)} ${c.map(x => x.title).join(', ')}`);
          }
          if (clashes.length) {
            const go = await U.ask('특별실 예약이 겹쳐요', `${esc(clashes.join(' / '))}<br>그래도 저장할까요? 특별실 활용표에 겹침으로 표시돼요.`,
              [{ label: '돌아가기', value: false }, { label: '그래도 저장', value: true, kind: 'primary' }]);
            if (!go) throw Object.assign(new Error(''), { quiet: true });
          }
        }
        if (editing) {
          const changed = await EV.updateEvent(ev.id, inp, ctx, A.getUser());
          U.toast(changed ? '고친 내용을 저장했어요.' : '바뀐 내용이 없어요.');
        } else {
          const ids = await EV.createEvents(inp, ds, ctx, A.getUser());
          U.toast(ids.length > 1 ? `${ids.length}일 일정을 저장했어요.` : '일정을 저장했어요.');
        }
        close(true);
      } catch (x) {
        saving = false; btn.disabled = false; btn.textContent = editing ? '고친 내용 저장' : '저장하고 공유하기';
        if (!x.quiet) { err.textContent = x.message?.match(/[가-힣]/) ? x.message : '저장하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.'; err.hidden = false; }
      }
    });

    function close(saved) {
      clearTimeout(roomTimer);
      offStore();
      back.remove();
      document.body.classList.remove('no-scroll');
      opener?.focus?.();
      resolve(saved);
    }

    setMore(!!opts.draft);
    update();
    (kind0 === 'duty' ? form.elements.dutyType : form.elements.title).focus();
  });
}
