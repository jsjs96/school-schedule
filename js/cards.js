/* 일정 카드 (달력 오른쪽 상세, 목록, 근무상황, 내가 등록한 일정에서 같이 써요) */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, U, store, EV, A, FORM] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`),
  import(`./events.js?v=${V}`), import(`./auth.js?v=${V}`), import(`./form.js?v=${V}`)
]);
const { esc } = U;

const RECENT_DAYS = 14;   // 이 기간 안에 바뀐 일정은 "변경" 띠를 보여 줘요

export function sortDay(list, settings) {
  const rank = { holiday: 0, duty: 2 };
  return [...list].sort((a, b) => (rank[a.kind] ?? 1) - (rank[b.kind] ?? 1)
    || S.startMinute(a.time, settings) - S.startMinute(b.time, settings)
    || String(a.title).localeCompare(String(b.title), 'ko'));
}

function docText(ev) {
  if (ev.kind === 'holiday') return '학사일정';
  const st = ev.docState || {};
  const part = (on, key, name) => on ? `${name} ${st[key] === 'done' ? '반영됨' : st[key] === 'error' ? '반영 실패' : '반영 예정'}` : '';
  const t = [part(ev.docSync?.weekly, 'weekly', ev.kind === 'duty' ? '주간계획 근무상황 칸' : '주간계획'), part(ev.docSync?.monthly, 'monthly', '월간계획')].filter(Boolean).join(' · ');
  return t || '문서에 넣지 않음';
}

function changedText(ev) {
  const lc = ev.lastChange;
  if (!lc?.text) return '';
  const at = lc.at?.toDate?.();
  if (at && Date.now() - at.getTime() > RECENT_DAYS * 86400000) return '';
  return `${lc.text} · ${lc.byName}${at ? ' · ' + U.whenText(lc.at) : ''}`;
}

/* showDate: 목록처럼 여러 날짜가 섞일 때 날짜도 보여 줘요 */
export function cardHtml(ev, { showDate = false } = {}) {
  const user = A.getUser();
  const settings = store.settingsOrDefault();
  const key = S.scopeKey(ev);
  const [bg, fg] = U.SCOPE_COLOR[key];
  const meta = [
    ev.kind === 'duty' ? ev.memo : '',
    S.placeLabel(ev.place, store.state.rooms),
    S.gradesLabel(ev.grades) + (ev.grades?.length ? (ev.classImpact === 'drop' ? '(수업 빠짐)' : '') : ''),
    ev.dept || '',
    ev.kind === 'holiday' ? ev.holidayType : `등록 ${ev.createdByName || ''}`
  ].filter(Boolean).join(' · ');
  const changed = changedText(ev);
  const editable = S.can(user, 'event.edit', ev);
  const canCopy = ev.kind === 'holiday' ? S.can(user, 'holiday.edit') : S.can(user, 'event.create');
  return `<article class="ev-card" data-ev="${esc(ev.id)}">
    <div class="ev-top">
      <span class="badge" style="background:${bg};color:${fg}">${S.SCOPE_KEY_LABEL[key]}</span>
      <span class="muted">${showDate ? esc(U.dayTitle(ev.date)) + ' · ' : ''}${esc(S.timeLabel(ev.time, settings))}</span>
    </div>
    <h3 class="ev-title">${ev.kind === 'holiday' ? '*' : ''}${esc(ev.title)}</h3>
    ${meta ? `<p class="ev-meta">${esc(meta)}</p>` : ''}
    ${changed ? `<p class="ev-changed">${esc(changed)}</p>` : ''}
    <p class="ev-doc">${esc(docText(ev))}</p>
    <div class="ev-actions">
      ${editable ? `<button type="button" class="btn btn-sm btn-outline-green" data-act="edit">수정</button>
        <button type="button" class="btn btn-sm btn-danger-text" data-act="delete">삭제</button>`
      : `<span class="lock">${ev.kind === 'holiday' ? '편집 권한자만 수정할 수 있어요' : '작성자와 편집 권한자만 수정할 수 있어요'}</span>`}
      ${canCopy ? '<button type="button" class="btn btn-sm btn-ghost" data-act="copy" title="같은 내용으로 새 일정 만들기">복사</button>' : ''}
      <button type="button" class="btn btn-sm btn-ghost" data-act="history" aria-expanded="false">변경 이력</button>
    </div>
    <ol class="ev-history" hidden></ol>
  </article>`;
}

/* 카드 버튼들. lookup(id) → 일정 객체 */
export function bindCards(container, lookup) {
  container.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    const card = e.target.closest('[data-ev]');
    if (!btn || !card || !container.contains(card)) return;
    const ev = lookup(card.dataset.ev);
    if (!ev) return;
    const act = btn.dataset.act;
    if (act === 'edit') {
      await FORM.openEventForm({ event: ev });
    } else if (act === 'copy') {
      await FORM.openEventForm({ draft: S.copyDraft(ev) });
    } else if (act === 'delete') {
      await confirmDelete(ev);
    } else if (act === 'history') {
      const ol = card.querySelector('.ev-history');
      const open = btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', String(open));
      ol.hidden = !open;
      if (!open) return;
      ol.innerHTML = '<li class="muted">불러오는 중…</li>';
      try {
        const list = await EV.history(ev.id);
        ol.innerHTML = list.length ? list.map(h => `<li><span class="muted">${esc(U.whenText(h.at))} · ${esc(h.byName)}</span><br>${esc(h.summary)}</li>`).join('')
          : '<li class="muted">이력이 없어요.</li>';
      } catch (x) { ol.innerHTML = '<li class="muted">이력을 불러오지 못했어요.</li>'; }
    }
  });
}

async function confirmDelete(ev) {
  const user = A.getUser();
  let n = 1;
  try { n = await EV.groupSize(ev.groupId); } catch (e) { /* 하나만 */ }
  const label = `${U.dayTitle(ev.date)} '${ev.title}'`;
  const choice = n > 1
    ? await U.ask('일정 지우기', `${esc(label)}은(는) ${n}일짜리 일정이에요.`, [
      { label: '취소', value: null }, { label: '이 날만 지우기', value: 'one', kind: 'danger' }, { label: `${n}일 모두 지우기`, value: 'all', kind: 'danger' }])
    : await U.ask('일정 지우기', `${esc(label)}을(를) 지울까요?${ev.place?.type === 'room' ? '<br>특별실 예약도 함께 지워져요.' : ''}`, [
      { label: '취소', value: null }, { label: '지우기', value: 'one', kind: 'danger' }]);
  if (!choice) return;
  try {
    const k = await EV.deleteEvent(ev.id, user, { group: choice === 'all' });
    U.toast(k > 1 ? `${k}일 일정을 지웠어요.` : '일정을 지웠어요.');
  } catch (x) {
    U.toast(x.message?.match(/[가-힣]/) ? x.message : '지우지 못했어요. 인터넷 연결을 확인해 주세요.');
  }
}
