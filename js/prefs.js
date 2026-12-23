/* 화면 설정 (v18): 글자 크기, 휴대폰 아래 메뉴 세 칸, 앱을 열면 처음 나올 화면
   - 이 기기에만 기억해요(localStorage 'bonggang-view'). 다른 선생님·다른 기기 화면은 바뀌지 않아요.
   - 글자 크기는 css의 --fs 배율이에요. index.html이 화면을 그리기 전에 먼저 넣어서 깜빡이지 않아요. */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const U = await import(`./ui.js?v=${V}`);
const { $, $$, esc } = U;

const KEY = 'bonggang-view';
export const SIZES = [['1', '보통'], ['1.15', '크게'], ['1.3', '아주 크게']];
const DEFAULT_TABS = ['week', 'weekly', 'duty'];

function read() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
/* picks: 아래 메뉴에 둘 수 있는 화면 id 목록 (app.js ROUTES의 short가 있는 것) */
export function get(picks) {
  const p = read();
  const saved = Array.isArray(p.tabs) ? [...new Set(p.tabs)].filter(id => picks.includes(id)) : [];
  const tabs = saved.length === 3 ? saved : DEFAULT_TABS;
  return { fs: SIZES.some(([v]) => v === p.fs) ? p.fs : '1', tabs, first: picks.includes(p.first) ? p.first : 'home' };
}
function save(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); return true; } catch (e) { return false; } }
export function applySize(fs) { document.documentElement.style.setProperty('--fs', fs); }

/* 화면 설정 창. options: [[id, 이름]], phone: 휴대폰 틀이면 아래 메뉴도 고를 수 있어요. 누르면 바로 바뀌어요 */
export function openPrefs({ options, phone, onChange }) {
  const picks = options.map(o => o[0]);
  const opener = document.activeElement;
  let p = get(picks);
  const back = document.createElement('div');
  back.className = 'sheet-back';
  const btn = (kind, v, label, on) => `<button type="button" class="chip pf" data-pf="${kind}" data-v="${v}" aria-pressed="${on}">${esc(label)}</button>`;
  const firsts = () => [['home', '홈'], ...options.filter(([id]) => phone || id !== 'week')];
  const body = () => `
    <fieldset class="fs"><legend>글자 크기</legend><div class="pf-row">${SIZES.map(([v, l]) => btn('fs', v, l, p.fs === v)).join('')}</div></fieldset>
    ${phone ? `<fieldset class="fs"><legend>아래 메뉴에 둘 것 (세 개)</legend><div class="pf-row">${options.map(([id, l]) => btn('tab', id, l, p.tabs.includes(id))).join('')}</div>
      <p class="hint">새로 누르면 가장 먼저 고른 것이 빠져요. 빠진 화면은 더보기에 있어요.</p></fieldset>` : ''}
    <fieldset class="fs"><legend>앱을 열면 처음 나올 화면</legend><div class="pf-row">${firsts().map(([id, l]) => btn('first', id, l, p.first === id)).join('')}</div></fieldset>
    <p class="hint">누르면 바로 바뀌고 이 기기에만 기억해요.</p>`;
  back.innerHTML = `<div class="sheet sheet-sm" role="dialog" aria-modal="true" aria-labelledby="pfT">
    <div class="sheet-head"><span style="width:56px"></span><h2 id="pfT">화면 설정</h2><button type="button" class="link-btn strong" data-close>닫기</button></div>
    <div class="sheet-body" data-body>${body()}</div></div>`;
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  function close() { document.removeEventListener('keydown', onKey); back.remove(); document.body.classList.remove('no-scroll'); if (opener?.isConnected) opener.focus(); }
  back.addEventListener('click', (e) => {
    if (e.target === back || e.target.closest('[data-close]')) { close(); return; }
    const b = e.target.closest('[data-pf]');
    if (!b) return;
    const { pf, v } = b.dataset;
    if (pf === 'fs') p.fs = v;
    if (pf === 'first') p.first = v;
    if (pf === 'tab') { if (p.tabs.includes(v)) return; p.tabs = [...p.tabs.slice(1), v]; }
    if (!save(p)) U.toast('이 기기에는 설정을 기억할 수 없어요.');
    applySize(p.fs);
    $('[data-body]', back).innerHTML = body();
    $$('[data-pf]', back).find(x => x.dataset.pf === pf && x.dataset.v === v)?.focus();
    onChange?.(p, pf);
  });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(back);
  document.body.classList.add('no-scroll');
  $('[data-close]', back).focus();
}
