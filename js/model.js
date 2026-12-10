// 화면이 쓰는 자료 묶음: 하루, 한 주, 설교 주간, 남은 시간, 알림 목록
import * as S from './store.js';
import { SERMONS, STAGES } from './data.js';
import { ymd, parse, addDays, dow, monday, toMin, fromMin, today, diffDays, SABBATH, LORDS_DAY, sermonSunday, DOW, DOW_LONG } from './cal.js';

export const items = (f) => S.list('item', (i) => !i.dropped && (!f || f(i)));

// 반복 일정: 시작일(date)부터 규칙에 맞는 날마다 하나씩 펼친다. 날마다의 완료는 doneDates, 뺀 날은 skip
export function repeatHits(i, d) {
  const r = i.repeat;
  if (!r || !i.date || d < i.date) return false;
  if (r.until && d > r.until) return false;
  if ((i.skip || []).includes(d)) return false;
  const D = parse(d), S0 = parse(i.date);
  if (r.freq === 'daily') return true;
  if (r.freq === 'weekly') return diffDays(D, S0) % 7 === 0;
  if (r.freq === 'monthly') {
    const last = new Date(D.getFullYear(), D.getMonth() + 1, 0).getDate();
    return D.getDate() === Math.min(S0.getDate(), last);
  }
  if (r.freq === 'monthlyNth') {
    // 그달 n째 ○요일에서 offset일 지난 날(앞달 규칙이 이달로 넘어온 경우도 본다)
    for (const back of [0, 1]) {
      const t = nthWeekday(D.getFullYear(), D.getMonth() - back, r.nth, r.wd, r.offset || 0);
      if (t && ymd(t) === d) return true;
    }
    return false;
  }
  return false;
}

// 그달 n째 ○요일(요일은 월 0 … 일 6). 그런 날이 없으면 null
export function nthWeekday(y, m, nth, wd, offset = 0) {
  const first = new Date(y, m, 1);
  const day = 1 + ((wd - dow(first) + 7) % 7) + (nth - 1) * 7;
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  if (day > last) return null;
  return addDays(new Date(first.getFullYear(), first.getMonth(), day), offset);
}
const WD_NAME = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '주일'];
const ORD_K = ['첫째', '둘째', '셋째', '넷째', '다섯째'];
export function nthRule(start) {
  const S0 = parse(start);
  return { nth: Math.ceil(S0.getDate() / 7), wd: dow(S0), offset: 0 };
}
export function nthLabel(r) {
  const base = `매달 ${ORD_K[r.nth - 1]} ${WD_NAME[r.wd]}`;
  if (!r.offset) return base;
  return `${base} 지나 ${WD_NAME[(r.wd + r.offset) % 7]}`;
}
const occurrence = (i, d) => ({ ...i, id: `${i.id}@${d}`, master: i.id, start0: i.date, date: d, done: !!(i.doneDates && i.doneDates[d]) });
export const itemsOn = (d) => items((i) => (i.repeat ? repeatHits(i, d) : i.date === d)).map((i) => (i.repeat ? occurrence(i, d) : i));
export const masterId = (id) => String(id).split('@')[0];

// 끝냄 표시: 반복 일정은 그날 것만
export function toggleDone(id) {
  const [mid, d] = String(id).split('@');
  const i = S.get(mid);
  if (!i) return;
  if (d) {
    const dd = { ...(i.doneDates || {}) };
    if (dd[d]) delete dd[d]; else dd[d] = Date.now();
    S.patch(mid, { doneDates: dd });
  } else S.patch(mid, { done: !i.done, doneAt: !i.done ? Date.now() : null });
}
export function skipOccurrence(id) {
  const [mid, d] = String(id).split('@');
  const i = S.get(mid);
  if (i && d) S.patch(mid, { skip: [...new Set([...(i.skip || []), d])].sort() });
}

// n번째 되는 날(마지막 날 계산용)
export function nthDate(start, freq, n, rule) {
  const S0 = parse(start);
  if (freq === 'daily') return ymd(addDays(S0, n - 1));
  if (freq === 'weekly') return ymd(addDays(S0, 7 * (n - 1)));
  if (freq === 'monthlyNth') {
    let k = 0;
    for (let mo = 0; mo < n + 24; mo++) {
      const t = nthWeekday(S0.getFullYear(), S0.getMonth() + mo, rule.nth, rule.wd, rule.offset || 0);
      if (t && ymd(t) >= start && ++k === n) return ymd(t);
    }
    return start;
  }
  const y = S0.getFullYear(), m = S0.getMonth() + n - 1;
  const last = new Date(y, m + 1, 0).getDate();
  return ymd(new Date(y, m, Math.min(S0.getDate(), last)));
}

export function repeatText(i) {
  const r = i.repeat;
  if (!r) return '';
  const S0 = parse(i.start0 || i.date);
  const base = r.freq === 'daily' ? '매일' : r.freq === 'weekly' ? `매주 ${DOW_LONG[dow(S0)]}` : r.freq === 'monthlyNth' ? nthLabel(r) : `매달 ${S0.getDate()}일`;
  if (r.count && i.start0 && r.freq === 'weekly') return `${base}, ${r.count}번 중 ${diffDays(parse(i.date), S0) / 7 + 1}번째`;
  if (r.count) return `${base}, ${r.count}번`;
  if (r.until) { const U = parse(r.until); return `${base}, ${U.getMonth() + 1}월 ${U.getDate()}일까지`; }
  return base;
}
export const timedOn = (d) => itemsOn(d).filter((i) => i.start).sort((a, b) => a.start.localeCompare(b.start));
export const dayPins = (d) => itemsOn(d).filter((i) => i.pin === 'day').sort(byCreated);
export const loose = (d) => itemsOn(d).filter((i) => !i.start && i.pin !== 'day' && !i.evening && i.type !== 'event').sort(byCreated);
export const evening = (d) => itemsOn(d).filter((i) => i.evening && !i.start).sort(byCreated);
export const untimedEvents = (d) => itemsOn(d).filter((i) => i.type === 'event' && !i.start);
export const weekPins = (m) => items((i) => i.pin === 'week' && i.week === m).sort(byCreated);
export const weekList = (m) => items((i) => i.week === m && !i.date && i.pin !== 'week').sort(byCreated);
export const inbox = () => items((i) => !i.date && !i.week && !i.someday && !i.done && !i.delegate).sort(byCreated);
export const someday = () => items((i) => i.someday && !i.done).sort(byCreated);
export const delegated = () => items((i) => i.delegate && !i.done).sort((a, b) => (a.delegate.check || '').localeCompare(b.delegate.check || ''));
// 리듬이 그날에 걸리는가: 매주(요일) 또는 매달(날짜, 그달에 없는 날이면 말일)
export function rhythmHits(r, d) {
  const D = parse(d);
  if (r.freq === 'monthly') {
    const last = new Date(D.getFullYear(), D.getMonth() + 1, 0).getDate();
    return D.getDate() === Math.min(Number(r.monthDay) || 1, last);
  }
  return (r.days || []).includes(dow(D));
}
export const rhythmsOn = (d) => S.list('rhythm', (r) => rhythmHits(r, d)).sort((a, b) => (a.start || '').localeCompare(b.start || ''));

function byCreated(a, b) { return (a.order ?? a.created ?? 0) - (b.order ?? b.created ?? 0); }

export function sermonFor(sunday) {
  const base = SERMONS.find((s) => s.date === sunday) || null;
  const over = S.get('sermon-' + sunday) || {};
  if (!base && !over.text && !over.title) return over.stages ? { date: sunday, series: '', text: '', focus: '', stages: over.stages } : null;
  return { date: sunday, series: '', text: '', focus: '', ...(base || {}), ...over, stages: over.stages || {} };
}

export function setStage(sunday, key, on) {
  const cur = S.get('sermon-' + sunday) || {};
  const stages = { ...(cur.stages || {}), [key]: on };
  const { id, ...rest } = cur;
  S.put('sermon', { ...rest, stages }, 'sermon-' + sunday);
}

export function saveSermonText(sunday, text, title) {
  const cur = S.get('sermon-' + sunday) || {};
  const { id, ...rest } = cur;
  S.put('sermon', { ...rest, text, title }, 'sermon-' + sunday);
}

// 오늘이 속한 설교 주간과 오늘 차례인 단계
// 설교 주간: 토요일부터 다음 주일 설교를 준비한다. 토요일 0, 주일 1, 월요일 2 … 금요일 6 순서로 센다
const SAT = 5;
const cyclePos = (w) => (w - SAT + 7) % 7;
export function sermonWeek(date) {
  const d = typeof date === 'string' ? parse(date) : date;
  const w = dow(d);
  if (w === SABBATH) return null;
  const sun = w === SAT ? ymd(addDays(d, 8)) : ymd(sermonSunday(d));
  const s = sermonFor(sun);
  if (!s) return null;
  const done = STAGES.filter((st) => s.stages[st.key]).length;
  const sunday = w === LORDS_DAY;
  const todays = sunday ? [] : STAGES.filter((st) => st.dow === w);
  const behind = sunday ? [] : STAGES.filter((st) => cyclePos(st.dow) < cyclePos(w) && !s.stages[st.key]);
  const tomorrow = w === SAT ? sermonFor(ymd(addDays(d, 1))) : null;
  return { sunday: sun, sermon: s, done, total: STAGES.length, todays, behind, tomorrow };
}

// 남은 시간과 잡아 둔 일: 07~22시 안에서 일정과 리듬을 뺀 시간
export function capacity(d, nowMin) {
  const W0 = 7 * 60, W1 = 22 * 60;
  const from = Math.max(W0, nowMin ?? 0);
  if (from >= W1) return { free: 0, planned: 0 };
  const busy = [];
  for (const i of timedOn(d)) {
    if (i.done) continue;
    const s = toMin(i.start), e = i.end ? toMin(i.end) : s + (i.dur || 60);
    busy.push([s, e]);
  }
  for (const r of rhythmsOn(d)) { const s = toMin(r.start); if (s != null) busy.push([s, s + (r.dur || 30)]); }
  busy.sort((a, b) => a[0] - b[0]);
  let free = 0, cursor = from;
  for (const [s, e] of busy) {
    const ss = Math.max(s, from), ee = Math.min(e, W1);
    if (ee <= cursor) continue;
    if (ss > cursor) free += Math.min(ss, W1) - cursor;
    cursor = Math.max(cursor, ee);
    if (cursor >= W1) break;
  }
  if (cursor < W1) free += W1 - cursor;
  const planned = itemsOn(d).filter((i) => !i.start && !i.done && i.type !== 'event').reduce((n, i) => n + (i.dur || 0), 0);
  return { free, planned };
}

// 하루를 마감한 기록
export const reviewOf = (type, d) => S.get(`review-${type}-${d}`);
export function saveReview(type, d, data) { S.put('review', { type, date: d, ...data }, `review-${type}-${d}`); }

// 순서값: 새 항목은 뒤에 붙는다
export const nextOrder = () => Date.now();

export function newItem(fields) {
  return S.put('item', { type: 'task', done: false, pin: null, created: Date.now(), ...fields });
}

// 다음 일하는 날(안식일 건너뜀)
export function nextWorkday(d) {
  let x = addDays(typeof d === 'string' ? parse(d) : d, 1);
  if (dow(x) === SABBATH) x = addDays(x, 1);
  return x;
}

// 알림 예약 목록: 오늘부터 14일
export function reminders(settings, now = new Date()) {
  const rows = [];
  const n = settings.notify;
  const at = (dstr, hm) => { const [h, m] = hm.split(':').map(Number); const x = parse(dstr); x.setHours(h, m, 0, 0); return x; };
  const push = (when, title, body, url, tag) => { if (when.getTime() > now.getTime() + 30000) rows.push({ fire_at: when.toISOString(), title, body, url, tag }); };
  const start = today();
  for (let k = 0; k < 14; k++) {
    const D = addDays(start, k), d = ymd(D), w = dow(D);
    if (w !== SABBATH) {
      const isWeekly = n.weekly.on && w === n.weekly.dow;
      if (isWeekly) push(at(d, n.weekly.time), '주간 미리보기', '지난주를 돌아보고 이번 주의 셋을 정합니다.', './#/week?preview=1', `weekly-${d}`);
      if (n.morning.on && !isWeekly && w !== LORDS_DAY) push(at(d, n.morning.time), '오늘을 열 시간', morningBody(d), './#/today', `morning-${d}`);
      if (n.evening.on) push(at(d, n.evening.time), '하루 마감', w === LORDS_DAY ? '수고하셨습니다. 오늘을 마감하면 내일은 안식일입니다.' : '오늘 한 일을 확인하고 남은 일을 정리합니다.', './#/today?close=1', `evening-${d}`);
    }
    for (const i of timedOn(d)) {
      if (i.done || i.remind == null || i.remind === '') continue;
      const lead = Number(i.remind);
      const when = new Date(at(d, i.start).getTime() - lead * 60000);
      push(when, i.title, lead ? `${lead}분 뒤 ${i.start}에 시작합니다.` : `${i.start}에 시작합니다.`, `./#/today/${d}`, `item-${i.id.slice(0, 12)}-${d}`);
    }
    for (const r of rhythmsOn(d)) {
      if (!r.remind || !r.start) continue;
      push(at(d, r.start), r.title, `${r.start}부터 ${r.dur || 30}분`, './#/today', `rhythm-${r.id.slice(0, 10)}-${d}`);
    }
  }
  return rows;
}

function morningBody(d) {
  const t = timedOn(d).filter((i) => !i.done);
  const parts = [];
  if (t.length) parts.push(`일정 ${t.length}개, ${t[0].start} ${t[0].title}부터`);
  const sw = sermonWeek(d);
  if (sw && sw.todays.length) {
    const left = sw.todays.filter((s) => !sw.sermon.stages[s.key]);
    if (left.length) parts.push(`설교는 오늘 ${left.map((s) => s.name).join(', ')} 차례`);
  }
  if (!parts.length) parts.push('오늘 붙잡을 셋을 정합니다');
  return parts.join('. ') + '.';
}

export const dowName = (d) => DOW[dow(parse(d))];
export { fromMin };
