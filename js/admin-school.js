/* 관리자 › 특별실·교시 (목업 AdminRooms.dc.html), 관리자 › 학년도 설정(첫 주, 2학기, 방학, 부서, 근무 종류, 교과 담당) */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, U, store, A, AD] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`),
  import(`./auth.js?v=${V}`), import(`./admin-data.js?v=${V}`)
]);
const { $, $$, esc } = U;
const errText = (x) => x?.message?.match(/[가-힣]/) ? x.message : '저장하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.';
const MAX_PERIODS = 10;

/* ======================= 특별실·교시 ======================= */
export function mountRooms(el) {
  el.innerHTML = `
  <div class="admin-body">
    <section class="admin-main" aria-labelledby="roomsT">
      <div class="sec-head"><h2 id="roomsT" data-count>특별실</h2></div>
      <p class="hint">여기 순서대로 특별실 활용표와 일정 입력의 장소 목록에 나와요. 숨긴 특별실은 예약 목록에서 빠지고, 지난 예약 기록은 그대로 남아요.</p>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th scope="col">순서</th><th scope="col">특별실</th><th scope="col">위치</th><th scope="col">예약 가능 교시</th><th scope="col">사용</th><th scope="col"><span class="sr">관리</span></th></tr></thead>
        <tbody data-rows></tbody>
      </table></div>
    </section>
    <aside class="admin-side">
      <section class="card side-card" aria-labelledby="addRoomT">
        <h2 id="addRoomT">특별실 추가</h2>
        <form data-add-room novalidate>${roomFields(null)}
          <div class="msg msg-err" role="alert" data-err hidden></div>
          <button type="submit" class="btn btn-green btn-block">추가하기</button></form>
      </section>
      <section class="card side-card" aria-labelledby="perT">
        <div class="sec-head"><h2 id="perT">교시 시각</h2></div>
        <p class="hint">일정 입력의 시각이 여기에 맞춰져요</p>
        <div data-periods></div>
        <button type="button" class="btn btn-block" data-act="periods">시각 수정</button>
      </section>
    </aside>
  </div>`;

  const me = () => A.getUser();
  function draw() {
    const rooms = store.state.rooms;
    $('[data-count]', el).textContent = `특별실 ${rooms.length}곳`;
    $('[data-rows]', el).innerHTML = rooms.map((r, i) => `<tr data-id="${esc(r.id)}" class="${r.active ? '' : 'off'}">
      <td class="order"><span class="num">${i + 1}</span>
        <button type="button" class="mini" data-act="up" aria-label="${esc(r.name)} 위로" ${i === 0 ? 'disabled' : ''}>${U.svg('<path d="M18 15l-6-6-6 6"/>', 16)}</button>
        <button type="button" class="mini" data-act="down" aria-label="${esc(r.name)} 아래로" ${i === rooms.length - 1 ? 'disabled' : ''}>${U.svg('<path d="M6 9l6 6 6-6"/>', 16)}</button></td>
      <th scope="row">${esc(r.name)}</th>
      <td>${esc(r.location || '')}</td>
      <td>${esc(S.periodsText(r.periods))}</td>
      <td><button type="button" class="btn btn-sm ${r.active ? 'on-btn' : ''}" data-act="active" aria-pressed="${r.active}">${r.active ? '사용' : `숨김${r.note ? ' · ' + esc(r.note) : ''}`}</button></td>
      <td class="r"><button type="button" class="btn btn-sm btn-outline-green" data-act="edit">수정</button>
        <button type="button" class="btn btn-sm btn-danger-text" data-act="delete">삭제</button></td>
    </tr>`).join('') || '<tr><td colspan="6" class="muted">특별실이 없어요. 오른쪽에서 추가해 주세요.</td></tr>';
    const st = store.settingsOrDefault();
    $('[data-periods]', el).innerHTML = `<div class="per-grid">${st.periods.map(p => `<span><b>${p.no}교시</b> ${p.start}~${p.end}</span>`).join('')}</div>
      <p class="small muted">점심 ${st.lunch ? `${st.lunch.start}~${st.lunch.end}` : '-'} · 종일 행사는 1~${st.allDayPeriods}교시로 봐요</p>`;
    // 추가 칸의 교시 수가 바뀌었으면 다시 그려요
    const box = $('[data-add-room] [data-pchips]', el);
    if (box && box.children.length !== st.periods.length) box.outerHTML = periodChips(null);
  }

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (b?.dataset.act === 'periods') { periodsForm(); return; }
    const chip = e.target.closest('[data-p]');
    if (chip) { chip.setAttribute('aria-pressed', String(chip.getAttribute('aria-pressed') !== 'true')); return; }
    if (!b) return;
    const id = b.closest('[data-id]')?.dataset.id;
    const rooms = store.state.rooms, r = rooms.find(x => x.id === id);
    if (!r) return;
    try {
      if (b.dataset.act === 'up' || b.dataset.act === 'down') { await AD.moveRoom(id, b.dataset.act === 'up' ? -1 : 1, me(), rooms); }
      else if (b.dataset.act === 'active') {
        if (r.active) {
          await U.sheetForm({
            title: `${r.name} 숨기기`, saveLabel: '숨기기',
            body: `<p class="hint">숨기면 일정 입력과 특별실 활용표의 목록에서 빠져요. 지난 예약은 그대로 남아요.</p>
              <div class="field"><label for="hideNote">까닭 <span class="muted">(선택, 예: 공사 중)</span></label><input class="input" id="hideNote" name="note" maxlength="30" value="${esc(r.note || '')}"></div>`,
            onSubmit: async (f) => { await AD.saveRoom(id, { active: false, note: f.elements.note.value.trim() }, me(), rooms); U.toast(`${r.name}을(를) 숨겼어요.`); }
          });
        } else { await AD.saveRoom(id, { active: true, note: '' }, me(), rooms); U.toast(`${r.name}을(를) 다시 써요.`); }
      } else if (b.dataset.act === 'edit') {
        await U.sheetForm({
          title: `${r.name} 수정`, saveLabel: '고친 내용 저장', body: roomFields(r),
          onReady: (f) => f.addEventListener('click', (ev) => { const c = ev.target.closest('[data-p]'); if (c) c.setAttribute('aria-pressed', String(c.getAttribute('aria-pressed') !== 'true')); }),
          onSubmit: async (f) => {
            const data = readRoom(f); if (typeof data === 'string') return data;
            const dup = rooms.some(x => x.id !== id && x.name === data.name);
            if (dup) return '같은 이름의 특별실이 있어요.';
            const changed = await AD.saveRoom(id, data, me(), rooms);
            U.toast(changed ? '고친 내용을 저장했어요.' : '바뀐 내용이 없어요.');
          }
        });
      } else if (b.dataset.act === 'delete') {
        if (await AD.roomBookingCount(id)) {
          await U.ask('지울 수 없어요', `${esc(r.name)}에는 예약 기록이 있어요. 기록을 지키려고 지우지 않아요.<br>더 쓰지 않으면 <b>숨기기</b>를 써 주세요.`, [{ label: '알겠어요', value: true, kind: 'primary' }]);
          return;
        }
        const ok = await U.ask('특별실 지우기', `${esc(r.name)}을(를) 목록에서 지울까요?`, [{ label: '취소', value: false }, { label: '지우기', value: true, kind: 'danger' }]);
        if (!ok) return;
        await AD.deleteRoom(id, me(), rooms);
        U.toast(`${r.name}을(를) 지웠어요.`);
      }
    } catch (x) { U.toast(errText(x)); }
  });

  $('[data-add-room]', el).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, err = $('[data-err]', f);
    err.hidden = true;
    const data = readRoom(f);
    let msg = typeof data === 'string' ? data : '';
    if (!msg && store.state.rooms.some(x => x.name === data.name)) msg = '같은 이름의 특별실이 있어요.';
    if (msg) { err.textContent = msg; err.hidden = false; return; }
    try {
      await AD.saveRoom(null, data, me(), store.state.rooms);
      U.toast(`특별실 ${data.name}을(를) 추가했어요.`);
      f.reset(); $$('[data-p]', f).forEach(c => c.setAttribute('aria-pressed', 'true'));
    } catch (x) { err.textContent = errText(x); err.hidden = false; }
  });

  const off = store.on((w) => { if (w === 'rooms' || w === 'settings') draw(); });
  draw();
  return off;
}

function periodChips(r) {
  const n = store.settingsOrDefault().periods.length;
  const on = r ? new Set(r.periods) : null;
  return `<div class="pchips" data-pchips role="group" aria-label="예약 가능 교시">${S.range(1, n).map(p => `<button type="button" class="chip" data-p="${p}" aria-pressed="${on ? on.has(p) : true}">${p}</button>`).join('')}</div>`;
}
function roomFields(r) {
  const id = r ? 'E' : 'N';
  return `<div class="grid2">
      <div class="field"><label for="rn${id}">이름</label><input class="input" id="rn${id}" name="name" maxlength="30" placeholder="예: 미술실" value="${esc(r?.name || '')}"></div>
      <div class="field"><label for="rl${id}">위치</label><input class="input" id="rl${id}" name="location" maxlength="30" placeholder="예: 별관 2층" value="${esc(r?.location || '')}"></div>
    </div>
    <fieldset class="fs"><legend>예약 가능 교시</legend>${periodChips(r)}</fieldset>`;
}
function readRoom(f) {
  const name = f.elements.name.value.trim();
  if (!name) return '특별실 이름을 써 주세요.';
  const periods = $$('[data-p][aria-pressed="true"]', f).map(c => +c.dataset.p);
  if (!periods.length) return '예약 가능 교시를 하나 이상 골라 주세요.';
  return { name, location: f.elements.location.value.trim(), periods };
}

/* 교시 시각 수정 */
function periodsForm() {
  const st = store.settingsOrDefault();
  const row = (p) => `<div class="per-row" data-row>
      <b class="per-no">${p.no}교시</b>
      <input class="input" type="time" name="s${p.no}" value="${esc(p.start)}" aria-label="${p.no}교시 시작">
      <span aria-hidden="true">~</span>
      <input class="input" type="time" name="e${p.no}" value="${esc(p.end)}" aria-label="${p.no}교시 끝">
    </div>`;
  let count = st.periods.length;
  return U.sheetForm({
    title: '교시 시각', saveLabel: '저장',
    body: `<p class="hint">바꾸면 앞으로 보이는 시각이 모두 바뀌어요. 이미 등록한 일정은 교시로 저장돼 있어서 새 시각으로 보여요.</p>
      <div data-rows>${st.periods.map(row).join('')}</div>
      <div class="row-btns"><button type="button" class="btn btn-sm" data-more-p>+ 교시 추가</button><button type="button" class="btn btn-sm" data-less-p>마지막 교시 빼기</button></div>
      <div class="per-row"><b class="per-no">점심</b>
        <input class="input" type="time" name="ls" value="${esc(st.lunch?.start || '12:20')}" aria-label="점심 시작"><span aria-hidden="true">~</span>
        <input class="input" type="time" name="le" value="${esc(st.lunch?.end || '13:20')}" aria-label="점심 끝"></div>
      <div class="field"><label for="allDayP">종일 행사(교시를 비운 일정)는 1교시부터 몇 교시까지로 볼까요?</label>
        <select class="input" id="allDayP" name="allDay">${S.range(1, MAX_PERIODS).map(n => `<option value="${n}" ${n === st.allDayPeriods ? 'selected' : ''}>${n}교시까지</option>`).join('')}</select>
        <p class="hint">시간표 대조에서 종일 행사가 이 교시까지의 수업과 겹친 것으로 봐요.</p></div>`,
    onReady: (f) => {
      f.addEventListener('click', (e) => {
        if (e.target.closest('[data-more-p]') && count < MAX_PERIODS) {
          const last = f.elements[`e${count}`]?.value || '16:30';
          const [h, m] = last.split(':').map(Number), t = (h * 60 + m + 10), t2 = t + 40;
          const hm = (x) => `${String(Math.floor(x / 60) % 24).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
          count++; $('[data-rows]', f).insertAdjacentHTML('beforeend', row({ no: count, start: hm(t), end: hm(t2) }));
        }
        if (e.target.closest('[data-less-p]') && count > 1) { $$('[data-row]', f).at(-1).remove(); count--; }
      });
    },
    onSubmit: async (f) => {
      const periods = S.range(1, count).map(no => ({ no, start: f.elements[`s${no}`].value, end: f.elements[`e${no}`].value }));
      const patch = { periods, lunch: { start: f.elements.ls.value, end: f.elements.le.value }, allDayPeriods: +f.elements.allDay.value };
      const changed = await AD.saveSettings(patch, A.getUser(), '교시 시각');
      U.toast(changed ? '교시 시각을 저장했어요.' : '바뀐 내용이 없어요.');
    }
  });
}

/* ======================= 학년도 설정 ======================= */
export function mountYear(el) {
  let draft = structuredClone(store.settingsOrDefault());
  let dirty = false;
  el.innerHTML = `<form class="admin-narrow year-form" novalidate data-year-form></form>`;
  const form = $('[data-year-form]', el);

  function staffOptions(sel) {
    return `<option value="">아직 없음</option>` + store.state.staff.map(s => `<option value="${esc(s.id)}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}${s.position ? ` (${esc(s.position)})` : ''}</option>`).join('');
  }
  function draw() {
    const d = draft;
    form.innerHTML = `
    <section class="card" aria-labelledby="yT">
      <div class="sec-head"><h2 id="yT">학년도와 주</h2><button type="button" class="btn btn-sm" data-next-year>${d.year + 1}학년도로 넘기기</button></div>
      <div class="grid3">
        <div class="field"><label for="yYear">학년도</label><input class="input" id="yYear" name="year" type="number" min="2020" max="2100" value="${esc(d.year)}"></div>
        <div class="field"><label for="yFirst">1학기 첫 주 월요일</label><input class="input" id="yFirst" name="firstMonday" type="date" value="${esc(d.firstMonday)}"></div>
        <div class="field"><label for="ySem2">2학기 첫 주 월요일</label><input class="input" id="ySem2" name="sem2Monday" type="date" value="${esc(d.sem2Monday)}"></div>
      </div>
      <p class="hint">"1학기 2주" 같은 주 번호와 시간표 기초시간표(1학기·2학기)가 여기에 맞춰져요. 공휴일·재량휴업일은 달력의 학사일정에서 자동으로 가져와요.</p>
    </section>
    <section class="card" aria-labelledby="vT">
      <h2 id="vT">방학</h2>
      <p class="hint">방학 동안은 시간표 대조에서 수업이 없는 것으로 봐요.</p>
      <div class="vac-list">${d.vacations.map((v, i) => `<div class="vac-row" data-vac="${i}">
        <input class="input" name="vn${i}" value="${esc(v.name)}" maxlength="20" aria-label="방학 이름">
        <input class="input" type="date" name="vs${i}" value="${esc(v.start)}" aria-label="${esc(v.name)} 시작">
        <span aria-hidden="true">~</span>
        <input class="input" type="date" name="ve${i}" value="${esc(v.end)}" aria-label="${esc(v.name)} 끝">
        <button type="button" class="icon-btn" data-del-vac="${i}" aria-label="${esc(v.name)} 빼기">${U.svg('<path d="M6 6l12 12M18 6L6 18"/>', 18)}</button></div>`).join('')}</div>
      <button type="button" class="btn btn-sm" data-add-vac>+ 방학 추가</button>
    </section>
    <section class="card" aria-labelledby="sT">
      <h2 id="sT">교과 담당</h2>
      <p class="hint">교과 선생님은 시간표 대조에서 자기 과목 시간표를 입력해요. 과목 수는 정해져 있지 않아요.</p>
      <div class="sub-list">${d.subjects.map((s, i) => `<div class="sub-row" data-sub="${i}">
        <input class="input" name="sn${i}" value="${esc(s.name)}" maxlength="20" aria-label="과목 이름">
        <select class="input" name="st${i}" aria-label="${esc(s.name)} 담당 선생님">${staffOptions(s.teacherId)}</select>
        <button type="button" class="icon-btn" data-del-sub="${i}" aria-label="${esc(s.name)} 빼기">${U.svg('<path d="M6 6l12 12M18 6L6 18"/>', 18)}</button></div>`).join('')}</div>
      <button type="button" class="btn btn-sm" data-add-sub>+ 과목 추가</button>
    </section>
    <section class="card" aria-labelledby="dT">
      <h2 id="dT">부서와 근무상황 종류</h2>
      <div class="field"><label for="yDepts">부서 <span class="muted">(쉼표로 구분)</span></label><input class="input" id="yDepts" name="depts" value="${esc(d.depts.join(', '))}"></div>
      <div class="field"><label for="yDuty">근무상황 종류 <span class="muted">(쉼표로 구분)</span></label><input class="input" id="yDuty" name="dutyTypes" value="${esc(d.dutyTypes.join(', '))}"></div>
    </section>
    <div class="msg msg-err" role="alert" data-err hidden></div>
    <div class="save-bar"><span class="muted small" data-dirty>${dirty ? '저장하지 않은 내용이 있어요' : ''}</span>
      <button type="button" class="btn" data-reset ${dirty ? '' : 'disabled'}>되돌리기</button>
      <button type="submit" class="btn btn-primary" data-save>저장</button></div>`;
  }
  const split = (s) => s.split(/[,，]/).map(x => x.trim()).filter(Boolean);
  function read() {                                 // 화면 → draft
    const f = form.elements;
    draft.year = parseInt(f.year.value, 10);
    draft.firstMonday = f.firstMonday.value;
    draft.sem2Monday = f.sem2Monday.value;
    draft.vacations = draft.vacations.map((v, i) => ({ name: f[`vn${i}`].value.trim(), start: f[`vs${i}`].value, end: f[`ve${i}`].value }));
    draft.subjects = draft.subjects.map((s, i) => ({ ...s, name: f[`sn${i}`].value.trim(), teacherId: f[`st${i}`].value || null }));
    draft.depts = split(f.depts.value);
    draft.dutyTypes = split(f.dutyTypes.value);
  }
  const markDirty = () => { dirty = true; $('[data-dirty]', form).textContent = '저장하지 않은 내용이 있어요'; $('[data-reset]', form).disabled = false; };
  form.addEventListener('input', markDirty);
  form.addEventListener('click', async (e) => {
    const t = e.target;
    const redraw = () => { draw(); markDirty(); };
    if (t.closest('[data-add-vac]')) { read(); draft.vacations.push({ name: '방학', start: '', end: '' }); redraw(); }
    else if (t.closest('[data-del-vac]')) { read(); draft.vacations.splice(+t.closest('[data-del-vac]').dataset.delVac, 1); redraw(); }
    else if (t.closest('[data-add-sub]')) { read(); draft.subjects.push({ id: S.newSubjectId(draft.subjects.map(s => s.id)), name: '', teacherId: null }); redraw(); $$('.sub-row input', form).at(-1).focus(); }
    else if (t.closest('[data-del-sub]')) {
      read();
      const i = +t.closest('[data-del-sub]').dataset.delSub, s = draft.subjects[i];
      if (s.name && !(await U.ask('과목 빼기', `${esc(s.name)}을(를) 빼면 그 과목 시간표가 시간표 대조에서 보이지 않아요(지우지는 않아요). 뺄까요?`, [{ label: '취소', value: false }, { label: '빼기', value: true, kind: 'danger' }]))) return;
      draft.subjects.splice(i, 1); redraw();
    } else if (t.closest('[data-next-year]')) {
      read();
      const ok = await U.ask('다음 학년도로 넘기기', `학년도를 ${draft.year + 1}로 바꾸고, 첫 주·2학기·방학 날짜를 1년 뒤로 채워요.<br>교시·부서·교과 담당은 그대로예요. 날짜를 확인하고 <b>저장</b>을 눌러야 바뀌어요.`, [{ label: '취소', value: false }, { label: '채우기', value: true, kind: 'primary' }]);
      if (!ok) return;
      draft = S.nextYearSettings(draft); redraw();
    } else if (t.closest('[data-reset]')) {
      draft = structuredClone(store.settingsOrDefault()); dirty = false; draw();
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    read();
    const err = $('[data-err]', form);
    err.hidden = true;
    const errs = S.validateSettings({ ...store.settingsOrDefault(), ...draft });
    if (errs.length) { err.innerHTML = errs.map(esc).join('<br>'); err.hidden = false; err.scrollIntoView({ block: 'nearest' }); return; }
    const btn = $('[data-save]', form); btn.disabled = true;
    try {
      const { year, firstMonday, sem2Monday, vacations, subjects, depts, dutyTypes } = draft;
      const changed = await AD.saveSettings({ year, firstMonday, sem2Monday, vacations, subjects, depts, dutyTypes }, A.getUser(), '학년도 설정');
      dirty = false; draw();
      U.toast(changed ? '학년도 설정을 저장했어요.' : '바뀐 내용이 없어요.');
    } catch (x) { err.textContent = errText(x); err.hidden = false; btn.disabled = false; }
  });
  // 다른 관리자가 바꾸면: 고치는 중이 아니면 새로 그려요
  const off = store.on((w) => {
    if (w === 'settings' && !dirty) { draft = structuredClone(store.settingsOrDefault()); draw(); }
    if (w === 'staff' && !dirty) draw();
  });
  draw();
  return off;
}
