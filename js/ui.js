/* 화면 공용 도우미: 글자 이스케이프, 알림, 확인 창, 아이콘, 색 */
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const svg = (p, size = 22) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
export const ICON = {
  홈: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  일정: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  주간계획: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  근무상황: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  더보기: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  달력: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M9 10v11M15 10v11M3 15.5h18"/>',
  시간표: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M3 9.5h18M3 15h18"/>',
  '내 과목': '<path d="M4 5a2 2 0 0 1 2-2h13v18H6a2 2 0 0 1-2-2z"/><path d="M4 18a2 2 0 0 1 2-2h13M9 8h6"/>',
  특별실: '<path d="M5 21V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17M3 21h18M14.5 12v1"/>',
  찾기: '<circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  prev: '<path d="M15 18l-6-6 6-6"/>',
  next: '<path d="M9 18l6-6-6-6"/>'
};

/* 공유 범위 색 (CLAUDE.md 10절) */
export const SCOPE_COLOR = {
  school: ['#E3F1EC', '#165A49'], grade: ['#E4ECFA', '#1E4C9A'], dept: ['#F0E8F7', '#5E3487'],
  duty: ['#EEEFF1', '#4A4F57'], holiday: ['#FBE9E7', '#B3261E']
};

let toastTimer;
export function toast(msg, ms = 3200) {
  const t = $('#toast'); if (!t) return;
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

/* 확인 창. buttons: [{ label, value, kind: 'primary'|'danger'|'' }] → 누른 버튼의 value (닫으면 null) */
export function ask(title, body, buttons = [{ label: '취소', value: null }, { label: '확인', value: true, kind: 'primary' }]) {
  return new Promise((resolve) => {
    const opener = document.activeElement;
    const back = document.createElement('div');
    back.className = 'modal-back'; back.dataset.ask = '';
    back.innerHTML = `<div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="askT" aria-describedby="askB">
      <h2 id="askT">${esc(title)}</h2>
      <p id="askB" class="ask-body">${body}</p>
      <div class="modal-actions ${buttons.length > 2 ? 'stack' : ''}">${buttons.map((b, i) => `<button type="button" class="btn ${b.kind === 'primary' ? 'btn-primary' : b.kind === 'danger' ? 'btn-danger' : ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div>
    </div>`;
    const done = (v) => { back.remove(); document.removeEventListener('keydown', onKey, true); opener?.focus?.(); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    back.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) done(buttons[+b.dataset.i].value); else if (e.target === back) done(null); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(back);
    $$('button', back).at(-1).focus();
  });
}

/* 날짜 글자 */
const WD = ['일', '월', '화', '수', '목', '금', '토'];
export function dayTitle(ymd) {
  const [, m, d] = ymd.split('-').map(Number);
  const w = new Date(Date.UTC(...ymd.split('-').map((x, i) => i === 1 ? x - 1 : +x))).getUTCDay();
  return `${m}월 ${d}일 (${WD[w]})`;
}
export function todayYmd() {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}
export function whenText(ts) {
  const d = ts?.toDate ? ts.toDate() : (ts instanceof Date ? ts : null);
  if (!d) return '';
  const now = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === now.toDateString()) return `오늘 ${hm}`;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `어제 ${hm}`;
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${hm}`;
}

/* 작은 입력 창 (관리자 화면 등). body: 입력 칸 HTML.
   onSubmit(form) → 문제가 있으면 문장을 돌려주거나 던지고, 없으면 아무것도 안 돌려줘요(창이 닫혀요).
   → 저장했으면 true, 닫았으면 false */
export function sheetForm({ title, body, saveLabel = '저장', onSubmit, onReady }) {
  return new Promise((resolve) => {
    const opener = document.activeElement;
    const back = document.createElement('div');
    back.className = 'sheet-back'; back.dataset.sheetForm = '';
    back.innerHTML = `<form class="sheet sheet-sm" role="dialog" aria-modal="true" aria-labelledby="sfT" novalidate>
      <div class="sheet-head"><button type="button" class="link-btn" data-x>취소</button><h2 id="sfT">${esc(title)}</h2><span style="width:56px"></span></div>
      <div class="sheet-body">${body}<div class="msg msg-err" role="alert" data-err hidden></div></div>
      <div class="sheet-foot"><button type="submit" class="btn btn-primary btn-block" data-save>${esc(saveLabel)}</button></div>
    </form>`;
    document.body.appendChild(back);
    document.body.classList.add('no-scroll');
    const form = $('form', back);
    // Esc는 문서 전체에서 받아요 (확인 창이 닫힌 뒤 포커스가 창 밖으로 가도 닫히게)
    const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('[data-ask]') && document.body.lastElementChild === back) close(false); };
    const close = (v) => { document.removeEventListener('keydown', onKey); back.remove(); document.body.classList.remove('no-scroll'); opener?.focus?.(); resolve(v); };
    $('[data-x]', back).addEventListener('click', () => close(false));
    document.addEventListener('keydown', onKey);
    let busy = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const err = $('[data-err]', form), btn = $('[data-save]', form);
      err.hidden = true; busy = true; btn.disabled = true;
      let msg = '';
      try { msg = await onSubmit(form); } catch (x) { msg = x.message?.match(/[가-힣]/) ? x.message : '저장하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.'; console.error(x); }
      busy = false; btn.disabled = false;
      if (msg === 'stay') { btn.focus(); return; }                          // 물어본 뒤 취소: 창을 그대로 둬요
      if (msg) { err.textContent = msg; err.hidden = false; return; }
      close(true);
    });
    onReady?.(form);
    (form.querySelector('input:not([type=hidden]), select, textarea') || form.querySelector('[data-save]')).focus();
  });
}
