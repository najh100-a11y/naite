// 캘린더 구독(iCalendar): 나이테의 일정을 구글 캘린더나 아이폰 캘린더가 구독할 수 있게 올려 둔다(한쪽 방향)
import * as S from './store.js';
import * as M from './model.js';
import * as C from './cal.js';
import { CHURCH } from './data.js';
import { rest, signedIn, getSession, SUPA_URL } from './supa.js';

const KEY = 'naite.icsKey';
const HASH = 'naite.icsHash';
const { ymd, parse, addDays } = C;

const keysRec = () => { const k = S.get('keys'); if (!k) return {}; const { id, ...rest } = k; return rest; };
export const icsKey = () => keysRec().ics || localStorage.getItem(KEY);
export const icsOn = () => signedIn() && !!icsKey();
export const icsUrl = (k = icsKey()) => (k ? `${SUPA_URL}/functions/v1/planner-ics?key=${k}` : '');
export const icsOptions = () => ({ church: true, rhythms: false, tasks: false, ...(S.settings().ics || {}) });

async function sha256hex(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const newKey = () => [...crypto.getRandomValues(new Uint8Array(24))].map((x) => x.toString(16).padStart(2, '0')).join('');

// ───────── iCalendar 글 만들기 ─────────
const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const dt = (d, hm) => `${d.replace(/-/g, '')}T${hm.replace(':', '')}00`;
const dateOnly = (d) => d.replace(/-/g, '');
function utcStamp(t = new Date()) { return t.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
function strHash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }

// 한 줄은 75바이트를 넘지 않게 접는다(RFC 5545). 한글이 잘리지 않도록 글자 단위로 센다
function fold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = '', bytes = 0, limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > limit) { out.push(cur); cur = ' '; bytes = 1; limit = 75; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}

function vevent(lines, ev) {
  lines.push('BEGIN:VEVENT', `UID:${ev.uid}@naite`, `DTSTAMP:${ev.stamp}`);
  if (ev.allDay) { lines.push(`DTSTART;VALUE=DATE:${dateOnly(ev.date)}`, `DTEND;VALUE=DATE:${dateOnly(ev.endDate || ymd(addDays(parse(ev.date), 1)))}`); }
  else { lines.push(`DTSTART;TZID=Asia/Seoul:${dt(ev.date, ev.start)}`, `DTEND;TZID=Asia/Seoul:${dt(ev.endDay || ev.date, ev.end)}`); }
  lines.push(`SUMMARY:${esc(ev.title)}`);
  if (ev.place) lines.push(`LOCATION:${esc(ev.place)}`);
  if (ev.note) lines.push(`DESCRIPTION:${esc(ev.note)}`);
  if (ev.transparent) lines.push('TRANSP:TRANSPARENT');
  if (ev.status) lines.push(`STATUS:${ev.status}`);
  lines.push('END:VEVENT');
}

function endOf(start, mins) {
  const total = C.toMin(start) + mins;
  return total >= 24 * 60 ? { end: '23:59', next: false } : { end: C.fromMin(total), next: false };
}

export function buildICS(now = new Date(), opt = icsOptions()) {
  const stamp = utcStamp(now);
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//naite//planner//KO', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:나이테', 'X-WR-TIMEZONE:Asia/Seoul', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
    'BEGIN:VTIMEZONE', 'TZID:Asia/Seoul', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0900', 'TZOFFSETTO:+0900', 'TZNAME:KST', 'END:STANDARD', 'END:VTIMEZONE'];
  const t0 = addDays(C.today(), -30);
  const days = 30 + 400;
  for (let k = 0; k < days; k++) {
    const D = addDays(t0, k), d = ymd(D);
    for (const i of M.itemsOn(d)) {
      const isEvent = i.type === 'event';
      if (!isEvent && !(opt.tasks || i.start)) continue;
      const base = { uid: `${M.masterId(i.id)}-${d}`, stamp, date: d, title: isEvent ? i.title : `${i.done ? '끝냄: ' : ''}${i.title}`, place: i.place, note: [i.note, i.repeat ? M.repeatText(i) : ''].filter(Boolean).join('\n') };
      if (i.start) {
        const mins = i.end && i.end > i.start ? C.toMin(i.end) - C.toMin(i.start) : (i.dur || (isEvent ? 60 : 30));
        vevent(L, { ...base, start: i.start, end: i.end && i.end > i.start ? i.end : endOf(i.start, mins).end, transparent: !isEvent });
      } else vevent(L, { ...base, allDay: true, transparent: true });
    }
    if (opt.rhythms) {
      for (const r of M.rhythmsOn(d)) {
        if (!r.start) continue;
        vevent(L, { uid: `${r.id}-${d}`, stamp, date: d, title: r.title, start: r.start, end: endOf(r.start, r.dur || 30).end, note: r.note, transparent: true });
      }
    }
    if (opt.church) {
      if (C.dow(D) === C.LORDS_DAY) {
        const s = M.sermonFor(d);
        if (s && (s.text || s.title || s.focus || s.series)) {
          const title = s.text ? `설교 ${s.text}${s.title ? ` 「${s.title}」` : ''}` : (s.title ? `설교 「${s.title}」` : s.series || '설교');
          const note = [s.text ? s.series : '', !s.title && s.focus ? s.focus : ''].filter(Boolean).join('\n');
          vevent(L, { uid: `sermon-${d}`, stamp, date: d, allDay: true, title, note, transparent: true });
        }
      }
    }
  }
  if (opt.church) {
    const from = ymd(t0), to = ymd(addDays(t0, days));
    for (const e of CHURCH) {
      const end = e.end || e.date;
      if (end < from || e.date > to) continue;
      vevent(L, { uid: `church-${e.date}-${strHash(e.title)}`, stamp, date: e.date, endDate: ymd(addDays(parse(end), 1)), allDay: true, title: e.title, note: e.note, transparent: true });
    }
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

// ───────── 올리기 ─────────
let timer = null;
export function queueICS(delay = 8000) {
  if (!icsOn()) return;
  clearTimeout(timer);
  timer = setTimeout(() => { syncICS().catch((e) => console.warn('ics', e)); }, delay);
}

export async function syncICS(force = false) {
  if (!icsOn()) return;
  const ics = buildICS();
  const h = strHash(ics.replace(/DTSTAMP:\d{8}T\d{6}Z/g, '')) + new Date().toDateString();
  if (!force && localStorage.getItem(HASH) === h) return;
  const uid = getSession()?.user?.id;
  if (!uid) return;
  await rest(`planner_ics?user_id=eq.${uid}`, { method: 'PATCH', body: { ics, updated_at: new Date().toISOString() }, prefer: 'return=minimal' });
  localStorage.setItem(HASH, h);
}

export async function createICSKey() {
  if (!signedIn()) throw new Error('먼저 로그인해 주세요.');
  const key = newKey();
  const key_hash = await sha256hex(key);
  await rest('planner_ics?on_conflict=user_id', {
    method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
    body: [{ key_hash, ics: buildICS(), updated_at: new Date().toISOString() }],
  });
  localStorage.setItem(KEY, key);
  localStorage.removeItem(HASH);
  S.put('keys', { ...keysRec(), ics: key }, 'keys');
  return key;
}

export async function disableICS() {
  const uid = getSession()?.user?.id;
  if (uid) await rest(`planner_ics?user_id=eq.${uid}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {});
  localStorage.removeItem(KEY);
  localStorage.removeItem(HASH);
  S.put('keys', { ...keysRec(), ics: null }, 'keys');
}
