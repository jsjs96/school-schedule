/* 봉강초 교무일정 — 앱 틀: 로그인, 비밀번호 바꾸기, 메뉴, 화면 이동, 권한 확인
   각 화면은 mount(el) → 정리 함수 를 돌려주는 모듈이에요. 아직 없는 화면은 자리만 보여 줘요. */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, FB, A, U, store, P] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./firebase.js?v=${V}`), import(`./auth.js?v=${V}`),
  import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`), import(`./prefs.js?v=${V}`)
]);
const { $, $$, esc } = U;
const root = $('#root');
const wide = window.matchMedia('(min-width: 900px)');

/* ---------- 화면 목록 ---------- */
// side: PC 왼쪽 메뉴 / short: 휴대폰 아래 메뉴에 둘 수 있는 화면의 짧은 이름(고르기는 화면 설정, prefs.js) / admin: 관리자만 / step: 몇 단계에서 만드는지 / load: 화면 모듈
const ROUTES = [
  { id: 'home', label: '홈', side: true, load: async () => (await import(`./briefing.js?v=${V}`)).mount },
  { id: 'calendar', label: '달력', short: '달력', side: true, load: async () => (await import(`./calendar.js?v=${V}`)).mount },
  { id: 'week', label: '이번 주 일정', short: '일정', load: async () => (await import(`./week.js?v=${V}`)).mount },
  { id: 'timetable', label: '시간표 대조', short: '시간표', side: true, load: async () => (await import(`./timetable.js?v=${V}`)).mount },
  { id: 'mysubject', label: '내 과목 시간표', short: '내 과목', side: true, sub: true, load: async () => (await import(`./mysubject.js?v=${V}`)).mount },
  { id: 'rooms', label: '특별실 활용', short: '특별실', side: true, load: async () => (await import(`./rooms.js?v=${V}`)).mount },
  { id: 'weekly', label: '주간 교육활동 계획', side: true, short: '주간계획', load: async () => (await import(`./weekly.js?v=${V}`)).mount },
  { id: 'duty', label: '근무상황', side: true, short: '근무상황', load: async () => (await import(`./lists.js?v=${V}`)).mountDuty },
  { id: 'search', label: '일정 찾기', short: '찾기', side: true, load: async () => (await import(`./search.js?v=${V}`)).mount },
  { id: 'mine', label: '내가 등록한 일정', side: true, load: async () => (await import(`./lists.js?v=${V}`)).mountMine },
  { id: 'admin', label: '관리자', side: true, admin: true, load: async () => (await import(`./admin.js?v=${V}`)).mount },
  { id: 'more', label: '더보기' }
];
const routeOf = (id) => ROUTES.find(r => r.id === id);
const PICKS = ROUTES.filter(r => r.short).map(r => r.id);
const defaultRoute = () => P.get(PICKS).first;   // 첫 화면: 홈이 기본, 화면 설정에서 바꿀 수 있어요
/* 휴대폰 아래 메뉴 다섯 칸: 홈 · 고른 세 칸 · 더보기 */
const tabIds = () => ['home', ...P.get(PICKS).tabs, 'more'];
const tabsHtml = () => tabIds().map(id => { const t = routeOf(id).short || routeOf(id).label; return `<a href="#${id}" data-route="${id}">${U.svg(U.ICON[t])}${esc(t)}</a>`; }).join('');
function openPrefs() {
  P.openPrefs({
    options: ROUTES.filter(r => r.short).map(r => [r.id, r.short]), phone: !wide.matches,
    onChange: (p, kind) => {
      if (kind !== 'tab') return;
      $('.tabs', root).innerHTML = tabsHtml(); markTabs();
      if (shownRoute === 'more') drawMore($('#content'), A.getUser());
    }
  });
}

let forcePw = false;            // 초기 비밀번호면 바꾸기 전까지 닫을 수 없음
let unmount = null;             // 지금 화면 정리 함수
let shownRoute = null;
let shownOrder = null;          // 앞 화면의 메뉴 차례 (넘어가는 방향을 정해요)
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

/* ---------- 로그인 화면 ---------- */
function renderLogin(notice = '') {
  cleanupPage();
  document.title = '로그인 · 봉강초 교무일정';
  root.innerHTML = `
  <main class="login">
    <form class="login-card" id="loginForm" novalidate>
      <div class="login-head">
        <small data-year>${esc(store.settingsOrDefault().year)}학년도</small>
        <h1>봉강초 교무일정</h1>
        <p>이름과 비밀번호 4자리를 입력해 주세요.</p>
      </div>
      ${notice ? `<div class="msg msg-notice" role="status">${esc(notice)}</div>` : ''}
      <div class="field">
        <label for="loginName">이름</label>
        <input class="input" id="loginName" name="username" autocomplete="username" maxlength="30" required>
      </div>
      <div class="field">
        <label for="loginPw">비밀번호 <span class="muted">(처음: 0000)</span></label>
        <div class="pw-wrap">
          <input class="input" id="loginPw" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="current-password" required>
          <button type="button" class="pw-eye" data-eye="loginPw" aria-label="비밀번호 보기" aria-pressed="false">${U.svg(U.ICON.eye)}</button>
        </div>
      </div>
      <label class="check"><input type="checkbox" id="remember" checked> 이 기기에서 로그인 유지</label>
      <div id="loginErr" class="msg msg-err" role="alert" hidden></div>
      <button class="btn btn-primary btn-block" id="loginBtn" type="submit">로그인</button>
    </form>
  </main>`;
  bindEyes(root);
  $('#loginName').focus();
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#loginBtn'), err = $('#loginErr');
    btn.disabled = true; btn.textContent = '확인하는 중…'; err.hidden = true;
    const r = await A.login($('#loginName').value, $('#loginPw').value, $('#remember').checked);
    if (!r.ok) {
      err.textContent = r.error; err.hidden = false;
      btn.disabled = false; btn.textContent = '로그인';
      $('#loginPw').select();
      return;
    }
    forcePw = r.mustChange;
    startSession();
  });
}

function bindEyes(el) {
  $$('[data-eye]', el).forEach(b => b.addEventListener('click', () => {
    const inp = document.getElementById(b.dataset.eye);
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    b.setAttribute('aria-pressed', String(show));
    b.setAttribute('aria-label', show ? '비밀번호 숨기기' : '비밀번호 보기');
  }));
}

/* ---------- 비밀번호 바꾸기 ---------- */
function openPwModal(forced = false) {
  closePwModal();
  const back = document.createElement('div');
  back.className = 'modal-back'; back.id = 'pwModal';
  back.innerHTML = `
  <form class="modal" role="dialog" aria-modal="true" aria-labelledby="pwTitle" novalidate>
    <h2 id="pwTitle">비밀번호 바꾸기</h2>
    ${forced ? '<p class="msg msg-notice">처음 비밀번호(0000)를 쓰고 있어요. 새 비밀번호로 바꿔 주세요.</p>' : ''}
    <div class="field">
      <label for="newPw">새 비밀번호 (숫자 4자리)</label>
      <div class="pw-wrap">
        <input class="input" id="newPw" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="new-password" required>
        <button type="button" class="pw-eye" data-eye="newPw" aria-label="비밀번호 보기" aria-pressed="false">${U.svg(U.ICON.eye)}</button>
      </div>
    </div>
    <div class="field">
      <label for="newPw2">한 번 더</label>
      <input class="input" id="newPw2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="new-password" required>
    </div>
    <p class="muted" style="font-size:13px">바꾸면 다른 기기에서는 로그아웃돼요.</p>
    <div id="pwErr" class="msg msg-err" role="alert" hidden></div>
    <div class="modal-actions">
      ${forced ? '<button type="button" class="btn" id="pwLogout">로그아웃</button>' : '<button type="button" class="btn" id="pwCancel">취소</button>'}
      <button type="submit" class="btn btn-primary" id="pwSave">바꾸기</button>
    </div>
  </form>`;
  document.body.appendChild(back);
  bindEyes(back);
  $('#newPw').focus();
  $('#pwCancel')?.addEventListener('click', closePwModal);
  $('#pwLogout')?.addEventListener('click', doLogout);
  if (!forced) back.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePwModal(); });
  $('form', back).addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#pwSave'), err = $('#pwErr');
    btn.disabled = true; err.hidden = true;
    const r = await A.changePassword($('#newPw').value, $('#newPw2').value);
    btn.disabled = false;
    if (!r.ok) { err.textContent = r.error; err.hidden = false; return; }
    forcePw = false;
    closePwModal();
    U.toast('비밀번호를 바꿨어요.');
  });
}
function closePwModal() { document.getElementById('pwModal')?.remove(); }
function closeOverlays() { closePwModal(); $$('.sheet-back, [data-ask]').forEach(x => x.remove()); document.body.classList.remove('no-scroll'); }

function doLogout() {
  A.logout();
  store.stop();
  closeOverlays();
  forcePw = false;
  history.replaceState(null, '', location.pathname + location.search);
  renderLogin();
}

/* ---------- 앱 틀 ---------- */
function roleText(u) {
  const where = u.grade ? `${u.grade}학년` : (u.position || '');
  return [where, S.ROLE_LABEL[u.role]].filter(Boolean).join(' · ');
}

function renderShell() {
  cleanupPage();
  const u = A.getUser();
  const year = store.settingsOrDefault().year;
  const items = ROUTES.filter(r => r.side && (!r.admin || S.can(u, 'admin')));
  root.innerHTML = `
  <div class="app">
    <nav class="side" aria-label="주 메뉴">
      <div class="brand"><small data-year>${esc(year)}학년도</small><b>봉강초 교무일정</b></div>
      <div class="menu">
        ${items.map(r => `<a href="#${r.id}" data-route="${r.id}" class="${r.sub ? 'sub' : ''}">${esc(r.label)}</a>`).join('')}
      </div>
      <div class="me">
        <div class="recent" data-recent hidden></div>
        <div class="me-row">
          <span class="avatar" aria-hidden="true">${esc(u.name.slice(0, 1))}</span>
          <div class="me-name"><b>${esc(u.name)} 선생님</b><span data-role-text>${esc(roleText(u))}</span></div>
        </div>
        <button type="button" class="side-install" data-act="install" hidden>${U.svg(DL_ICON, 18)}앱으로 설치하기</button>
        <div class="me-actions">
          <button type="button" data-act="prefs">화면 설정</button>
          <button type="button" data-act="pw">비밀번호</button>
          <button type="button" data-act="logout">로그아웃</button>
        </div>
      </div>
    </nav>
    <div class="main">
      <header class="topbar"><b id="topTitle"></b><small data-year>${esc(year)}학년도</small></header>
      <div class="notice-slot" data-notice></div>
      <main class="content" id="content" tabindex="-1"></main>
    </div>
    <nav class="tabs" aria-label="아래 메뉴">
      ${tabsHtml()}
    </nav>
  </div>`;
  root.querySelectorAll('[data-act="prefs"]').forEach(b => b.addEventListener('click', openPrefs));
  root.querySelectorAll('[data-act="pw"]').forEach(b => b.addEventListener('click', () => openPwModal(false)));
  root.querySelectorAll('[data-act="logout"]').forEach(b => b.addEventListener('click', doLogout));
  bindInstall(root);
  drawRecent(); drawNotice();
  route(true);
  setTimeout(loadHoursWarn, 1500);
}

/* 사이드바 "최근 변경": 가장 최근에 고친 일정 하나 */
function drawRecent() {
  const box = $('[data-recent]');
  if (!box) return;
  const r = store.state.recent.find(a => a.action === 'update');
  box.hidden = !r;
  if (!r) return;
  box.innerHTML = `<span class="small">최근 변경</span><span class="txt">${esc(r.summary)}</span><span class="small">${esc(r.byName)} · ${esc(U.whenText(r.at))}</span>`;
}

/* 내 과목 시수 경고 (alerts.js). 로그인 뒤 한 번 구하고, 시간표를 저장하면 다시 구해요 */
let hoursWarn = [], hoursText = '';
function loadHoursWarn() {
  import(`./alerts.js?v=${V}`).then(async (m) => { hoursWarn = await m.myHoursWarnings(A.getUser()); hoursText = m.warningText(hoursWarn); drawNotice(); }).catch(e => console.warn(e));
}
window.addEventListener('hours-changed', () => import(`./alerts.js?v=${V}`).then(m => { m.clearHoursCache(); loadHoursWarn(); }));

function drawNotice() {
  const slot = $('[data-notice]');
  if (!slot) return;
  slot.innerHTML = [
    navigator.onLine ? '' : '<div class="msg msg-offline" role="status">인터넷 연결이 끊겼어요. 보던 일정은 그대로 볼 수 있고, 저장한 내용은 연결되면 올라가요.</div>',
    store.state.settingsMissing && S.can(A.getUser(), 'admin')
      ? `<div class="msg msg-notice" role="status">학교 설정이 아직 없어요. <a href="setup.html">초기 설정 화면</a>에서 먼저 넣어 주세요.</div>` : '',
    hoursWarn.length && !['home', 'mysubject'].includes(currentRouteId())
      ? `<div class="msg msg-notice" role="status">${esc(hoursText)} · <a href="#mysubject">내 과목 시간표</a></div>` : '',
    store.state.docChanges && S.can(A.getUser(), 'holiday.edit') && currentRouteId() !== 'weekly'
      ? `<div class="msg msg-notice" role="status">문서에서 바뀐 것 ${store.state.docChanges}건 · <a href="#weekly">확인하기</a></div>` : ''
  ].join('');
}

/* ---------- 인쇄 ---------- */
/* orient: 'landscape'(달력·시간표·근무상황) | 'portrait'(주간계획·찾기). 인쇄 머리에 학교·화면 이름·날짜를 넣어요 */
function printPage(orient) {
  const style = document.createElement('style');
  style.textContent = `@page { size: A4 ${orient === 'landscape' ? 'landscape' : 'portrait'}; margin: 10mm; }`;
  document.head.appendChild(style);
  const c = $('#content');
  const head = document.createElement('div');
  head.className = 'print-head';
  head.textContent = `${store.settingsOrDefault().schoolName || '봉강초등학교'} · ${$('#topTitle')?.textContent || ''} · ${U.todayYmd()} 인쇄`;
  c?.prepend(head);
  const done = () => { style.remove(); head.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}

/* ---------- 앱 설치 (PWA) ---------- */
const DL_ICON = '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>';
let installEvt = null;
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const canInstall = () => !standalone() && (!!installEvt || isIos());
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; showInstall(); });
window.addEventListener('appinstalled', () => { installEvt = null; showInstall(); U.toast('앱으로 설치했어요. 홈 화면에서 열 수 있어요.'); });
function showInstall() { $$('[data-act="install"]').forEach(b => { b.hidden = !canInstall(); }); }
function bindInstall(el) {
  $$('[data-act="install"]', el).forEach(b => b.addEventListener('click', doInstall));
  showInstall();
}
async function doInstall() {
  if (installEvt) {
    const e = installEvt; installEvt = null;
    e.prompt();
    try { await e.userChoice; } catch (x) { /* 닫음 */ }
    showInstall();
    return;
  }
  if (isIos()) {
    await U.ask('홈 화면에 추가하기', 'Safari 아래쪽의 <b>공유</b> 버튼(네모에 위 화살표)을 누르고 <b>홈 화면에 추가</b>를 고르세요.<br>홈 화면의 아이콘으로 열면 앱처럼 전체 화면으로 열려요.', [{ label: '알겠어요', value: true, kind: 'primary' }]);
  }
}

/* ---------- 화면 이동 ---------- */
function currentRouteId() {
  const id = location.hash.slice(1);
  return routeOf(id) ? id : defaultRoute();
}
function cleanupPage() { try { unmount?.(); } catch (e) { console.error(e); } unmount = null; shownRoute = null; }

/* 지금 화면의 메뉴 표시 (PC 왼쪽 메뉴 · 휴대폰 아래 막대) */
function markTabs() {
  const id = currentRouteId(), inTabs = tabIds().includes(id);
  root.querySelectorAll('[data-route]').forEach(a => {
    const on = a.dataset.route === id || (a.dataset.route === 'more' && !inTabs && !wide.matches);
    on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  });
  // 휴대폰 아래 막대: 고른 칸 뒤의 둥근 표시가 미끄러져 옮겨 가요
  const tabs = root.querySelector('.tabs');
  if (tabs) { const i = [...tabs.querySelectorAll('a')].findIndex(a => a.hasAttribute('aria-current')); tabs.style.setProperty('--i', Math.max(i, 0)); tabs.style.setProperty('--on', i < 0 ? 0 : 1); }
}

let routeSeq = 0;
async function route(force = false) {
  const u = A.getUser();
  if (!u || !$('#content')) return;
  const id = currentRouteId();
  const r = routeOf(id);
  markTabs();
  if (!force && shownRoute === id) return;
  const seq = ++routeSeq;
  cleanupPage();
  shownRoute = id;
  // 넘어가는 방향: 메뉴에서 아래(오른쪽) 화면이면 오른쪽에서, 위(왼쪽)면 왼쪽에서 들어와요
  const order = ROUTES.findIndex(x => x.id === id);
  const dir = shownOrder == null || force ? 0 : Math.sign(order - shownOrder);
  shownOrder = order;
  const title = $('#topTitle');
  title.textContent = r.label;
  if (!calm.matches && title.animate) title.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' });
  document.title = `${r.label} · 봉강초 교무일정`;
  // 앞 화면은 살짝 흐려지며 빠지고(0.13초), 새 화면이 들어와요
  const old = $('#content');
  if (!force && !calm.matches && old.childElementCount) {
    old.style.setProperty('--dx', `${-dir * 10}px`);
    old.classList.add('leaving');
    await new Promise(res => setTimeout(res, 130));
    if (seq !== routeSeq) return;
  }
  // 화면마다 새 틀: 앞 화면이 붙인 이벤트(클릭 등)가 남지 않게 해요
  const c = old.cloneNode(false);
  old.replaceWith(c);
  c.className = `content page-${id}`;
  c.style.setProperty('--dx', `${dir * 18}px`);
  if (!force) window.scrollTo({ top: 0 });
  root.dataset.route = id;
  if (r.admin && !S.can(u, 'admin')) {
    c.innerHTML = `<h1 class="page-title">${esc(r.label)}</h1><div class="card" role="alert"><h2>관리자만 볼 수 있어요</h2><p class="muted">권한이 필요하면 관리자 선생님께 말씀해 주세요.</p></div>`;
    return;
  }
  if (id === 'more') {
    drawMore(c, u);
    return;
  }
  if (!r.load) { c.innerHTML = placeholderHtml(r); return; }
  c.innerHTML = '<p class="muted">불러오는 중이에요…</p>';
  try {
    const mount = await r.load();
    if (seq !== routeSeq) return;
    c.innerHTML = '';
    unmount = mount(c);
  } catch (e) {
    console.error(e);
    c.innerHTML = '<div class="msg msg-err">화면을 불러오지 못했어요. 새로고침해 주세요.</div>';
  }
}

function placeholderHtml(r) {
  return `<h1 class="page-title">${esc(r.label)}</h1>
  <div class="card"><h2>${r.step}단계에서 만들어요</h2><p class="muted" style="margin:0">${esc(r.desc)}</p></div>`;
}

function drawMore(c, u) {
  c.innerHTML = moreHtml(u);
  c.querySelector('[data-act="prefs"]').addEventListener('click', openPrefs);
  c.querySelector('[data-act="pw"]').addEventListener('click', () => openPwModal(false));
  c.querySelector('[data-act="logout"]').addEventListener('click', doLogout);
  bindInstall(c);
}
function moreHtml(u) {
  const items = ROUTES.filter(r => !tabIds().includes(r.id) && (!r.admin || S.can(u, 'admin')));
  return `<h1 class="page-title">더보기</h1>
  <div class="more-list">
    <div class="more-me">
      <span class="avatar" aria-hidden="true">${esc(u.name.slice(0, 1))}</span>
      <div class="me-name"><b>${esc(u.name)} 선생님</b><span data-role-text>${esc(roleText(u))}</span></div>
    </div>
    ${items.map(r => `<a href="#${r.id}">${esc(r.label)}<span aria-hidden="true" class="muted">›</span></a>`).join('')}
  </div>
  <div class="more-list">
    <button type="button" data-act="prefs">화면 설정 (글자 크기·아래 메뉴·첫 화면)</button>
    <button type="button" data-act="install" hidden>앱으로 설치하기 (홈 화면에 추가)</button>
    <button type="button" data-act="pw">비밀번호 바꾸기</button>
    <button type="button" data-act="logout">로그아웃</button>
  </div>`;
}

/* ---------- 로그인 뒤 ---------- */
let lastRole = null;
function startSession() {
  const u = A.getUser();
  lastRole = u.role;
  store.start();
  renderShell();
  if (forcePw) openPwModal(true);
  A.touchLastSeen();
  A.watchSelf((nu, data) => {
    if (nu.role !== lastRole) {                     // 권한이 바뀌면 메뉴와 화면을 다시 그려요
      lastRole = nu.role;
      renderShell();
      U.toast(`권한이 '${S.ROLE_LABEL[nu.role]}'(으)로 바뀌었어요.`);
    } else {
      $$('[data-role-text]').forEach(el => { el.textContent = roleText(nu); });
    }
    if (data.mustChangePw && !forcePw) { forcePw = true; openPwModal(true); }
  }, (why) => {
    store.stop();
    closeOverlays(); forcePw = false;
    renderLogin(why);
  });
}

/* ---------- 시작 ---------- */
$('#boot').remove();
if (!FB.configured) {
  root.innerHTML = `<main class="login"><div class="login-card"><div class="login-head"><h1>봉강초 교무일정</h1></div>
    <div class="msg msg-err">firebase-config.js에 설정값이 아직 없어요.</div></div></main>`;
} else {
  window.addEventListener('hashchange', () => { route(); drawNotice(); });
  // 인쇄 단추 (어느 화면이든 data-print): 가로/세로 A4로 그 화면만 깔끔하게 뽑아요
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-print]'); if (b) printPage(b.dataset.print); });
  window.addEventListener('online', drawNotice);
  window.addEventListener('offline', drawNotice);
  wide.addEventListener('change', () => { if (!location.hash) route(); });
  store.watchSettings();
  store.on((what) => {
    if (what === 'settings') { $$('[data-year]').forEach(el => { el.textContent = `${store.settingsOrDefault().year}학년도`; }); drawNotice(); }
    if (what === 'docChanges') drawNotice();
    if (what === 'recent') drawRecent();
  });
  A.getUser() ? startSession() : renderLogin();
}

/* ---------- 서비스 워커 (PWA: 설치·빠른 열기·오프라인) ----------
   sw.js?v=버전 으로 등록해요. 버전을 올리면 새 서비스 워커가 새 캐시를 만들고 옛 캐시를 지워요.
   개발·시험(?emu=)에서는 쓰지 않아요. */
if ('serviceWorker' in navigator && !new URLSearchParams(location.search).has('emu')) {
  navigator.serviceWorker.register(`./sw.js?v=${V}`).catch(e => console.warn('서비스 워커 등록 실패', e));
  verifyCache();
  setTimeout(checkVersion, 5000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkVersion(); });
}

/* 새 버전 확인: 열고 나서 한 번, 그리고 켜 둔 앱으로 돌아올 때마다(1분에 한 번까지).
   입력하던 내용이 사라지지 않게 저절로 새로고침하지 않고 "지금 바꾸기"를 보여 줘요. */
let checkedAt = 0;
async function checkVersion() {
  if (Date.now() - checkedAt < 60000 || document.querySelector('.upd-bar')) return;
  checkedAt = Date.now();
  try {
    const res = await fetch(`./index.html?check=${checkedAt}`, { cache: 'no-store' });
    const next = res.ok ? +((await res.text()).match(/APP_V = '(\d+)'/)?.[1] || 0) : 0;
    if (!(next > +V)) return;
    const bar = document.createElement('div');
    bar.className = 'upd-bar'; bar.setAttribute('role', 'status');
    bar.innerHTML = '<span>새 버전이 있어요. 입력하던 것은 저장하고 눌러 주세요.</span><button type="button" class="btn btn-sm" data-upd>지금 바꾸기</button><button type="button" class="link-btn" data-later>나중에</button>';
    bar.addEventListener('click', (e) => { if (e.target.closest('[data-upd]')) location.reload(); else if (e.target.closest('[data-later]')) bar.remove(); });
    document.body.appendChild(bar);
  } catch (e) { /* 인터넷이 끊겼으면 다음에 다시 봐요 */ }
}

/* 저장해 둔 파일 확인 (버전마다 한 번, 연 지 2분 뒤).
   GitHub Pages는 올린 뒤 1~2분 동안 새 파일과 옛 파일이 섞여 나올 수 있어요. 그때 처음 열면
   옛 파일이 새 번호(?v=)로 저장돼 계속 옛 화면이 나와요. 인터넷의 파일과 다르면 새 것으로 바꿔 둬요. */
function verifyCache() {
  const key = `bonggang-verified-${V}`;
  if (!('caches' in window) || localStorage.getItem(key)) return;
  setTimeout(async () => {
    try {
      const c = await caches.open(`bonggang-v${V}`);
      let fixed = 0;
      for (const req of await c.keys()) {
        const u = new URL(req.url);
        if (u.origin !== location.origin || u.searchParams.get('v') !== V) continue;
        const res = await fetch(u.href, { cache: 'no-store' }).catch(() => null);
        if (!res?.ok) continue;
        const [now, saved] = await Promise.all([res.clone().text(), c.match(req).then(r => r ? r.text() : '')]);
        if (now !== saved) { await c.put(req, res); fixed++; }
      }
      localStorage.setItem(key, '1');
      if (fixed) U.toast('새 버전 파일을 받았어요. 앱을 닫았다 다시 열면 바뀌어요.', 6000);
    } catch (e) { console.warn('저장한 파일 확인 실패', e); }
  }, 120000);
}
