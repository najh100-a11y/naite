// 날짜와 교회력 계산
import { SEASONS, HOLIDAYS, CHURCH, SERMONS } from './data.js';

export const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
export const dow = (d) => (d.getDay() + 6) % 7; // 월 0 … 일 6
export const monday = (d) => addDays(d, -dow(d));
export const diffDays = (a, b) => Math.round((parse(ymd(a)) - parse(ymd(b))) / 864e5);
export const today = () => parse(ymd(new Date()));
export const DOW = ['월', '화', '수', '목', '금', '토', '일'];
export const DOW_LONG = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일'];
export const ORD = ['첫째', '둘째', '셋째', '넷째', '다섯째', '여섯째', '일곱째', '여덟째', '아홉째', '열째'];

export const SABBATH = 0; // 월요일
export const LORDS_DAY = 6; // 주일

export function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day);
}

export function advent1(y) {
  const xmas = new Date(y, 11, 25);
  const back = dow(xmas) === 6 ? 7 : dow(xmas) + 1;
  return addDays(addDays(xmas, -back), -21);
}

// 절기별 색. 교회력 색은 전통마다 조금씩 다르며, 여기서는 널리 쓰는 관례를 따른다.
export const SEASON_COLOR = {
  advent: 'advent', christmas: 'gold', epiphany: 'gold', afterEpiphany: 'green',
  lent: 'lent', holyweek: 'passion', easter: 'gold', pentecost: 'fire', ordinary: 'green',
};

const ord = (n) => (n >= 1 && n <= 10 ? `${ORD[n - 1]} 주` : `${n}주`);

export function liturgy(date) {
  const t = parse(ymd(date));
  const y = t.getFullYear();
  const E = easter(y), ash = addDays(E, -46), palm = addDays(E, -7), pent = addDays(E, 49), adv = advent1(y);
  const jan6 = new Date(y, 0, 6), dec25 = new Date(y, 11, 25);
  const same = (a, b) => ymd(a) === ymd(b);
  const wk = (start) => Math.floor(diffDays(t, start) / 7) + 1;
  const make = (key, label, word, start, end) => ({ key, color: SEASON_COLOR[key], label, word, start, end });

  if (t >= dec25) return make('christmas', same(t, dec25) ? '성탄절' : '성탄절기', '성탄', dec25, new Date(y + 1, 0, 5));
  if (t >= adv) return make('advent', `대림절 ${ord(wk(adv))}`, '대림', adv, addDays(dec25, -1));
  if (t < jan6) return make('christmas', '성탄절기', '성탄', new Date(y - 1, 11, 25), new Date(y, 0, 5));
  if (same(t, jan6)) return make('epiphany', '주현절', '주현', jan6, jan6);
  if (t < ash) {
    const sun = addDays(jan6, 6 - dow(jan6) || 7);
    return make('afterEpiphany', t < sun ? '주현절 후' : `주현절 후 ${ord(wk(sun))}`, '주현', addDays(jan6, 1), addDays(ash, -1));
  }
  if (t < palm) {
    const s1 = addDays(ash, 4);
    const label = same(t, ash) ? '재의 수요일' : t < s1 ? '사순절' : `사순절 ${ord(wk(s1))}`;
    return make('lent', label, '사순', ash, addDays(palm, -1));
  }
  if (t < E) {
    const label = same(t, palm) ? '종려주일' : same(t, addDays(E, -2)) ? '성금요일' : same(t, addDays(E, -1)) ? '성토요일' : '고난주간';
    return make('holyweek', label, '고난', palm, addDays(E, -1));
  }
  if (t < pent) return make('easter', same(t, E) ? '부활절' : `부활절 ${ord(wk(E))}`, '부활', E, addDays(pent, -1));
  if (t < addDays(pent, 7)) return make('pentecost', same(t, pent) ? '성령강림절' : '성령강림절 주간', '성령', pent, addDays(pent, 6));
  const n = Math.floor(diffDays(t, pent) / 7);
  return make('ordinary', `성령강림절 후 ${ord(n)}`, null, addDays(pent, 7), addDays(adv, -1));
}

// 한 해의 교회력 구간(나이테 화면용)
export function liturgyBands(y) {
  const out = [];
  let d = new Date(y, 0, 1);
  let cur = null;
  while (d.getFullYear() === y) {
    const l = liturgy(d);
    const key = l.key === 'epiphany' ? 'afterEpiphany' : l.key;
    if (!cur || cur.key !== key) { cur = { key, color: SEASON_COLOR[key], start: ymd(d), end: ymd(d), word: l.word }; out.push(cur); }
    cur.end = ymd(d);
    d = addDays(d, 1);
  }
  return out;
}

export const LIT_NAME = {
  advent: '대림절', christmas: '성탄절기', afterEpiphany: '주현절 후', lent: '사순절', holyweek: '고난주간',
  easter: '부활절기', pentecost: '성령강림절', ordinary: '성령강림절 후',
};

export function seasonOf(s) {
  const k = typeof s === 'string' ? s : ymd(s);
  return SEASONS.find((x) => x.start <= k && k <= x.end) || null;
}

export function holidayOf(s) { return HOLIDAYS[typeof s === 'string' ? s : ymd(s)] || null; }

export function churchOn(s) {
  const k = typeof s === 'string' ? s : ymd(s);
  return CHURCH.filter((e) => e.date === k || (e.end && e.date <= k && k <= e.end));
}

export function sermonOn(s) {
  const k = typeof s === 'string' ? s : ymd(s);
  return SERMONS.find((x) => x.date === k) || null;
}

// 그 날이 속한 설교 주간의 주일
export function sermonSunday(date) { return addDays(date, 6 - dow(date)); }

// 큰 배경 글자: 안식일, 주일, 공휴일, 절기, 사역 시즌 순으로 고른다
export function dayWord(date) {
  const d = dow(date);
  if (d === SABBATH) return '안식';
  if (d === LORDS_DAY) return '주일';
  const h = holidayOf(date);
  if (h === '성탄절') return '성탄';
  if (h === '설날') return '설날';
  if (h === '추석') return '추석';
  const l = liturgy(date);
  if (l.word) return l.word;
  const s = seasonOf(date);
  return s ? s.word : '';
}

export function fmtDate(date, withDow = true) {
  return `${date.getMonth() + 1}월 ${date.getDate()}일${withDow ? ' ' + DOW_LONG[dow(date)] : ''}`;
}

export function fmtRange(a, b) {
  const A = parse(a), B = parse(b);
  if (A.getMonth() === B.getMonth()) return `${A.getMonth() + 1}월 ${A.getDate()}일부터 ${B.getDate()}일까지`;
  return `${A.getMonth() + 1}월 ${A.getDate()}일부터 ${B.getMonth() + 1}월 ${B.getDate()}일까지`;
}

export function shortRange(a, b) {
  const A = parse(a), B = parse(b);
  return `${A.getMonth() + 1}/${A.getDate()}~${B.getMonth() + 1}/${B.getDate()}`;
}

export const toMin = (hm) => { if (!hm) return null; const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
export const fromMin = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;

export function durText(min) {
  if (!min) return '0분';
  const h = Math.floor(min / 60), m = min % 60;
  return [h ? `${h}시간` : '', m ? `${m}분` : ''].filter(Boolean).join(' ');
}
