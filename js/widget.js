// 아이폰 위젯(Scriptable)용 요약: 앞으로 8일 치를 서버에 올려 두면 위젯이 열쇠로 읽어 간다
import * as S from './store.js';
import * as M from './model.js';
import * as C from './cal.js';
import { rest, signedIn, getSession, SUPA_URL, SUPA_KEY } from './supa.js';

const KEY = 'naite.widgetKey';
const HASH = 'naite.widgetHash';
const { ymd, addDays, dow, monday, SABBATH, LORDS_DAY } = C;

const keysRec = () => { const k = S.get('keys'); if (!k) return {}; const { id, ...rest } = k; return rest; };
export const widgetKey = () => keysRec().widget || localStorage.getItem(KEY);
export const widgetOn = () => signedIn() && !!widgetKey();

async function sha256hex(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newKey() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function payload(now = new Date()) {
  const days = [];
  const t0 = C.today();
  for (let k = 0; k < 8; k++) {
    const D = addDays(t0, k), d = ymd(D), w = dow(D);
    const lit = C.liturgy(D);
    const sw = M.sermonWeek(d);
    const timed = [
      ...M.timedOn(d).map((i) => ({ s: i.start, e: i.end || null, t: i.title, done: !!i.done, ev: i.type === 'event' })),
      ...M.rhythmsOn(d).filter((r) => r.start).map((r) => ({ s: r.start, e: C.fromMin(C.toMin(r.start) + (r.dur || 30)), t: r.title, rh: true })),
    ].sort((a, b) => a.s.localeCompare(b.s));
    days.push({
      date: d,
      title: C.fmtDate(D, false),
      dow: C.DOW_LONG[w],
      lit: lit.label,
      color: lit.color,
      word: C.dayWord(D),
      sabbath: w === SABBATH,
      lordsDay: w === LORDS_DAY,
      holiday: C.holidayOf(d),
      church: C.churchOn(d).filter((e) => e.date === d).map((e) => e.title),
      allDay: M.untimedEvents(d).map((i) => i.title),
      pins: M.dayPins(d).map((i) => ({ t: i.title, done: !!i.done })),
      timed,
      left: M.loose(d).filter((i) => !i.done).length + M.dayPins(d).filter((i) => !i.done).length,
      sermon: sw ? {
        sunday: sw.sunday, text: sw.sermon.text || '', title: sw.sermon.title || sw.sermon.focus || '',
        done: sw.done, total: sw.total, today: sw.todays.filter((s) => !sw.sermon.stages[s.key]).map((s) => s.name),
      } : null,
      week: M.weekPins(ymd(monday(D))).map((i) => ({ t: i.title, done: !!i.done })),
    });
  }
  return { v: 1, made: now.toISOString(), days };
}

function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); }

let timer = null;
export function queueWidget(delay = 5000) {
  if (!widgetOn()) return;
  clearTimeout(timer);
  timer = setTimeout(() => { syncWidget().catch((e) => console.warn('widget', e)); }, delay);
}

export async function syncWidget(force = false) {
  if (!widgetOn()) return;
  const p = payload();
  const { made, ...body } = p;
  const h = hash(JSON.stringify(body)) + new Date().toDateString();
  if (!force && localStorage.getItem(HASH) === h) return;
  const uid = getSession()?.user?.id;
  if (!uid) return;
  await rest(`planner_widget?user_id=eq.${uid}`, { method: 'PATCH', body: { payload: p, updated_at: new Date().toISOString() }, prefer: 'return=minimal' });
  localStorage.setItem(HASH, h);
}

// 새 열쇠를 만든다: 예전 열쇠는 더 이상 통하지 않는다
export async function createWidgetKey() {
  if (!signedIn()) throw new Error('먼저 로그인해 주세요.');
  const key = newKey();
  const key_hash = await sha256hex(key);
  await rest('planner_widget?on_conflict=user_id', {
    method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
    body: [{ key_hash, payload: payload(), updated_at: new Date().toISOString() }],
  });
  localStorage.setItem(KEY, key);
  localStorage.removeItem(HASH);
  S.put('keys', { ...keysRec(), widget: key }, 'keys');
  return key;
}

export async function disableWidget() {
  const uid = getSession()?.user?.id;
  if (uid) await rest(`planner_widget?user_id=eq.${uid}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {});
  localStorage.removeItem(KEY);
  localStorage.removeItem(HASH);
  S.put('keys', { ...keysRec(), widget: null }, 'keys');
}

// 위젯 스크립트: 저장소의 widget/naite-widget.js에 열쇠와 주소를 채워 넣는다
let scriptCache = null;
export async function loadScript() {
  if (scriptCache) return scriptCache;
  const res = await fetch('./widget/naite-widget.js', { cache: 'no-cache' });
  if (!res.ok) throw new Error('위젯 스크립트를 불러오지 못했습니다.');
  scriptCache = await res.text();
  return scriptCache;
}
export function fillScript(src, key) {
  return src
    .replace("const WIDGET_KEY = '';", `const WIDGET_KEY = '${key}';`)
    .replace("const SUPA_URL = '';", `const SUPA_URL = '${SUPA_URL}';`)
    .replace("const SUPA_KEY = '';", `const SUPA_KEY = '${SUPA_KEY}';`)
    .replace("const APP_URL = '';", `const APP_URL = '${location.origin + location.pathname}#/today';`);
}
