/* 주간 교육활동 계획: 주간계획 문서에 들어갈 내용을 문서 표 모양으로 보여 줘요.
   - 월/일 | 주요 교육 활동 | 근무상황. 공휴일은 *줄. 날짜마다 문서 반영 상태.
   - 문서에서 바뀐 것(docChanges): 편집 권한자는 일정으로 넣기·일정 열기 → 반영 끝 / 무시 */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const [S, U, store, A, FORM, DS] = await Promise.all([
  import(`./schema.js?v=${V}`), import(`./ui.js?v=${V}`), import(`./store.js?v=${V}`),
  import(`./auth.js?v=${V}`), import(`./form.js?v=${V}`), import(`./docsync.js?v=${V}`)
]);
const { $, esc } = U;
const mem = { monday: null };

/* 문서 줄 → 일정 입력 미리 채우기 */
function draftFrom(ch, line) {
  const placeOf = (name) => {
    const room = store.state.rooms.find(r => r.name === name);
    return room ? { type: 'room', roomId: room.id } : /^(\d학년 )?교실$/.test(name) ? { type: 'classroom' } : name ? { type: 'text', text: name } : { type: 'none' };
  };
  const sync = { weekly: ch.docKind === 'weekly', monthly: ch.docKind === 'monthly' };
  if (ch.field === 'duty') {
    const d = S.parseDocDuty(line);
    const st = store.state.staff.find(s => d.names.includes(s.name));
    return { kind: 'duty', date: ch.date, time: d.time, place: placeOf(d.place), dutyType: '출장', dutyStaffId: st?.id || null, dutyStaffName: st?.name || '', memo: d.names.length > 1 ? d.names.join(', ') : '', docSync: sync };
  }
  const p = S.parseDocLine(line, store.settingsOrDefault());
  return { kind: 'event', date: ch.date, title: p.title, time: p.time, place: placeOf(p.place), target: p.target, docSync: sync };
}

function stateOf(list) {
  const on = list.filter(e => e.kind !== 'holiday' && (e.docSync?.weekly));
  if (!on.length) return '';
  if (on.some(e => e.docState?.weekly === 'error')) return '<span class="ds ds-err">반영 실패</span>';
  if (on.every(e => e.docState?.weekly === 'done')) return '<span class="ds ds-ok">반영됨</span>';
  return '<span class="ds">반영 예정</span>';
}

export function mount(el) {
  const today = U.todayYmd();
  if (!mem.monday) mem.monday = S.mondayOf(today);
  let events = null, changes = [], docs = null, unEv = null, spans = {};
  /* 여러 날 일정의 기간 (문서에는 첫날 칸에만 써요) */
  const loadSpans = () => {
    const gids = [...new Set((events || []).map(e => e.groupId).filter(Boolean))];
    if (!gids.length) return;
    DS.groupSpans(gids).then(s => { spans = s; draw(); }).catch(e => console.error(e));
  };
  el.innerHTML = `
  <header class="cal-head">
    <h1 class="page-title">주간 교육활동 계획</h1>
    <div class="cal-nav">
      <button type="button" class="btn btn-sm" data-today>이번 주</button>
      <button type="button" class="icon-btn" data-nav="-1" aria-label="이전 주">${U.svg(U.ICON.prev, 20)}</button>
      <span class="cal-title small" data-title aria-live="polite"></span>
      <button type="button" class="icon-btn" data-nav="1" aria-label="다음 주">${U.svg(U.ICON.next, 20)}</button>
    </div>
    <button type="button" class="btn btn-sm print-btn" data-print="portrait" aria-label="인쇄">인쇄</button>
  </header>
  <div class="wp">
    <section class="card wp-doc" aria-labelledby="wpT">
      <div class="sec-head"><h2 id="wpT" data-head></h2><span data-link></span></div>
      <div class="tbl-wrap"><table class="tbl wp-tbl"><thead><tr><th scope="col">월/일</th><th scope="col">주요 교육 활동</th><th scope="col">근무상황</th></tr></thead><tbody data-rows></tbody></table></div>
      <p class="hint">일정에서 "주간계획"을 체크한 것만 들어가요. 문서에 사람이 직접 넣은 줄은 문서에만 있어요.</p>
    </section>
    <section class="card wp-chg" aria-labelledby="wpC"><h2 id="wpC">문서에서 바뀐 것</h2><div data-chg aria-live="polite"></div></section>
  </div>`;

  const watch = () => { unEv?.(); events = null; draw(); unEv = store.watchEvents(mem.monday, S.addDays(mem.monday, 4), (l) => { events = l || []; draw(); loadSpans(); }); };
  const unCh = DS.watchChanges((l) => { changes = l; drawChanges(); });
  import(`./admin-data.js?v=${V}`).then(AD => { el._unDocs = AD.watchDocs((d) => { docs = d; draw(); }); });

  function draw() {
    const st = store.settingsOrDefault();
    $('[data-title]', el).textContent = S.rangeLabel(mem.monday);
    $('[data-head]', el).textContent = S.monthWeekLabel(mem.monday);
    const m = +S.monthWeekLabel(mem.monday).match(/^(\d+)월/)?.[1];
    const id = docs?.weeklyDocIds?.[m];
    $('[data-link]', el).innerHTML = id ? `<a class="btn btn-sm" href="${esc(S.docUrl(id))}" target="_blank" rel="noopener">${m}월 주간계획 문서 열기</a>` : '<span class="muted small">문서 연결 전</span>';
    if (events === null) { $('[data-rows]', el).innerHTML = '<tr><td colspan="3" class="muted">불러오는 중이에요…</td></tr>'; return; }
    $('[data-rows]', el).innerHTML = [0, 1, 2, 3, 4].map(i => {
      const d = S.addDays(mem.monday, i);
      const list = events.filter(e => e.date === d);
      const l = S.docDayLines(list, st, store.state.rooms, spans);
      const hol = l.holidays.map(h => `<div class="hol">*${esc(h)}</div>`).join('');
      const lines = (a) => a.map(x => `<div class="${/^\s*-/.test(x) ? 'sub' : ''}">${esc(x)}</div>`).join('');
      return `<tr class="${d === today ? 'today' : ''}"><th scope="row">${esc(S.docDateLabel(d))}<div>${stateOf(list)}</div></th>
        <td>${(hol + lines(l.weekly.act)) || '<span class="muted">-</span>'}</td><td>${lines(l.weekly.duty)}</td></tr>`;
    }).join('');
  }

  function drawChanges() {
    const user = A.getUser();
    const can = S.can(user, 'holiday.edit');
    const box = $('[data-chg]', el);
    if (!changes.length) { box.innerHTML = '<p class="muted">새로 바뀐 것이 없어요. 앱스 스크립트가 10분마다 문서를 읽어요.</p>'; return; }
    box.innerHTML = (can ? '' : '<p class="hint">편집 권한자가 확인하고 반영해요.</p>') + changes.map(ch => {
      const { added, removed } = S.docLineDiff(ch.appLines, ch.docLines, ch.holidays || []);
      const row = (x, kind) => `<li class="chg-${kind}"><span>${kind === 'add' ? '+' : '−'} ${esc(x)}</span>
        ${can && kind === 'add' && ch.field !== 'owner' ? `<button type="button" class="link-btn strong" data-take="${esc(x)}">일정으로 넣기</button>` : ''}
        ${can && kind === 'del' && ch.field !== 'owner' ? `<button type="button" class="link-btn strong" data-find="${esc(x)}">일정 열기</button>` : ''}</li>`;
      return `<article class="chg" data-ch="${esc(ch.id)}">
        <div class="chg-head"><b>${esc(S.docDateLabel(ch.date))}</b> <span class="muted small">${esc(S.DOC_FIELD_LABEL[`${ch.docKind}.${ch.field}`] || '')}</span>
          <a href="#calendar" data-go="${esc(ch.date)}" class="small">달력</a></div>
        <ul class="chg-lines">${added.map(x => row(x, 'add')).join('')}${removed.map(x => row(x, 'del')).join('')}${!added.length && !removed.length ? '<li class="muted">줄 순서·띄어쓰기만 바뀌었어요</li>' : ''}</ul>
        ${can ? `<div class="btn-row"><button type="button" class="btn btn-sm btn-primary" data-done>반영 끝</button><button type="button" class="btn btn-sm" data-ignore>무시</button></div>` : ''}
      </article>`;
    }).join('');
  }

  el.addEventListener('click', async (e) => {
    const t = e.target;
    const nav = t.closest('[data-nav]');
    if (nav) { mem.monday = S.addDays(mem.monday, 7 * +nav.dataset.nav); watch(); return; }
    if (t.closest('[data-today]')) { mem.monday = S.mondayOf(today); watch(); return; }
    const card = t.closest('[data-ch]');
    if (!card) return;
    const ch = changes.find(c => c.id === card.dataset.ch);
    if (!ch) return;
    const go = t.closest('[data-go]');
    if (go) { e.preventDefault(); mem.monday = S.mondayOf(ch.date); watch(); el.scrollIntoView({ behavior: 'smooth' }); return; }
    const add = t.closest('[data-take]');
    if (add) { await FORM.openEventForm({ draft: draftFrom(ch, add.dataset.take) }); return; }
    const find = t.closest('[data-find]');
    if (find) {
      const list = await DS.eventsOn(ch.date);
      const st = store.settingsOrDefault();
      const n = (s) => String(s).replace(/\s+/g, '');
      const spansNow = await DS.groupSpans(list.map(x => x.groupId));
      const ev = list.find(x => { const l = S.docDayLines([x], st, store.state.rooms, spansNow); return [...S.docItems(l.weekly.act), ...l.weekly.duty, ...l.monthly.event].some(y => n(y) === n(find.dataset.find)); })
        || list.find(x => x.kind === 'duty' && S.parseDocDuty(find.dataset.find).names.includes(x.dutyStaffName));
      if (ev) await FORM.openEventForm({ event: ev });
      else U.toast('그 줄에 맞는 일정을 찾지 못했어요. 이미 고쳤거나 지웠을 수 있어요.');
      return;
    }
    const done = t.closest('[data-done]'), ign = t.closest('[data-ignore]');
    if (done || ign) {
      if (done && !(await U.ask('반영을 끝낼까요?', '문서의 그 칸을 앱 내용으로 다시 써요. 일정으로 넣지 않은 줄은 문서에서 지워져요.', [{ label: '돌아가기', value: false }, { label: '반영 끝', value: true, kind: 'primary' }]))) return;
      const btn = done || ign; btn.disabled = true;
      try {
        await DS.resolveChange(ch, done ? 'applied' : 'ignored', A.getUser());
        U.toast(done ? '반영을 끝냈어요. 그 칸을 앱 내용으로 다시 써요.' : '무시했어요.');
      } catch (x) { btn.disabled = false; U.toast('저장하지 못했어요. 인터넷 연결을 확인해 주세요.'); }
    }
  });

  watch();
  drawChanges();
  return () => { unEv?.(); unCh(); el._unDocs?.(); };
}
