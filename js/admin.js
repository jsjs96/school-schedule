/* 관리자 화면 (목업 Admin.dc.html, AdminRooms.dc.html)
   탭: 교직원·권한 / 특별실·교시 / 학년도 설정 / 학사일정 일괄 입력 / 문서 연동 / 수정 이력
   특별실·교시·학년도 설정은 admin-school.js 에 있어요. */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, U, store, A, AD] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`),
  import(`./auth.js?v=${V}`), import(`./admin-data.js?v=${V}`)
]);
const { $, $$, esc } = U;

const TABS = [
  ['staff', '교직원·권한'], ['rooms', '특별실·교시'], ['year', '학년도 설정'],
  ['holidays', '학사일정 일괄 입력'], ['docs', '문서 연동'], ['audit', '수정 이력']
];
const mem = { tab: 'staff' };
const COL_LABEL = { events: '일정', staff: '교직원', rooms: '특별실', settings: '설정', roomBookings: '특별실 예약', timetableBase: '시간표', timetableWeeks: '시간표', docChanges: '문서' };
const errText = (x) => x?.message?.match(/[가-힣]/) ? x.message : '저장하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.';

export function mount(el) {
  let unmountTab = null;
  el.innerHTML = `
  <header class="page-head admin-head">
    <h1 class="page-title">관리자</h1>
    <div class="admin-tabs" role="tablist" aria-label="관리자 메뉴">
      ${TABS.map(([k, l]) => `<button type="button" role="tab" id="tab-${k}" data-tab="${k}" aria-controls="adminPanel">${l}</button>`).join('')}
    </div>
  </header>
  <div id="adminPanel" role="tabpanel" data-panel></div>`;

  async function show(tab) {
    mem.tab = tab;
    $$('[data-tab]', el).forEach(b => { const on = b.dataset.tab === tab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    $('[data-panel]', el).setAttribute('aria-labelledby', `tab-${tab}`);
    try { unmountTab?.(); } catch (e) { console.error(e); }
    unmountTab = null;
    const panel = $('[data-panel]', el);
    panel.innerHTML = '';
    if (tab === 'staff') unmountTab = mountStaff(panel);
    else if (tab === 'holidays') unmountTab = mountHolidays(panel);
    else if (tab === 'docs') unmountTab = mountDocs(panel);
    else if (tab === 'audit') unmountTab = mountAudit(panel);
    else {
      panel.innerHTML = '<p class="muted">불러오는 중이에요…</p>';
      const m = await import(`./admin-school.js?v=${V}`);
      if (mem.tab !== tab) return;
      panel.innerHTML = '';
      unmountTab = tab === 'rooms' ? m.mountRooms(panel) : m.mountYear(panel);
    }
  }
  $('.admin-tabs', el).addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab); });
  $('.admin-tabs', el).addEventListener('keydown', (e) => {        // 왼쪽·오른쪽 화살표로 탭 이동
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = TABS.findIndex(([k]) => k === mem.tab), n = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length][0];
    show(n).then(() => $(`[data-tab="${n}"]`, el).focus());
  });
  show(mem.tab);
  return () => { try { unmountTab?.(); } catch (e) { console.error(e); } };
}

/* ======================= 교직원·권한 ======================= */
function lastSeenText(ls) {
  if (!ls?.at) return '접속 안 함';
  return `${U.whenText(ls.at)}${ls.device ? ' · ' + ls.device : ''}`;
}

function mountStaff(el) {
  let list = null, recent = [], docs = null, showOff = false;
  el.innerHTML = `
  <div class="admin-body">
    <section class="admin-main" aria-labelledby="staffTitle">
      <div class="sec-head">
        <h2 id="staffTitle" data-count>교직원</h2>
        <div class="sec-actions">
          <button type="button" class="btn btn-primary" data-act="add">+ 교직원 추가</button>
          <button type="button" class="btn" data-act="paste">엑셀에서 붙여 넣기</button>
        </div>
      </div>
      <p class="hint">편집 권한자는 모든 일정을 고칠 수 있어요. 일반은 본인이 등록한 일정만 고쳐요. 권한 칸에서 바로 바꿀 수 있어요.</p>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th scope="col">이름</th><th scope="col">소속</th><th scope="col">학년·부서</th><th scope="col">권한</th><th scope="col">비밀번호</th><th scope="col">최근 접속</th><th scope="col"><span class="sr">관리</span></th></tr></thead>
        <tbody data-rows></tbody>
      </table></div>
      <div data-off></div>
    </section>
    <aside class="admin-side">
      <section class="card side-card" aria-labelledby="docT"><h2 id="docT">구글 문서 연동</h2><div data-docs></div></section>
      <section class="card side-card" aria-labelledby="recT"><h2 id="recT">최근 수정 이력</h2><div data-recent></div>
        <button type="button" class="link-btn strong" data-act="all-audit">전체 이력 보기</button></section>
    </aside>
  </div>`;

  const me = () => A.getUser();
  function draw() {
    const rows = $('[data-rows]', el), off = $('[data-off]', el);
    if (list === null) { rows.innerHTML = '<tr><td colspan="7" class="muted">불러오는 중이에요…</td></tr>'; return; }
    const on = list.filter(s => s.active !== false), gone = list.filter(s => s.active === false);
    $('[data-count]', el).textContent = `교직원 ${on.length}명`;
    rows.innerHTML = on.map(s => rowHtml(s)).join('') || '<tr><td colspan="7" class="muted">명단이 비어 있어요</td></tr>';
    off.innerHTML = gone.length ? `<button type="button" class="link-btn" data-act="toggle-off" aria-expanded="${showOff}">명단에서 뺀 사람 ${gone.length}명 ${showOff ? '접기' : '보기'}</button>
      ${showOff ? `<div class="table-wrap"><table class="tbl tbl-off"><tbody>${gone.map(s => `<tr data-id="${esc(s.id)}"><th scope="row">${esc(s.name)}</th><td>${esc(s.position || '')}</td><td>${esc(lastSeenText(s.lastSeen))}</td><td class="r"><button type="button" class="btn btn-sm" data-act="restore">되살리기</button></td></tr>`).join('')}</tbody></table></div>` : ''}` : '';
  }
  function rowHtml(s) {
    const self = s.id === me()?.id;
    const where = [s.grade ? `${s.grade}학년` : '', s.dept || ''].filter(Boolean).join(' · ');
    return `<tr data-id="${esc(s.id)}">
      <th scope="row">${esc(s.name)}${self ? ' <span class="muted">(나)</span>' : ''}</th>
      <td>${esc(s.position || '')}</td>
      <td>${esc(where)}</td>
      <td><select class="input input-sm role-sel role-${s.role}" data-act="role" aria-label="${esc(s.name)} 권한" ${self ? 'disabled title="내 권한은 다른 관리자가 바꿀 수 있어요"' : ''}>
        ${S.ROLES.map(r => `<option value="${r}" ${s.role === r ? 'selected' : ''}>${S.ROLE_LABEL[r]}</option>`).join('')}</select></td>
      <td>${s.pwIsDefault ? '<span class="muted small">처음(0000)</span>' : `<button type="button" class="btn btn-sm" data-act="reset">초기화</button>`}</td>
      <td class="muted small">${esc(lastSeenText(s.lastSeen))}</td>
      <td class="r"><button type="button" class="btn btn-sm btn-outline-green" data-act="edit">수정</button></td>
    </tr>`;
  }
  function drawSide() {
    const box = $('[data-recent]', el);
    box.innerHTML = recent.length ? recent.slice(0, 4).map(a => `<div class="rec-item"><span><b>${esc(a.byName)}</b> · ${esc(a.summary)}</span><span class="muted small">${esc(U.whenText(a.at))}</span></div>`).join('')
      : '<p class="muted small">이력이 없어요</p>';
    $('[data-docs]', el).innerHTML = docsSummary(docs);
  }

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.tagName === 'SELECT') return;
    const id = b.closest('[data-id]')?.dataset.id;
    const s = list?.find(x => x.id === id);
    const act = b.dataset.act;
    if (act === 'add') staffForm(null, list);
    else if (act === 'paste') pasteForm(list);
    else if (act === 'edit' && s) staffForm(s, list);
    else if (act === 'toggle-off') { showOff = !showOff; draw(); }
    else if (act === 'all-audit') $('[data-tab="audit"]').click();
    else if (act === 'reset' && s) {
      const ok = await U.ask('비밀번호 초기화', `${esc(s.name)} 선생님 비밀번호를 <b>0000</b>으로 되돌릴까요?<br>그 선생님은 모든 기기에서 로그아웃되고, 다음 로그인 때 새 비밀번호를 정해요.`,
        [{ label: '취소', value: false }, { label: '초기화', value: true, kind: 'danger' }]);
      if (!ok) return;
      try { await AD.resetPassword(s.id, me()); U.toast(`${s.name} 선생님 비밀번호를 0000으로 초기화했어요.`); } catch (x) { U.toast(errText(x)); }
    } else if (act === 'restore' && s) {
      try { await AD.updateStaff(s.id, { active: true }, me()); U.toast(`${s.name} 선생님을 명단에 되살렸어요.`); } catch (x) { U.toast(errText(x)); }
    }
  });
  el.addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-act="role"]');
    if (!sel) return;
    const s = list.find(x => x.id === sel.closest('[data-id]').dataset.id);
    try {
      await AD.updateStaff(s.id, { role: sel.value }, me());
      U.toast(`${s.name} 선생님 권한을 '${S.ROLE_LABEL[sel.value]}'(으)로 바꿨어요.`);
    } catch (x) { sel.value = s.role; U.toast(errText(x)); }
  });

  const un1 = AD.watchStaffAll((l) => { list = l || []; draw(); });
  const un2 = AD.watchRecentAudit(4, (l) => { recent = l; drawSide(); });
  const un3 = AD.watchDocs((d) => { docs = d; drawSide(); });
  draw(); drawSide();
  return () => { un1(); un2(); un3(); };
}

function staffFields(s, settings) {
  const g = s?.grade ?? '';
  return `
    <div class="field"><label for="sfName">이름</label><input class="input" id="sfName" name="name" maxlength="30" required value="${esc(s?.name || '')}" autocomplete="off"></div>
    <div class="field"><label for="sfPos">소속·직위 <span class="muted">(예: 6학년 담임, 교과(과학), 교감)</span></label><input class="input" id="sfPos" name="position" maxlength="40" value="${esc(s?.position || '')}"></div>
    <div class="grid2">
      <div class="field"><label for="sfGrade">담임 학년</label><select class="input" id="sfGrade" name="grade"><option value="">없음</option>${S.GRADES.map(n => `<option value="${n}" ${g === n ? 'selected' : ''}>${n}학년</option>`).join('')}</select></div>
      <div class="field"><label for="sfDept">부서</label><select class="input" id="sfDept" name="dept"><option value="">없음</option>${(settings.depts || []).map(d => `<option ${s?.dept === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></div>
    </div>
    <div class="field"><label for="sfOrder">명단 순서 <span class="muted">(작은 숫자가 위)</span></label><input class="input" id="sfOrder" name="order" type="number" min="1" max="999" inputmode="numeric" value="${esc(s?.order ?? 999)}"></div>`;
}

async function confirmSameName(name, list, selfId) {
  const same = (list || []).filter(x => x.active !== false && x.id !== selfId && x.name === name);
  if (!same.length) return true;
  return U.ask('같은 이름이 있어요', `명단에 '${esc(name)}' 선생님이 이미 있어요. 로그인할 때 비밀번호로 구분해요.<br>그래도 저장할까요?`,
    [{ label: '돌아가기', value: false }, { label: '그래도 저장', value: true, kind: 'primary' }]);
}

function staffForm(s, list) {
  const settings = store.settingsOrDefault();
  const self = s && s.id === A.getUser()?.id;
  return U.sheetForm({
    title: s ? `${s.name} 선생님 정보` : '교직원 추가',
    saveLabel: s ? '고친 내용 저장' : '추가하기',
    body: staffFields(s, settings) + (s ? `
      <div class="danger-zone">
        ${self ? '<p class="hint">나는 명단에서 뺄 수 없어요.</p>' : `<button type="button" class="btn btn-danger-text" data-off-staff>명단에서 빼기 (퇴직·전출)</button>
        <p class="hint">명단에서 빼면 로그인할 수 없어요. 지난 일정과 이력의 이름은 그대로 남고, 언제든 되살릴 수 있어요.</p>`}
      </div>` : '<p class="hint">처음 비밀번호는 0000이에요. 처음 로그인할 때 새 비밀번호를 정해요.</p>'),
    onReady: (form) => form.querySelector('[data-off-staff]')?.addEventListener('click', async () => {
      const ok = await U.ask('명단에서 빼기', `${esc(s.name)} 선생님을 명단에서 뺄까요? 바로 로그아웃돼요.`, [{ label: '취소', value: false }, { label: '빼기', value: true, kind: 'danger' }]);
      if (!ok) return;
      try { await AD.updateStaff(s.id, { active: false }, A.getUser()); U.toast(`${s.name} 선생님을 명단에서 뺐어요.`); form.closest('[data-sheet-form]').querySelector('[data-x]').click(); }
      catch (x) { U.toast(errText(x)); }
    }),
    onSubmit: async (form) => {
      const f = form.elements;
      const name = f.name.value.trim();
      if (!name) return '이름을 써 주세요.';
      const order = Math.min(999, Math.max(1, parseInt(f.order.value, 10) || 999));
      const data = { name, position: f.position.value.trim(), grade: f.grade.value ? +f.grade.value : null, dept: f.dept.value || null, order };
      if (!(await confirmSameName(name, list, s?.id))) return 'stay';
      if (s) {
        const changed = await AD.updateStaff(s.id, data, A.getUser());
        U.toast(changed ? '고친 내용을 저장했어요.' : '바뀐 내용이 없어요.');
      } else {
        await AD.addStaff([data], A.getUser());
        U.toast(`${name} 선생님을 추가했어요. 처음 비밀번호는 0000이에요.`);
      }
    }
  });
}

function pasteForm(list) {
  const settings = store.settingsOrDefault();
  const existing = (list || []).filter(s => s.active !== false).map(s => s.name);
  let parsed = { rows: [], errors: [] };
  return U.sheetForm({
    title: '엑셀에서 명단 붙여 넣기',
    saveLabel: '명단에 추가',
    body: `
      <p class="hint">엑셀에서 <b>이름 · 소속 · 학년 · 부서</b> 순서의 칸을 골라 복사(Ctrl+C)한 뒤 아래에 붙여 넣어 주세요. 학년·부서는 비워도 돼요. 이미 명단에 있는 이름은 건너뛰어요.</p>
      <div class="field"><label for="pasteStaff">붙여 넣을 곳</label>
        <textarea class="input mono" id="pasteStaff" name="text" rows="8" placeholder="김교무&#9;교무부장&#9;&#9;교무부&#10;한결&#9;6학년 담임&#9;6&#9;연구부"></textarea></div>
      <div data-preview class="paste-preview" aria-live="polite"></div>`,
    onReady: (form) => form.elements.text.addEventListener('input', () => {
      parsed = S.parseStaffPaste(form.elements.text.value, { depts: settings.depts, existingNames: existing });
      $('[data-preview]', form).innerHTML = (parsed.rows.length ? `<p><b>${parsed.rows.length}명</b>을 추가해요: ${esc(parsed.rows.map(r => r.name).join(', '))}</p>` : '')
        + (parsed.errors.length ? `<ul class="err-list">${parsed.errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
    }),
    onSubmit: async (form) => {
      parsed = S.parseStaffPaste(form.elements.text.value, { depts: settings.depts, existingNames: existing });
      if (!parsed.rows.length) return parsed.errors[0] || '붙여 넣은 명단이 없어요.';
      await AD.addStaff(parsed.rows.map((r, i) => ({ ...r, order: 100 + existing.length + i })), A.getUser());
      U.toast(`${parsed.rows.length}명을 명단에 추가했어요. 처음 비밀번호는 모두 0000이에요.${parsed.errors.length ? ` (${parsed.errors.length}줄은 건너뜀)` : ''}`);
    }
  });
}

/* ======================= 문서 연동 ======================= */
const GAS_CODE_URL = 'https://github.com/jsjs96/school-schedule/blob/main/gas/Code.gs';
const DS = () => import(`./docsync.js?v=${V}`);

function docsSummary(d) {
  const weekly = Object.values(d?.weeklyDocIds || {}).filter(Boolean).length;
  const line = (k, v, ok) => `<div class="kv"><span>${k}</span><span class="${ok ? 'ok' : 'muted'}">${v}</span></div>`;
  const ls = d?.lastSync;
  return line('월간교육계획', d?.monthlyDocId ? '연결됨' : '아직 없음', !!d?.monthlyDocId)
    + line('주간 교육활동 운영 계획', weekly ? `${weekly}개 연결` : '아직 없음', !!weekly)
    + line('앱스 스크립트', d?.gasUrl ? '연결됨' : '아직 없음', !!d?.gasUrl)
    + (ls?.at ? line('마지막 반영', `${esc(U.whenText(ls.at))} · ${esc(ls.label || '')}${ls.ok ? '' : ' · 실패'}`, ls.ok) : '')
    + (ls && !ls.ok && ls.error ? `<p class="msg msg-err small">${esc(ls.error)}</p>` : '');
}

function mountDocs(el) {
  const settings = store.settingsOrDefault();
  const y = settings.year;
  let cur = null, dirty = false;
  el.innerHTML = `<div class="admin-narrow">
    <section class="card" aria-labelledby="docsT"><h2 id="docsT">구글 문서 연동</h2><div data-docs></div></section>
    <form class="card" data-form aria-labelledby="docsF" novalidate>
      <h2 id="docsF">연결 설정</h2>
      <div class="field"><label for="gasUrl">앱스 스크립트 웹 앱 주소</label>
        <input class="input mono" id="gasUrl" name="gasUrl" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></div>
      <div class="field"><label for="monthlyDoc">월간교육계획 문서 (주소나 ID)</label>
        <input class="input mono" id="monthlyDoc" name="monthlyDoc" autocomplete="off"></div>
      <fieldset class="field docs-months"><legend>주간 교육활동 운영 계획 문서 (달마다, 주소나 ID)</legend>
        ${S.DOC_MONTHS.map(m => `<label class="docs-month"><span>${m}월</span><input class="input mono" name="w${m}" aria-label="${m}월 주간계획 문서" autocomplete="off"></label>`).join('')}
      </fieldset>
      <div class="msg msg-err" data-err role="alert" hidden></div>
      <div class="btn-row"><button type="submit" class="btn btn-primary" data-save>저장</button>
        <button type="button" class="btn" data-ping>연결 확인</button></div>
    </form>
    <section class="card" aria-labelledby="docsC"><h2 id="docsC">문서 검사</h2>
      <p class="hint">문서의 날짜 칸이 빠졌거나 요일이 틀린 곳, 표 머리가 달라 칸을 찾지 못하는 곳을 찾아요. 몇 분 걸릴 수 있어요.</p>
      <button type="button" class="btn" data-check>문서 검사</button>
      <div data-check-out aria-live="polite"></div></section>
    <section class="card" aria-labelledby="docsS"><h2 id="docsS">다시 보내기 · 문서 읽기</h2>
      <p class="hint">한 달 치 일정을 문서에 다시 써요. 문서를 새로 만들었거나 연결을 바꾼 뒤에 써요.</p>
      <div class="btn-row"><select class="input" data-month aria-label="다시 보낼 달" style="width:auto">
        ${S.DOC_MONTHS.map(m => `<option value="${m >= 3 ? y : y + 1}-${String(m).padStart(2, '0')}">${m}월</option>`).join('')}</select>
        <button type="button" class="btn" data-resync>이 달 다시 보내기</button></div>
      <p class="hint" style="margin-top:14px">문서에서 사람이 고친 줄은 앱스 스크립트가 10분마다 찾아요. 바로 찾으려면 누르세요. 찾은 것은 <a href="#weekly">주간 교육활동 계획</a>에 나와요.</p>
      <button type="button" class="btn" data-scan>지금 문서 읽기</button></section>
    <section class="card"><h2>앱스 스크립트 설치 (처음 한 번)</h2>
      <ol class="steps small">
        <li>문서를 고칠 수 있는 구글 계정으로 <a href="https://script.google.com" target="_blank" rel="noopener">script.google.com</a> → 새 프로젝트</li>
        <li><a href="${GAS_CODE_URL}" target="_blank" rel="noopener">gas/Code.gs</a> 내용을 모두 복사해 붙여 넣고 저장</li>
        <li>위에서 함수 <b>setup</b>을 골라 실행 → 권한 허용 (10분마다 문서 읽기가 켜져요)</li>
        <li>배포 → 새 배포 → 유형 <b>웹 앱</b>, 실행: <b>나</b>, 액세스: <b>모든 사용자</b> → 배포</li>
        <li>나온 웹 앱 주소(…/exec)를 위 칸에 넣고 저장 → 연결 확인</li>
      </ol>
      <p class="hint">Code.gs를 고친 뒤에는 배포 관리 → 수정 → 새 버전으로 다시 배포해요(주소는 그대로).</p></section>
  </div>`;
  const form = $('[data-form]', el);
  const fill = (d) => {
    form.gasUrl.value = d?.gasUrl || '';
    form.monthlyDoc.value = d?.monthlyDocId || '';
    for (const m of S.DOC_MONTHS) form[`w${m}`].value = d?.weeklyDocIds?.[m] || '';
  };
  const showCheck = (lc) => {
    if (!lc?.at) { $('[data-check-out]', el).innerHTML = ''; return; }
    const is = lc.issues || [];
    $('[data-check-out]', el).innerHTML = `<p class="small muted">${esc(U.whenText(lc.at))} 검사 · ${is.length ? `<b class="err-text">${is.length}곳</b>` : '<b class="ok">문제 없음</b>'}</p>`
      + (is.length ? `<ul class="err-list">${is.map(i => `<li><b>${esc(i.doc)}${i.tab ? ` › ${esc(i.tab)}` : ''}</b> ${esc(i.text)}</li>`).join('')}</ul>` : '');
  };
  form.addEventListener('input', () => { dirty = true; });
  const un = AD.watchDocs((d) => {
    cur = d; $('[data-docs]', el).innerHTML = docsSummary(d); showCheck(d?.lastCheck);
    if (!dirty) fill(d);
  });
  const read = () => {
    const errs = [], weeklyDocIds = {};
    const gasUrl = form.gasUrl.value.trim();
    if (gasUrl && !/^https:\/\/script\.google\.com\/.+\/exec$/.test(gasUrl)) errs.push('앱스 스크립트 주소는 https://script.google.com/…/exec 모양이에요.');
    const monthlyDocId = S.extractDocId(form.monthlyDoc.value);
    if (monthlyDocId === null) errs.push('월간교육계획 문서 주소를 알아볼 수 없어요.');
    for (const m of S.DOC_MONTHS) {
      const id = S.extractDocId(form[`w${m}`].value);
      if (id === null) errs.push(`${m}월 주간계획 문서 주소를 알아볼 수 없어요.`);
      else if (id) weeklyDocIds[m] = id;
    }
    return { errs, val: { gasUrl, monthlyDocId: monthlyDocId || '', weeklyDocIds } };
  };
  const busy = async (btn, text, fn) => {
    const old = btn.textContent; btn.disabled = true; btn.textContent = text;
    try { await fn(); } catch (x) { U.toast(errText(x), 6000); }
    btn.disabled = false; btn.textContent = old;
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const { errs, val } = read();
    const box = $('[data-err]', form);
    box.hidden = !errs.length; box.innerHTML = errs.map(esc).join('<br>');
    if (errs.length) return;
    busy($('[data-save]', form), '저장 중…', async () => {
      const m = await DS();
      const changed = await m.saveDocsSettings(val, A.getUser());
      dirty = false;
      U.toast(changed ? '문서 연동 설정을 저장했어요.' : '바뀐 것이 없어요.');
    });
  });
  $('[data-ping]', el).addEventListener('click', (e) => busy(e.currentTarget, '확인 중…', async () => {
    const url = form.gasUrl.value.trim();
    const r = await (await DS()).ping(url);
    U.toast(`연결됐어요.${r.triggers ? '' : ' 10분마다 읽기가 꺼져 있어요. 앱스 스크립트에서 setup을 실행해 주세요.'}`, 6000);
  }));
  $('[data-check]', el).addEventListener('click', (e) => busy(e.currentTarget, '검사 중… (몇 분 걸려요)', async () => {
    const is = await (await DS()).checkDocs();
    U.toast(is.length ? `고칠 곳 ${is.length}곳을 찾았어요.` : '문서에 문제가 없어요.');
  }));
  $('[data-resync]', el).addEventListener('click', (e) => busy(e.currentTarget, '보내는 중…', async () => {
    const ym = $('[data-month]', el).value;
    const r = await (await DS()).resyncMonth(ym);
    U.toast(r.skipped ? '앱스 스크립트 주소를 먼저 저장해 주세요.' : `${+ym.slice(5)}월을 문서에 다시 썼어요.`);
  }));
  $('[data-scan]', el).addEventListener('click', (e) => busy(e.currentTarget, '읽는 중…', async () => {
    const r = await (await DS()).scanNow();
    U.toast(r.found ? `문서에서 바뀐 것 ${r.found}건을 찾았어요.` : '문서에서 바뀐 것이 없어요.');
  }));
  return un;
}

/* ======================= 학사일정 일괄 입력 ======================= */
function mountHolidays(el) {
  const settings = store.settingsOrDefault();
  const preset = S.HOLIDAY_PRESET[settings.year];
  el.innerHTML = `
  <div class="admin-narrow">
    <section class="card" aria-labelledby="holT">
      <h2 id="holT">학사일정(휴일) 한꺼번에 넣기</h2>
      <p class="hint">한 줄에 하나씩 <b>날짜 이름</b>으로 써 주세요. 3~12월은 ${esc(settings.year)}년, 1~2월은 ${esc(settings.year + 1)}년으로 넣어요.
        이름에 '재량'이 들어가면 재량휴업일이에요. 기간은 <b>5/3~5/4 재량휴업일</b>처럼 써요(토·일은 빼요).
        여기 넣은 휴일은 달력에 빨간 날로 보이고, 시간표 대조에서 수업이 빠져요.</p>
      ${preset ? `<button type="button" class="btn btn-sm" data-preset>${esc(settings.year)}학년도 공휴일 채우기</button>` : ''}
      <div class="field" style="margin-top:12px"><label for="holText">넣을 휴일</label>
        <textarea class="input mono" id="holText" rows="12" placeholder="3/1 삼일절&#10;5/5 어린이날&#10;5/6 재량휴업일"></textarea></div>
      <div data-preview class="paste-preview" aria-live="polite"></div>
      <button type="button" class="btn btn-primary" data-save disabled>휴일 넣기</button>
    </section>
  </div>`;
  const ta = $('#holText', el);
  let parsed = { rows: [], errors: [] };
  const preview = () => {
    parsed = S.parseHolidayPaste(ta.value, settings.year);
    const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}(${S.WEEKDAY_KO[S.weekday(d)]})`;
    $('[data-preview]', el).innerHTML = (parsed.rows.length ? `<p><b>${parsed.rows.length}일</b>을 넣어요</p><ul class="hol-list">${parsed.rows.map(r => `<li><span>${md(r.date)}</span> *${esc(r.title)} <span class="muted small">${esc(r.holidayType)}</span></li>`).join('')}</ul>` : '')
      + (parsed.errors.length ? `<ul class="err-list">${parsed.errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
    $('[data-save]', el).disabled = !parsed.rows.length;
  };
  ta.addEventListener('input', preview);
  $('[data-preset]', el)?.addEventListener('click', () => {
    ta.value = preset; preview();
    U.toast('공휴일을 채웠어요. 대체공휴일·임시공휴일이 맞는지 확인하고 넣어 주세요.', 5000);
  });
  $('[data-save]', el).addEventListener('click', async () => {
    if (!parsed.rows.length) return;
    if (parsed.errors.length && !(await U.ask('알아볼 수 없는 줄이 있어요', `${parsed.errors.length}줄은 빼고 ${parsed.rows.length}일만 넣을까요?`, [{ label: '돌아가기', value: false }, { label: '넣기', value: true, kind: 'primary' }]))) return;
    const btn = $('[data-save]', el); btn.disabled = true; btn.textContent = '넣는 중…';
    try {
      const n = await AD.addHolidays(parsed.rows, A.getUser());
      const skip = parsed.rows.length - n;
      U.toast(`휴일 ${n}일을 넣었어요.${skip ? ` 이미 있던 ${skip}일은 건너뛰었어요.` : ''}`);
      ta.value = ''; preview();
    } catch (x) { U.toast(errText(x)); }
    btn.textContent = '휴일 넣기'; btn.disabled = !parsed.rows.length;
  });
  return () => {};
}

/* ======================= 수정 이력 ======================= */
function mountAudit(el) {
  let items = [], last = null, more = false, filter = 'all', loading = false;
  const FILTERS = [['all', '전체'], ['events', '일정'], ['staff', '교직원'], ['rooms', '특별실'], ['tt', '시간표'], ['docs', '문서'], ['settings', '설정']];
  el.innerHTML = `
  <section class="admin-narrow" aria-labelledby="audT">
    <div class="sec-head"><h2 id="audT">수정 이력</h2>
      <div class="filters" role="group" aria-label="이력 거르기">${FILTERS.map(([k, l]) => `<button type="button" class="pill" data-f="${k}" style="--c:#165A49" aria-pressed="${k === filter}">${l}</button>`).join('')}</div></div>
    <p class="hint">누가, 언제, 무엇을, 어떻게 바꿨는지 모두 남아요. 이력은 고치거나 지울 수 없어요.</p>
    <ol class="audit-list" data-list aria-live="polite"></ol>
    <button type="button" class="btn btn-block" data-more hidden>더 보기</button>
  </section>`;
  const changeText = (a) => Object.entries(a.changes || {}).filter(([k]) => !['lastChange', 'docState'].includes(k)).slice(0, 4).map(([k, v]) => {
    const f = (x) => x == null ? '없음' : typeof x === 'object' ? (Array.isArray(x) ? `${x.length}개` : '…') : String(x);
    return k === 'pw' ? '비밀번호' : `${S.FIELD_LABEL[k] || k}: ${k === 'role' ? S.ROLE_LABEL[v.from] : f(v.from)} → ${k === 'role' ? S.ROLE_LABEL[v.to] : f(v.to)}`;
  }).join(' · ');
  function draw() {
    const shown = filter === 'all' ? items : items.filter(a => filter === 'tt' ? a.col.startsWith('timetable') : filter === 'docs' ? (a.col === 'docChanges' || a.docId === 'docs') : a.col === filter);
    $('[data-list]', el).innerHTML = shown.map(a => `<li class="audit-item">
      <span class="badge badge-col">${esc(COL_LABEL[a.col] || a.col)}</span>
      <div><b>${esc(a.byName || '-')}</b> · ${esc(a.summary)}${a.date ? ` <span class="muted small">(${esc(a.date)})</span>` : ''}
        ${a.action === 'update' && a.col !== 'events' && changeText(a) ? `<div class="muted small">${esc(changeText(a))}</div>` : ''}</div>
      <span class="muted small when">${esc(U.whenText(a.at))}</span></li>`).join('') || (loading ? '' : '<li class="muted">이력이 없어요</li>');
    $('[data-more]', el).hidden = !more;
  }
  async function load() {
    loading = true;
    try { const r = await AD.auditPage(50, last); items = items.concat(r.list); last = r.last; more = r.more; }
    catch (x) { U.toast('이력을 불러오지 못했어요.'); }
    loading = false; draw();
  }
  el.addEventListener('click', (e) => {
    const f = e.target.closest('[data-f]');
    if (f) { filter = f.dataset.f; $$('[data-f]', el).forEach(b => b.setAttribute('aria-pressed', String(b === f))); draw(); }
    if (e.target.closest('[data-more]')) load();
  });
  load();
  return () => {};
}
