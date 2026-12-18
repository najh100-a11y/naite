// 나이테: 길잡이, 사건 연결, 동기화와 알림 예약
import * as S from './store.js';
import * as M from './model.js';
import * as C from './cal.js';
import * as V from './views.js';
import { initSheets, openSheet, closeSheet, isOpen, sheetAct, sheetSubmit } from './sheets.js';
import { signIn, signUp, signOut, onAuth, signedIn } from './supa.js';
import { enablePush, sendTest, queueReminders, syncReminders, pushState } from './push.js';
import { toast, ICON } from './ui.js';
import { gcalStatus, gcalConnect, gcalSync, gcalDisconnect, queueGcal, gcalOn } from './gcal.js';
import { queueICS, syncICS, createICSKey, disableICS, icsKey, icsOn, icsUrl } from './calendar.js';
import { queueWidget, syncWidget, createWidgetKey, disableWidget, loadScript, fillScript, widgetKey, widgetOn } from './widget.js';

const app = document.getElementById('app');
const tabs = document.getElementById('tabs');
const bg = document.getElementById('bg-word');
initSheets(document.getElementById('sheet-root'), () => {});

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let route = parseHash();
let lastMain = '#/today';
let showSomeday = false;
let yearSel = null;
let monthSel = C.ymd(new Date());
const yearModeKey = 'naite.yearMode';
const yearMode = () => { try { return localStorage.getItem(yearModeKey) === 'ring' ? 'ring' : 'table'; } catch (e) { return 'table'; } };
let lastGcal = '';
const drawnYears = new Set();
const sabbathOpen = new Set();

function parseHash() {
  const h = location.hash || '#/today';
  const [path, q] = h.slice(1).split('?');
  const parts = path.split('/').filter(Boolean);
  return { name: parts[0] || 'today', arg: parts[1] || null, params: new URLSearchParams(q || '') };
}

const go = (to) => { if (location.hash === to) render(); else location.hash = to; };

// ───────── 그리기 ─────────
function render() {
  const now = new Date();
  const r = route;
  let html = '';
  let seasonDate = C.today();
  if (r.name === 'today') {
    const d = r.arg || C.ymd(now);
    seasonDate = C.parse(d);
    html = V.viewToday(d, now, { sabbathOpen: sabbathOpen.has(d) });
  } else if (r.name === 'week') {
    const m = C.ymd(C.monday(r.arg ? C.parse(r.arg) : now));
    if (r.arg && m !== C.ymd(C.monday(now))) seasonDate = C.addDays(C.parse(m), 3);
    html = V.viewWeek(m, now);
  } else if (r.name === 'month') {
    const ym = /^\d{4}-\d{2}$/.test(r.arg || '') ? r.arg : C.ymd(now).slice(0, 7);
    seasonDate = C.parse(`${ym}-15`);
    html = V.viewMonth(ym, monthSel, now);
  } else if (r.name === 'year') {
    // 12월에는 다음 해 계획을 먼저 연다
    const y = Number(r.arg) || (now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear());
    const mode = yearMode();
    const draw = mode === 'ring' && !drawnYears.has(y) && !reduceMotion;
    if (mode === 'ring') drawnYears.add(y);
    html = V.viewYear(y, yearSel, now, draw, mode);
  } else if (r.name === 'inbox') {
    html = V.viewInbox(showSomeday);
  } else if (r.name === 'settings') {
    html = V.viewSettings(S.syncState);
    if (signedIn()) gcalStatus().then((st) => { if (st && route.name === 'settings' && JSON.stringify(st) !== lastGcal) { lastGcal = JSON.stringify(st); render(); } }).catch(() => {});
  } else { go('#/today'); return; }

  // 입력 중이던 칸을 지킨다
  const ae = document.activeElement;
  const keep = ae && app.contains(ae) && ae.dataset.key ? { key: ae.dataset.key, value: ae.value, s: ae.selectionStart, e: ae.selectionEnd } : null;
  app.innerHTML = html;
  if (keep) {
    const el = app.querySelector(`[data-key="${keep.key}"]`);
    if (el) { el.value = keep.value; el.focus({ preventScroll: true }); try { el.setSelectionRange(keep.s, keep.e); } catch (e) { /* 날짜 칸 */ } }
  }

  const lit = C.liturgy(seasonDate);
  document.documentElement.dataset.season = lit.color;
  bg.textContent = r.name === 'settings' ? '' : r.name === 'year' ? '나이테' : r.name === 'month' ? (lit.word || C.seasonOf(seasonDate)?.word || '') : C.dayWord(seasonDate);
  tabs.querySelectorAll('.tab').forEach((t) => {
    const on = t.dataset.tab === r.name;
    t.classList.toggle('on', on);
    if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  });
  tabs.hidden = r.name === 'settings';
}

function onRoute() {
  const prev = route;
  route = parseHash();
  if (route.name !== 'settings') lastMain = location.hash.split('?')[0] || '#/today';
  if (prev.name !== route.name || prev.arg !== route.arg) {
    yearSel = route.name === 'year' && prev.name === 'year' ? yearSel : null;
    // 달을 옮기면 고른 날을 비우고, 이번 달이면 오늘을 고른다
    if (route.name === 'month') { const td = C.ymd(new Date()); monthSel = !route.arg || route.arg === td.slice(0, 7) ? td : null; }
    window.scrollTo(0, 0);
  }
  if (isOpen()) closeSheet();
  render();
  // 알림에서 들어온 경우
  const p = route.params;
  if (p.get('gcal')) {
    const ok = p.get('gcal') === 'ok';
    history.replaceState(null, '', '#/settings'); route = parseHash();
    toast(ok ? '구글 캘린더와 연결했습니다' : (p.get('m') || '연결하지 못했습니다'));
    gcalStatus(true).then(() => { render(); if (ok) S.sync().catch(() => {}); }).catch(() => {});
    render();
    return;
  }
  if (p.get('close') === '1') { history.replaceState(null, '', '#/today'); route = parseHash(); render(); openSheet('close', { date: C.ymd(new Date()) }); }
  else if (p.get('preview') === '1') { history.replaceState(null, '', '#/week'); route = parseHash(); render(); openSheet('weekly', { week: C.ymd(C.monday(new Date())) }); }
}

// ───────── 누름 ─────────
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  if (act.startsWith('s-')) { e.preventDefault(); sheetAct(act, el); return; }
  switch (act) {
    case 'go': e.preventDefault(); go(el.dataset.to); break;
    case 'back': go(lastMain); break;
    case 'toggle': M.toggleDone(el.dataset.id); break;
    case 'edit': openSheet('item', { id: el.dataset.id }); break;
    case 'sheet': {
      const { type, ...ctx } = el.dataset;
      delete ctx.act;
      openSheet(type, ctx);
      break;
    }
    case 'fab': {
      const ctx = {};
      if (route.name === 'today') ctx.date = route.arg || C.ymd(new Date());
      else if (route.name === 'week') ctx.where = 'week';
      else if (route.name === 'month' && monthSel) ctx.date = monthSel;
      else if (route.name === 'inbox' || route.name === 'year') ctx.where = 'inbox';
      openSheet('quick', ctx);
      break;
    }
    case 'rhythm': openSheet('rhythm', { id: el.dataset.id || '' }); break;
    case 'show-sabbath': sabbathOpen.add(el.dataset.date); render(); break;
    case 'dismiss': {
      const st = S.settings();
      S.saveSettings({ ...st, dismissed: { ...(st.dismissed || {}), [el.dataset.key]: true } });
      break;
    }
    case 'ysel': {
      const k = { kind: el.dataset.kind, id: el.dataset.id, end: el.dataset.end, key: el.dataset.key };
      yearSel = yearSel && yearSel.kind === k.kind && yearSel.id === k.id ? null : k;
      render();
      if (yearSel) app.querySelector('.detail')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
      break;
    }
    case 'toggle-someday': showSomeday = !showSomeday; render(); break;
    case 'msel': {
      monthSel = monthSel === el.dataset.date ? null : el.dataset.date;
      render();
      const pk = monthSel && app.querySelector('.mpeek');
      if (pk) { const top = pk.getBoundingClientRect().top; if (top > window.innerHeight - 150) window.scrollBy({ top: top - window.innerHeight + 260, behavior: reduceMotion ? 'auto' : 'smooth' }); }
      break;
    }
    case 'ymode': {
      try { localStorage.setItem(yearModeKey, el.dataset.mode); } catch (e) { /* 사생활 보호 모드 */ }
      render();
      break;
    }
    case 'enable-push': {
      el.disabled = true;
      try {
        await enablePush();
        toast('알림을 켰습니다');
      } catch (err) { toast(err.message || '알림을 켜지 못했습니다'); }
      render();
      break;
    }
    case 'test-push': {
      try { await sendTest(); toast('1분 안에 시험 알림이 옵니다'); } catch (err) { toast(err.message); }
      break;
    }
    case 'signout': await signOut(); toast('로그아웃했습니다'); render(); break;
    case 'sync-now': S.sync().then(() => toast('맞췄습니다')).catch((err) => toast(err.message)); break;
    case 'notify-toggle': {
      const st = S.settings();
      const k = el.dataset.key;
      S.saveSettings({ ...st, notify: { ...st.notify, [k]: { ...st.notify[k], on: !st.notify[k].on } } });
      break;
    }
    case 'widget-create':
    case 'widget-copy': {
      if (act === 'widget-create' && widgetKey() && !confirmReplace()) break;
      const p = (async () => {
        const key = act === 'widget-copy' && widgetKey() ? widgetKey() : await createWidgetKey();
        return fillScript(await loadScript(), key);
      })();
      const ok = await copyAsync(p);
      try {
        const t = await p;
        if (ok) toast('위젯 스크립트를 복사했습니다. Scriptable에 붙여 넣으세요');
        else openSheet('text', { title: '위젯 스크립트', lead: '자동 복사가 막혀 있습니다. 아래 칸을 길게 눌러 전체 선택한 뒤 복사하세요.', body: t });
      } catch (err) { toast(err.message || '위젯을 만들지 못했습니다'); }
      render();
      break;
    }
    case 'widget-off': await disableWidget(); toast('위젯을 껐습니다'); render(); break;
    case 'ics-create': {
      if (icsKey() && !confirmReplace('예전 구독 주소는 멈춥니다. 바꾸려면 한 번 더 누르세요')) break;
      el.disabled = true;
      try { await createICSKey(); toast('구독 주소를 만들었습니다'); } catch (err) { toast(err.message || '만들지 못했습니다'); }
      render();
      break;
    }
    case 'ics-copy': {
      const url = icsUrl();
      try { await navigator.clipboard.writeText(url); toast('구독 주소를 복사했습니다'); }
      catch (e) { openSheet('text', { title: '구독 주소', lead: '아래 칸을 길게 눌러 전체 선택한 뒤 복사하세요.', body: url }); }
      break;
    }
    case 'ics-opt': {
      const st = S.settings();
      const k = el.dataset.key;
      const cur = { church: true, rhythms: false, tasks: false, ...(st.ics || {}) };
      S.saveSettings({ ...st, ics: { ...cur, [k]: !cur[k] } });
      break;
    }
    case 'gcal-connect': {
      el.disabled = true;
      try { await gcalConnect(); } catch (err) { toast(err.message || '연결을 시작하지 못했습니다'); el.disabled = false; }
      break;
    }
    case 'gcal-sync': {
      el.disabled = true;
      try { const r = await gcalSync(); await gcalStatus(true); toast(r && r.busy ? '이미 맞추는 중입니다' : '구글 캘린더와 맞췄습니다'); }
      catch (err) { toast(err.message); }
      render();
      break;
    }
    case 'gcal-off': {
      if (!confirmReplace('연결을 끊으려면 한 번 더 누르세요. 이미 맞춘 일정은 양쪽에 남습니다')) break;
      try { await gcalDisconnect(); toast('구글 캘린더 연결을 끊었습니다'); } catch (err) { toast(err.message); }
      render();
      break;
    }
    case 'ics-off': await disableICS(); toast('캘린더 구독을 껐습니다'); render(); break;
    case 'export': {
      const blob = new Blob([S.exportAll()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `naite-backup-${C.ymd(new Date())}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      break;
    }
  }
});

document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-change]');
  if (!el) return;
  const st = S.settings();
  const kind = el.dataset.change;
  if (kind === 'notify-time') { const k = el.dataset.key; if (!el.value) return; S.saveSettings({ ...st, notify: { ...st.notify, [k]: { ...st.notify[k], time: el.value } } }); }
  else if (kind === 'weekly-dow') S.saveSettings({ ...st, notify: { ...st.notify, weekly: { ...st.notify.weekly, dow: Number(el.value) } } });
  else if (kind === 'event-lead') S.saveSettings({ ...st, notify: { ...st.notify, eventLead: el.value === '' ? '' : Number(el.value) } });
  else if (kind === 'import') {
    const f = el.files && el.files[0];
    if (!f) return;
    f.text().then((t) => { const r = S.importRecords(t); toast(`${r.added}개를 더하고 ${r.updated}개를 고쳤습니다`); }).catch((err) => toast(err.message || '읽지 못했습니다')).finally(() => { el.value = ''; });
  }
  else if (kind === 'tongdok') { const v = el.value.trim(); if (v && !/^https?:\/\//.test(v)) { toast('https://로 시작하는 주소를 넣어 주세요'); return; } S.saveSettings({ ...st, tongdokUrl: v }); toast('저장했습니다'); }
});

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const kind = form.dataset.form;
  if (kind.startsWith('s-')) { sheetSubmit(form); return; }
  if (kind === 'login') {
    const mode = e.submitter?.value || 'in';
    const email = form.email.value.trim(), pw = form.password.value;
    form.querySelectorAll('button').forEach((b) => (b.disabled = true));
    try {
      if (mode === 'up') {
        const r = await signUp(email, pw);
        if (r && r.needsConfirm) { toast('확인 메일을 보냈습니다. 메일의 링크를 누른 뒤 로그인하세요'); form.querySelectorAll('button').forEach((b) => (b.disabled = false)); return; }
      } else await signIn(email, pw);
      toast('로그인했습니다');
      await S.sync().catch(() => {});
    } catch (err) { toast(err.message); form.querySelectorAll('button').forEach((b) => (b.disabled = false)); }
    return;
  }
  const input = form.querySelector('input[name="title"]');
  const title = input.value.trim();
  if (!title) return;
  input.value = '';
  const fd = form.dataset;
  const add = {
    'pin-day': () => M.newItem({ title, date: fd.date, pin: 'day' }),
    loose: () => M.newItem({ title, date: fd.date }),
    evening: () => M.newItem({ title, date: fd.date, evening: true }),
    'pin-week': () => M.newItem({ title, week: fd.week, pin: 'week' }),
    'week-list': () => M.newItem({ title, week: fd.week }),
    inbox: () => M.newItem({ title }),
  }[kind];
  add?.();
});

// 클립보드: 비동기로 만든 글을 누른 순간의 권한으로 복사한다(Safari는 ClipboardItem에 약속을 받는다)
async function copyAsync(p) {
  try {
    if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': p.then((t) => new Blob([t], { type: 'text/plain' })) })]);
      return true;
    }
    const t = await p;
    await navigator.clipboard.writeText(t);
    return true;
  } catch (e) { return false; }
}
// 열쇠를 바꾸면 예전 위젯이 멈춘다는 것을 한 번 묻는다(시트 대신 기본 확인창은 쓰지 않는다)
let replaceArmed = 0;
function confirmReplace(msg = '예전 위젯 스크립트는 멈춥니다. 바꾸려면 한 번 더 누르세요') {
  if (Date.now() - replaceArmed < 5000) return true;
  replaceArmed = Date.now();
  toast(msg);
  return false;
}

// 시트 밖 Esc
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen()) closeSheet(); });

// ───────── 시작 ─────────
tabs.querySelector('.fab').innerHTML = ICON.plus;
S.seedIfEmpty();
S.subscribe(() => { render(); queueReminders(); queueWidget(); queueICS(); });
S.onLocalEdit(() => queueGcal());
onAuth(() => { render(); if (signedIn()) { S.sync().catch(() => {}); queueReminders(1000); queueWidget(2000); queueICS(3000); } });
window.addEventListener('hashchange', onRoute);
onRoute();

if (signedIn()) S.sync().catch(() => {}).finally(() => { queueReminders(1500); if (widgetOn()) syncWidget().catch(() => {}); if (icsOn()) syncICS().catch(() => {}); gcalStatus().then(() => { if (gcalOn()) queueGcal(500); }).catch(() => {}); });

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  render();
  if (signedIn()) S.sync().catch(() => {}).finally(() => { if (pushState() === 'on') syncReminders(); if (widgetOn()) syncWidget().catch(() => {}); if (icsOn()) syncICS().catch(() => {}); if (gcalOn()) queueGcal(500); });
});

// 지금 선과 날짜 바뀜
setInterval(() => {
  if (document.visibilityState === 'visible' && signedIn()) S.sync().catch(() => {});
  if (isOpen() || document.visibilityState !== 'visible') return;
  const ae = document.activeElement;
  if (ae && app.contains(ae) && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) return;
  if (route.name === 'today' || route.name === 'week' || route.name === 'month') render();
}, 60000);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('sw', err));
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.type === 'open' && e.data.url) { const h = e.data.url.split('#')[1]; if (h) location.hash = '#' + h; } });
}
