/* 화면 공용 도우미: 글자 이스케이프, 알림, 확인 창, 아이콘, 색 */
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const svg = (p, size = 22) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
export const ICON = {
  일정: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  주간계획: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  근무상황: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  더보기: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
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
