// 네 화면: 오늘, 주, 해, 모음 그리고 설정
import * as S from './store.js';
import * as M from './model.js';
import * as C from './cal.js';
import { SEASONS, SERMONS, MONTHS, GOALS, STAGES, HOLIDAYS, CHURCH } from './data.js';
import { esc, attr, ICON, check } from './ui.js';
import { signedIn, getSession } from './supa.js';
import { pushState, isIOS, isStandalone } from './push.js';
import { widgetKey } from './widget.js';
import { icsKey, icsUrl, icsOptions } from './calendar.js';
import { gcalCached } from './gcal.js';

const { ymd, parse, addDays, dow, monday, fmtDate, toMin, fromMin, durText, SABBATH, LORDS_DAY } = C;

const head = (kicker, title, lit, extra = '') => `
<header class="head">
  <div>
    <div class="kicker">${esc(kicker)}</div>
    <h1>${esc(title)}</h1>
    ${lit ? `<div class="lit">${lit}</div>` : ''}
  </div>
  <button class="icon-btn" data-act="go" data-to="#/settings" aria-label="설정">${ICON.rings}</button>
</header>${extra}`;

function relKicker(dstr) {
  const n = C.diffDays(parse(dstr), C.today());
  if (n === 0) return '오늘';
  if (n === -1) return '어제';
  if (n === 1) return '내일';
  return n > 0 ? `${n}일 뒤` : `${-n}일 전`;
}

function litLine(dstr) {
  const D = parse(dstr);
  const l = C.liturgy(D);
  const s = C.seasonOf(dstr);
  const h = C.holidayOf(dstr);
  const side = [h, s ? `${s.name} 시즌` : ''].filter(Boolean).join(', ');
  return `${esc(l.label)}${side ? `<span>${esc(side)}</span>` : ''}`;
}

function itemMeta(i, opts = {}) {
  const bits = [];
  if (opts.time && i.start) bits.push(i.start);
  if (i.area) bits.push(i.area);
  if (i.delegate) bits.push(`${i.delegate.to}에게 맡김`);
  if (i.gcal && i.gcal.origin === 'google') bits.push('구글');
  return bits.join(', ');
}

export function itemRow(i, opts = {}) {
  const sub = [];
  if (i.repeat) sub.push(M.repeatText(i));
  if (i.ifthen) sub.push(i.ifthen);
  if (opts.showDate && i.date) sub.push(fmtDate(parse(i.date)));
  if (i.goal) { const g = GOALS.find((x) => x.id === i.goal); if (g) sub.push(g.action); }
  return `<li class="row${i.done ? ' is-done' : ''}">
    ${check(i.done, 'toggle', i.id, i.done ? '끝낸 일 되돌리기' : '끝냄으로 표시')}
    <button class="body open" data-act="edit" data-id="${attr(i.id)}">
      <div class="title">${esc(i.title)}</div>${sub.length ? `<div class="sub">${esc(sub.join(', '))}</div>` : ''}
    </button>
    <div class="meta">${esc(itemMeta(i, opts))}</div>
  </li>`;
}

const addRow = (form, placeholder, extra = '') => `
<form class="add" data-form="${form}" ${extra}>
  <span class="plus">${ICON.plusSmall}</span>
  <input name="title" placeholder="${attr(placeholder)}" autocomplete="off" enterkeyhint="done" data-key="${form}">
</form>`;

function banners(dstr) {
  const st = S.settings();
  const out = [];
  if (isIOS() && !isStandalone() && !st.dismissed?.install) {
    out.push(`<div class="banner"><div><b>홈 화면에 추가하면</b> 앱처럼 열리고 알림을 받을 수 있습니다.</div><button data-act="sheet" data-type="install">방법</button></div>`);
  } else if (!signedIn() && !st.dismissed?.login) {
    out.push(`<div class="banner"><div>로그인하면 기기 사이에 자료가 맞춰지고 알림을 켤 수 있습니다.</div><span class="btn-row"><button data-act="dismiss" data-key="login" style="color:var(--ink-3);font-weight:400">나중에</button><button data-act="go" data-to="#/settings">로그인</button></span></div>`);
  } else if (signedIn() && isStandalone() && pushState() === 'off' && !st.dismissed?.push) {
    out.push(`<div class="banner"><div>아침 계획과 하루 마감 알림을 받으시겠어요?</div><span class="btn-row"><button data-act="dismiss" data-key="push" style="color:var(--ink-3);font-weight:400">나중에</button><button data-act="enable-push">알림 켜기</button></span></div>`);
  }
  return out.join('');
}

// ───────── 오늘 ─────────
export function viewToday(dstr, nowDate, opts = {}) {
  const D = parse(dstr);
  const isToday = dstr === ymd(nowDate);
  const nav = `<div class="nav-row">
    <button data-act="go" data-to="#/today/${ymd(addDays(D, -1))}">전날</button>
    ${isToday ? '' : '<button data-act="go" data-to="#/today">오늘로</button>'}
    <button data-act="go" data-to="#/today/${ymd(addDays(D, 1))}">다음 날</button></div>`;
  const top = head(relKicker(dstr), fmtDate(D), litLine(dstr)) + nav + banners(dstr);

  if (dow(D) === SABBATH && !opts.sabbathOpen) return top + sabbath(dstr);

  const pins = M.dayPins(dstr);
  const nowMin = isToday ? nowDate.getHours() * 60 + nowDate.getMinutes() : null;
  const cap = M.capacity(dstr, nowMin ?? 0);
  const looseItems = M.loose(dstr);
  const eve = M.evening(dstr);
  const review = M.reviewOf('day', dstr);

  let html = top;
  html += `<section class="sec"><div class="sec-head"><h2>오늘 붙잡을 셋</h2><span class="aside">${pins.filter((p) => p.done).length} / ${Math.max(3, pins.length)}</span></div>
    <ul class="rows">${pins.map((i) => itemRow(i, { time: true })).join('')}</ul>
    ${pins.length < 3 ? addRow('pin-day', pins.length ? '하나 더' : '오늘 꼭 해낼 일', `data-date="${dstr}"`) : ''}
  </section>`;

  html += sermonBlock(dstr);
  html += timeline(dstr, nowMin, cap);

  html += `<section class="sec"><div class="sec-head"><h2>그 밖의 할 일</h2>${looseItems.length ? `<span class="aside">${looseItems.filter((i) => !i.done).length}개 남음</span>` : ''}</div>
    <ul class="rows">${looseItems.map((i) => itemRow(i)).join('')}</ul>
    ${addRow('loose', '할 일 추가', `data-date="${dstr}"`)}
  </section>`;

  html += `<section class="sec"><div class="sec-head"><h2>이 저녁</h2></div>
    <ul class="rows">${eve.map((i) => itemRow(i)).join('')}</ul>
    ${addRow('evening', '가족과 쉼을 위한 일', `data-date="${dstr}"`)}
  </section>`;

  if (isToday || C.diffDays(D, nowDate) < 0) {
    html += `<section class="sec">${review
      ? `<p class="hint">오늘을 마감했습니다.</p><div class="btn-row" style="margin-top:10px"><button class="btn btn-line" data-act="sheet" data-type="close" data-date="${dstr}">마감 다시 보기</button></div>`
      : `<button class="btn btn-ink" data-act="sheet" data-type="close" data-date="${dstr}">하루 마감하기</button>`}</section>`;
  }
  return html;
}

function sabbath(dstr) {
  const ev = M.timedOn(dstr).filter((i) => i.type === 'event');
  const rh = M.rhythmsOn(dstr);
  return `<section class="sabbath">
    <h2>안식일</h2>
    <p>오늘은 할 일을 세지 않는 날입니다. 알림도 쉽니다.</p>
  </section>
  ${ev.length || rh.length ? `<section class="sec"><div class="sec-head"><h2>오늘의 약속</h2></div><ul class="rows">
    ${rh.map((r) => `<li class="row"><span class="bullet"></span><button class="body open" data-act="rhythm" data-id="${attr(r.id)}"><div class="title">${esc(r.title)}</div></button><div class="meta">${esc(r.start || '')}</div></li>`).join('')}
    ${ev.map((i) => itemRow(i, { time: true })).join('')}</ul></section>` : ''}
  <section class="sec"><div class="btn-row">
    <button class="btn btn-line" data-act="sheet" data-type="quick" data-ctx="today" data-date="${dstr}">약속 적기</button>
    <button class="btn btn-quiet" data-act="show-sabbath" data-date="${dstr}">오늘 할 일 보기</button>
  </div></section>`;
}

function sermonBlock(dstr) {
  const sw = M.sermonWeek(dstr);
  if (!sw) return '';
  const s = sw.sermon;
  const D = parse(dstr);
  const isSunday = dow(D) === LORDS_DAY;
  const title = s.title || s.focus || '';
  const nowKeys = sw.todays.map((t) => t.key);
  const bars = STAGES.map((st) => `<i class="${s.stages[st.key] ? 'done' : nowKeys.includes(st.key) ? 'now' : ''}" title="${attr(st.name)}"></i>`).join('');
  let next = '';
  if (isSunday) next = '오늘 전하는 말씀입니다.';
  else {
    const left = sw.todays.filter((t) => !s.stages[t.key]);
    if (left.length) next = `오늘은 <b>${esc(left.map((t) => t.name).join(', '))}</b> 차례입니다.`;
    else if (sw.done === sw.total) next = '설교 준비를 마쳤습니다.';
    else next = sw.behind.length ? `밀린 단계: ${esc(sw.behind.map((t) => t.name).join(', '))}` : '오늘 차례는 끝냈습니다.';
  }
  const sun = parse(sw.sunday);
  return `<section class="sec sermon">
    <div class="sec-head"><h2>${isSunday ? '오늘 설교' : '설교 주간'}</h2><span class="aside">${sun.getMonth() + 1}월 ${sun.getDate()}일 주일</span></div>
    <button class="whole" data-act="sheet" data-type="stages" data-sunday="${sw.sunday}">
      ${s.series ? `<div class="series">${esc(s.series)}</div>` : ''}
      <div class="ref">${esc(s.text || '본문을 정하지 않았습니다')}</div>
      ${title ? `<div class="ttl">${esc(s.title ? `「${s.title}」` : title)}</div>` : ''}
      <div class="stages" aria-label="준비 단계 ${sw.done}/${sw.total}">${bars}</div>
      <div class="next">${next}</div>
      ${sw.tomorrow && sw.tomorrow.text ? `<div class="series" style="margin-top:8px">내일 전할 말씀: ${esc(sw.tomorrow.text)}</div>` : ''}
    </button>
  </section>`;
}

function lanes(blocks) {
  blocks.sort((a, b) => a.s - b.s || b.e - a.e);
  let cluster = [], clusterEnd = -1;
  const flush = () => { const n = Math.max(...cluster.map((b) => b.lane)) + 1; cluster.forEach((b) => (b.n = n)); cluster = []; };
  for (const b of blocks) {
    if (b.s >= clusterEnd && cluster.length) flush();
    const used = cluster.filter((x) => x.e > b.s).map((x) => x.lane);
    let lane = 0; while (used.includes(lane)) lane++;
    b.lane = lane; cluster.push(b); clusterEnd = Math.max(clusterEnd, b.e);
  }
  if (cluster.length) flush();
  return blocks;
}

function timeline(dstr, nowMin, cap) {
  const items = M.timedOn(dstr);
  const rh = M.rhythmsOn(dstr);
  const allDay = [
    ...(C.holidayOf(dstr) ? [{ kind: 'holiday', title: C.holidayOf(dstr) }] : []),
    ...C.churchOn(dstr).map((e) => ({ kind: 'church', title: e.title, note: e.note })),
    ...M.untimedEvents(dstr).map((i) => ({ kind: 'item', item: i })),
    ...rh.filter((r) => !r.start).map((r) => ({ kind: 'rhythm', r })),
  ];
  const tongdok = S.settings().tongdokUrl;
  const blocks = items.map((i) => { const s = toMin(i.start); const e = i.end ? Math.max(toMin(i.end), s + 15) : s + (i.dur || (i.type === 'event' ? 60 : 30)); return { i, s, e }; });
  let h0 = 6, h1 = 23;
  for (const b of blocks) { h0 = Math.min(h0, Math.floor(b.s / 60)); h1 = Math.max(h1, Math.ceil(b.e / 60)); }
  for (const r of rh) { const s = toMin(r.start); if (s != null) h0 = Math.min(h0, Math.floor(s / 60)); }
  h1 = Math.min(h1, 24);
  const HR = 48;
  const y = (m) => ((m - h0 * 60) / 60) * HR;
  lanes(blocks);
  let hours = '';
  for (let h = h0; h < h1; h++) hours += `<div class="hour${h === 12 ? ' noon' : ''}"><span>${h === 12 ? '정오' : String(h).padStart(2, '0')}</span><button class="slot" data-act="sheet" data-type="quick" data-ctx="today" data-date="${dstr}" data-start="${String(h).padStart(2, '0')}:00" aria-label="${h}시에 더하기"></button></div>`;
  const rhythmBlocks = rh.filter((r) => r.start).map((r) => {
    const s = toMin(r.start), e = s + (r.dur || 30);
    return `<button class="blk rhythm${e - s < 40 ? ' short' : ''}" style="top:${y(s)}px;height:${Math.max(24, y(e) - y(s) - 2)}px" data-act="rhythm" data-id="${attr(r.id)}"><span class="t">${esc(r.title)}</span><span class="w">${r.start}부터 ${r.dur || 30}분</span></button>`;
  }).join('');
  const itemBlocks = blocks.map((b) => {
    const w = 100 / b.n;
    const h = Math.max(26, y(b.e) - y(b.s) - 2);
    const cls = `blk ${b.i.type === 'event' ? 'event' : 'task'}${b.i.done ? ' done' : ''}${h < 40 ? ' short' : ''}`;
    return `<button class="${cls}" style="top:${y(b.s)}px;height:${h}px;left:calc(50px + (100% - 50px) * ${b.lane * w / 100});right:auto;width:calc((100% - 50px) * ${w / 100} - 3px);z-index:2" data-act="edit" data-id="${attr(b.i.id)}">
      <span class="t">${esc(b.i.title)}</span><span class="w">${b.i.start}${b.i.end ? `~${b.i.end}` : ''}${b.i.place ? `, ${esc(b.i.place)}` : ''}</span></button>`;
  }).join('');
  const now = nowMin != null && nowMin >= h0 * 60 && nowMin < h1 * 60 ? `<div class="now" style="top:${y(nowMin)}px" aria-hidden="true"></div>` : '';
  const over = cap.planned > cap.free;
  const balance = cap.planned ? `<div class="balance${over ? ' over' : ''}"><span>남은 시간 <b>${durText(cap.free)}</b></span><span>잡아 둔 일 <b class="planned">${durText(cap.planned)}</b></span></div>` : '';
  return `<section class="sec"><div class="sec-head"><h2>하루</h2><button class="link" data-act="sheet" data-type="quick" data-ctx="today" data-date="${dstr}" data-timed="1">일정 더하기</button></div>
    ${tongdok && dow(parse(dstr)) !== SABBATH ? `<ul class="rows"><li class="row"><span class="bullet church"></span><a class="body" href="${attr(tongdok)}" target="_blank" rel="noopener" style="color:inherit;text-decoration:none"><div class="title">오늘의 통독</div></a><div class="meta">열기</div></li></ul>` : ''}
    ${allDay.length ? `<ul class="rows">${allDay.map((a) => a.kind === 'item' ? itemRow(a.item) : a.kind === 'rhythm' ? `<li class="row"><span class="bullet"></span><button class="body open" data-act="rhythm" data-id="${attr(a.r.id)}"><div class="title">${esc(a.r.title)}</div>${a.r.note ? `<div class="sub">${esc(a.r.note)}</div>` : ''}</button><div class="meta">리듬</div></li>` : `<li class="row"><span class="bullet ${a.kind}"></span><div class="body"><div class="title">${esc(a.title)}</div>${a.note ? `<div class="sub">${esc(a.note)}</div>` : ''}</div><div class="meta">${a.kind === 'holiday' ? '공휴일' : '교회'}</div></li>`).join('')}</ul>` : ''}
    <div class="tl" style="--hr:${HR}px">${hours}${rhythmBlocks}${itemBlocks}${now}</div>
    ${balance}
  </section>`;
}

// ───────── 주 ─────────
export function viewWeek(mstr, nowDate) {
  const M0 = parse(mstr);
  const thisMon = ymd(monday(nowDate));
  const n = Math.round(C.diffDays(M0, parse(thisMon)) / 7);
  const kicker = n === 0 ? '이번 주' : n === -1 ? '지난주' : n === 1 ? '다음 주' : n > 0 ? `${n}주 뒤` : `${-n}주 전`;
  const sun = addDays(M0, 6);
  const l = C.liturgy(addDays(M0, 1));
  const nav = `<div class="nav-row"><button data-act="go" data-to="#/week/${ymd(addDays(M0, -7))}">지난주</button>${n === 0 ? '' : '<button data-act="go" data-to="#/week">이번 주</button>'}<button data-act="go" data-to="#/week/${ymd(addDays(M0, 7))}">다음 주</button></div>`;
  let html = head(kicker, C.fmtRange(mstr, ymd(sun)), esc(l.label)) + nav;

  const review = M.reviewOf('week', mstr);
  html += `<section class="sec"><div class="btn-row">${review
    ? `<button class="btn btn-line" data-act="sheet" data-type="weekly" data-week="${mstr}">주간 미리보기 다시 보기</button>`
    : `<button class="btn btn-ink" data-act="sheet" data-type="weekly" data-week="${mstr}">주간 미리보기</button>`}</div></section>`;

  const pins = M.weekPins(mstr);
  html += `<section class="sec"><div class="sec-head"><h2>이번 주의 셋</h2><span class="aside">${pins.filter((p) => p.done).length} / ${Math.max(3, pins.length)}</span></div>
    <ul class="rows">${pins.map((i) => itemRow(i, { showDate: true })).join('')}</ul>
    ${pins.length < 3 ? addRow('pin-week', '이번 주에 꼭 이룰 일', `data-week="${mstr}"`) : ''}</section>`;

  const wl = M.weekList(mstr);
  html += `<section class="sec"><div class="sec-head"><h2>이번 주 목록</h2><span class="aside">${wl.length} / 10</span></div>
    <ul class="rows">${wl.map((i) => itemRow(i)).join('')}</ul>
    ${wl.length < 10 ? addRow('week-list', '이번 주 안에 할 일', `data-week="${mstr}"`) : '<p class="hint">열 개가 찼습니다. 하나를 끝내거나 모음으로 옮기면 새로 담을 수 있습니다.</p>'}</section>`;

  const dl = M.delegated().filter((i) => !i.delegate.check || i.delegate.check <= ymd(sun));
  if (dl.length) html += `<section class="sec"><div class="sec-head"><h2>확인할 맡긴 일</h2></div><ul class="rows">${dl.map((i) => itemRow(i, { showDate: false })).join('')}</ul></section>`;

  html += '<div class="wk">';
  for (let k = 0; k < 7; k++) {
    const D = addDays(M0, k), d = ymd(D), w = dow(D);
    const isT = d === ymd(nowDate);
    const lines = [];
    const h = C.holidayOf(d);
    const church = C.churchOn(d).filter((e) => !(e.end && e.date !== d && e.end !== d && w !== 1)); // 긴 기간은 시작·끝·화요일에만
    let label = w === SABBATH ? '안식' : w === LORDS_DAY ? '주일' : '';
    const ld = C.liturgy(D).label;
    if (['재의 수요일', '종려주일', '성금요일', '부활절', '성령강림절', '성탄절', '주현절'].includes(ld)) label = ld;
    if (h && !label) label = h; else if (h) label += `, ${h}`;
    if (w === LORDS_DAY) { const s = M.sermonFor(d); if (s && (s.text || s.title || s.focus)) lines.push(`<li class="sermon-line">${esc(s.text || '')}${s.title ? ` 「${esc(s.title)}」` : s.focus ? ` ${esc(s.focus)}` : ''}</li>`); }
    church.forEach((e) => lines.push(`<li>${esc(e.title)}${e.note ? ` (${esc(e.note)})` : ''}</li>`));
    M.rhythmsOn(d).filter((r) => r.freq === 'monthly').forEach((r) => lines.push(`<li>${r.start ? `<span class="tm">${r.start}</span>` : ''}${esc(r.title)}</li>`));
    M.timedOn(d).forEach((i) => lines.push(`<li class="${i.done ? 'done' : ''}"><span class="tm">${i.start}</span>${esc(i.title)}</li>`));
    M.itemsOn(d).filter((i) => !i.start).forEach((i) => lines.push(`<li class="${i.done ? 'done' : ''}">${esc(i.title)}</li>`));
    html += `<div class="wk-day${isT ? ' today' : ''}${w === SABBATH ? ' sabbath-day' : ''}">
      <div><div class="dn">${D.getDate()}</div><div class="dw">${C.DOW[w]}${isT ? ', 오늘' : ''}</div></div>
      <button class="go" data-act="go" data-to="#/today/${d}">
        ${label ? `<div class="label${w === SABBATH || w === LORDS_DAY || h ? '' : ' quiet'}">${esc(label)}</div>` : ''}
        ${lines.length ? `<ul>${lines.join('')}</ul>` : w === SABBATH ? '' : '<div class="empty">비어 있음</div>'}
      </button></div>`;
  }
  html += '</div>';

  const mk = ymd(addDays(M0, 3)).slice(0, 7);
  const mi = MONTHS[mk];
  if (mi) html += `<section class="sec"><div class="sec-head"><h2>이달의 일</h2><span class="aside">${Number(mk.slice(5))}월</span></div><ul class="rows">${mi.map((t) => `<li class="row"><span class="bullet church"></span><div class="body"><div class="title">${esc(t)}</div></div><span></span></li>`).join('')}</ul></section>`;
  return html;
}

// ───────── 달 ─────────
const litColor = (d) => COLOR_VAR[C.liturgy(parse(d)).color];
const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const byTime = (a, b) => (a.start || '99').localeCompare(b.start || '99') || (a.created || 0) - (b.created || 0);
const multiDay = (i) => !!(i.date && i.endDate && i.endDate > i.date);
const DOW_HEAD = ['월', '화', '수', '목', '금', '토', '주일'];

// 여러 날에 걸친 일: 기간이 있는 교회 일정과 며칠짜리 일정
function spansIn(a, b) {
  const out = [];
  for (const e of CHURCH) if (e.end && e.end >= a && e.date <= b) out.push({ start: e.date, end: e.end, title: e.title });
  for (const i of M.items((x) => multiDay(x) && x.endDate >= a && x.date <= b)) out.push({ start: i.date, end: i.endDate, title: i.title });
  return out;
}

// 달력 한 칸에 적을 줄: 주일 본문, 절기, 공휴일, 교회 일정, 내 일정, 할 일 순
function cellLines(d) {
  const D = parse(d), out = [];
  const k = C.keyDay(D);
  if (k) out.push({ c: 'key', t: k, color: litColor(d) });
  if (dow(D) === LORDS_DAY) {
    const s = M.sermonFor(d);
    const t = s ? (s.text ? C.shortRef(s.text) : s.title || s.series || '') : '';
    if (t) out.push({ c: 'sermon', t });
  }
  const h = C.holidayOf(d);
  if (h && h !== k) out.push({ c: 'hol', t: h });
  for (const e of C.churchOn(d)) if (!e.end) out.push({ c: 'church', t: e.title });
  const its = M.itemsOn(d).filter((i) => !multiDay(i));
  for (const i of its.filter((i) => i.type === 'event').sort(byTime)) out.push({ c: 'ev', t: i.title, done: i.done });
  for (const r of M.rhythmsOn(d).filter((r) => r.freq === 'monthly')) out.push({ c: 'ev', t: r.title });
  for (const i of its.filter((i) => i.type !== 'event' && !i.done).sort(byTime)) out.push({ c: 'task', t: i.title });
  return out;
}

const drow = (d, title, sub, meta, open = '', cls = '') => `<li class="row drow${cls ? ` ${cls}` : ''}"><div class="meta num">${md(d)}</div>${open ? `<button class="body open" ${open}>` : '<div class="body">'}<div class="title">${esc(title)}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}${open ? '</button>' : '</div>'}<div class="meta">${esc(meta || '')}</div></li>`;

export function viewMonth(ym, sel, nowDate) {
  const [Y, Mo] = ym.split('-').map(Number);
  const first = new Date(Y, Mo - 1, 1), last = new Date(Y, Mo, 0);
  const mFrom = ymd(first), mTo = ymd(last);
  const td = ymd(nowDate);
  const n = (Y - nowDate.getFullYear()) * 12 + (Mo - 1 - nowDate.getMonth());
  const kicker = n === 0 ? '이번 달' : n === 1 ? '다음 달' : n === -1 ? '지난달' : n > 0 ? `${n}달 뒤` : `${-n}달 전`;
  const prev = ymd(new Date(Y, Mo - 2, 1)).slice(0, 7), next = ymd(new Date(Y, Mo, 1)).slice(0, 7);
  const nav = `<div class="nav-row"><button data-act="go" data-to="#/month/${prev}">지난달</button>${n === 0 ? '' : '<button data-act="go" data-to="#/month">이번 달</button>'}<button data-act="go" data-to="#/month/${next}">다음 달</button></div>`;

  const days = [];
  for (let D = first; D <= last; D = addDays(D, 1)) days.push(ymd(D));
  const lits = [];
  for (const d of days) { const nm = C.LIT_NAME[C.liturgy(parse(d)).key]; if (nm && !lits.includes(nm)) lits.push(nm); }
  const seas = SEASONS.filter((s) => s.start <= mTo && s.end >= mFrom);
  const lit = `${esc(lits.join(', '))}${seas.length ? `<span>${esc(seas.map((s) => `${s.name} 시즌`).join(', '))}</span>` : ''}`;
  let html = head(kicker, `${Y}년 ${Mo}월`, lit) + nav;

  // 달력: 월요일(안식일)에서 시작해 주일로 닫는다
  let grid = `<div class="mcal"><div class="mdow" aria-hidden="true">${DOW_HEAD.map((x, k) => `<span class="${k === SABBATH ? 'sab' : k === LORDS_DAY ? 'sun' : ''}">${x}</span>`).join('')}</div>`;
  for (let W = monday(first); W <= last; W = addDays(W, 7)) {
    const a = ymd(W) < mFrom ? mFrom : ymd(W);
    const b = ymd(addDays(W, 6)) > mTo ? mTo : ymd(addDays(W, 6));
    const sp = spansIn(a, b).map((s) => ({ ...s, s: s.start < a ? a : s.start, e: s.end > b ? b : s.end })).sort((x, y) => x.s.localeCompare(y.s) || y.e.localeCompare(x.e));
    const laneEnd = [];
    for (const s of sp) { let l = laneEnd.findIndex((e) => e < s.s); if (l < 0) { l = laneEnd.length; laneEnd.push(''); } laneEnd[l] = s.e; s.lane = l; }
    grid += `<div class="mweek" style="--lanes:${laneEnd.length}">`;
    for (const s of sp) {
      const k0 = C.diffDays(parse(s.s), W), k1 = C.diffDays(parse(s.e), W);
      grid += `<span class="mspan" aria-hidden="true" style="--c:${litColor(s.s)};left:calc(${k0} * 100% / 7 + 2px);width:calc(${k1 - k0 + 1} * 100% / 7 - 4px);top:calc(var(--top) + ${s.lane} * 15px)">${esc(s.title)}</span>`;
    }
    for (let k = 0; k < 7; k++) {
      const D = addDays(W, k), d = ymd(D);
      if (d < mFrom || d > mTo) { grid += `<div class="mday out" aria-hidden="true"><span class="lc"></span><span class="dn">${D.getDate()}</span></div>`; continue; }
      const ls = cellLines(d);
      const shown = ls.length > 3 ? ls.slice(0, 2) : ls;
      const more = ls.length - shown.length;
      const spanNames = sp.filter((s) => s.s <= d && d <= s.e).map((s) => s.title);
      const label = [fmtDate(D), ...spanNames, ...ls.map((l) => l.t)].join(', ');
      grid += `<button class="mday${k === SABBATH ? ' sab' : ''}${k === LORDS_DAY ? ' sun' : ''}${d === td ? ' today' : ''}${d === sel ? ' sel' : ''}" style="--lc:${litColor(d)}" data-act="msel" data-date="${d}" aria-label="${attr(label)}" aria-pressed="${d === sel}">
        <span class="lc"></span><span class="dn">${D.getDate()}</span><span class="gap"></span>
        ${shown.map((l) => `<span class="ln ${l.c}${l.done ? ' done' : ''}"${l.color ? ` style="color:${l.color}"` : ''}>${esc(l.t)}</span>`).join('')}${more ? `<span class="ln more">${more}개 더</span>` : ''}
      </button>`;
    }
    grid += '</div>';
  }
  grid += '</div><p class="hint mcal-hint">칸 위의 색 띠는 교회력의 색입니다. 날짜를 누르면 그날의 일이 아래에 펼쳐집니다.</p>';
  html += grid;

  if (sel && sel >= mFrom && sel <= mTo) html += monthPeek(sel);

  // 이 달의 주일 설교: 시리즈마다 묶는다
  const suns = days.filter((d) => dow(parse(d)) === LORDS_DAY);
  let ser = '', lastSeries = null;
  for (const d of suns) {
    const s = M.sermonFor(d);
    const series = s && s.series ? s.series : '';
    if (series !== lastSeries) { ser += series ? `<li class="ser-name">${esc(series)}</li>` : ''; lastSeries = series; }
    const done = s ? STAGES.filter((st) => s.stages && s.stages[st.key]).length : 0;
    const l = C.liturgy(parse(d)).label;
    const what = s ? (s.title ? `「${s.title}」` : s.focus || '') : '';
    ser += `<li class="row drow msun"><div class="meta num">${md(d)}</div><button class="body open" data-act="sheet" data-type="stages" data-sunday="${d}">
      <div class="title ref">${esc(s && s.text ? s.text : '본문을 정하지 않았습니다')}</div>${what ? `<div class="sub">${esc(what)}</div>` : ''}<div class="sub lit">${esc(l)}</div></button>
      <div class="meta">${done ? `준비 ${done}/${STAGES.length}` : ''}</div></li>`;
  }
  html += `<section class="sec"><div class="sec-head"><h2>주일 설교</h2><span class="aside">${suns.length}번</span></div><ul class="rows">${ser}</ul></section>`;

  const plan = MONTHS[ym];
  if (plan) html += `<section class="sec"><div class="sec-head"><h2>이달의 일</h2><span class="aside">MOSAIC ${Y}</span></div><ul class="rows">${plan.map((t) => `<li class="row"><span class="bullet church"></span><div class="body"><div class="title">${esc(t)}</div></div><span></span></li>`).join('')}</ul></section>`;

  // 절기와 교회 일정
  const dated = [];
  for (const d of days) {
    const k = C.keyDay(parse(d)); if (k) dated.push({ d, t: k, meta: '절기' });
    const h = C.holidayOf(d); if (h && h !== k) dated.push({ d, t: h, meta: '공휴일' });
  }
  for (const e of CHURCH) {
    if (e.end ? e.end >= mFrom && e.date <= mTo : e.date >= mFrom && e.date <= mTo) {
      const sub = [e.note, e.end ? `${fmtDate(parse(e.date), false)}부터 ${fmtDate(parse(e.end), false)}까지` : ''].filter(Boolean).join(', ');
      dated.push({ d: e.date < mFrom ? mFrom : e.date, t: e.title, sub, meta: '교회' });
    }
  }
  dated.sort((x, y) => x.d.localeCompare(y.d));
  if (dated.length) html += `<section class="sec"><div class="sec-head"><h2>절기와 교회 일정</h2></div><ul class="rows">${dated.map((x) => drow(x.d, x.t, x.sub, x.meta)).join('')}</ul></section>`;

  // 모임과 약속: 반복 일정은 한 줄로 모으고, 한 번뿐인 일정은 날짜대로
  const rec = M.items((i) => i.repeat && i.type === 'event').map((i) => ({ i, n: days.filter((d) => M.repeatHits(i, d)).length })).filter((x) => x.n).sort((x, y) => byTime(x.i, y.i));
  const mRh = S.list('rhythm', (r) => r.freq === 'monthly');
  const once = M.items((i) => i.type === 'event' && !i.repeat && i.date && i.date <= mTo && (i.endDate || i.date) >= mFrom).sort((x, y) => x.date.localeCompare(y.date) || byTime(x, y));
  if (rec.length || mRh.length || once.length) {
    html += `<section class="sec"><div class="sec-head"><h2>모임과 약속</h2></div><ul class="rows">
      ${rec.map(({ i, n: cnt }) => `<li class="row drow"><div class="meta num">${esc(i.start || '')}</div><button class="body open" data-act="edit" data-id="${attr(`${i.id}@${days.find((d) => M.repeatHits(i, d))}`)}"><div class="title">${esc(i.title)}</div><div class="sub">${esc(M.repeatText(i))}</div></button><div class="meta">이달 ${cnt}번</div></li>`).join('')}
      ${mRh.map((r) => `<li class="row drow"><div class="meta num">${esc(r.start || '')}</div><button class="body open" data-act="rhythm" data-id="${attr(r.id)}"><div class="title">${esc(r.title)}</div><div class="sub">매달 ${esc(String(r.monthDay))}일</div></button><div class="meta">리듬</div></li>`).join('')}
      ${once.map((i) => drow(i.date < mFrom ? mFrom : i.date, i.title, [i.start ? `${i.start}${i.end ? `~${i.end}` : ''}` : '', i.endDate ? `${fmtDate(parse(i.endDate), false)}까지` : '', i.place || ''].filter(Boolean).join(', '), itemMeta(i), `data-act="edit" data-id="${attr(i.id)}"`)).join('')}
    </ul></section>`;
  }

  const tasks = M.items((i) => i.type !== 'event' && !i.done && i.date && i.date >= mFrom && i.date <= mTo && !i.repeat).sort((x, y) => x.date.localeCompare(y.date) || byTime(x, y));
  if (tasks.length) html += `<section class="sec"><div class="sec-head"><h2>날짜를 정한 할 일</h2><span class="aside">${tasks.length}개</span></div><ul class="rows">${tasks.map((i) => drow(i.date, i.title, i.start || '', itemMeta(i), `data-act="edit" data-id="${attr(i.id)}"`)).join('')}</ul></section>`;

  if (seas.length) html += `<section class="sec"><div class="sec-head"><h2>사역 시즌</h2></div>${seas.map((s) => `<div class="goal"><div class="dna">${esc(s.name)} 시즌, ${esc(C.shortRange(s.start, s.end))}</div><div class="ctl">${esc(s.mosaic.join(', '))}</div></div>`).join('')}</section>`;
  return html;
}

// 고른 날 펼쳐 보기
function monthPeek(d) {
  const D = parse(d);
  const rows = [];
  if (dow(D) === LORDS_DAY) {
    const s = M.sermonFor(d);
    if (s && (s.text || s.title || s.focus)) rows.push(`<li class="row"><span class="bullet church"></span><button class="body open" data-act="sheet" data-type="stages" data-sunday="${d}"><div class="title ref">${esc(s.text || s.series || '본문 미정')}</div><div class="sub">${esc([s.title ? `「${s.title}」` : s.focus, s.series].filter(Boolean).join(', '))}</div></button><div class="meta">설교</div></li>`);
  }
  const k = C.keyDay(D), h = C.holidayOf(d);
  if (k) rows.push(`<li class="row"><span class="bullet church"></span><div class="body"><div class="title">${esc(k)}</div></div><div class="meta">절기</div></li>`);
  if (h && h !== k) rows.push(`<li class="row"><span class="bullet holiday"></span><div class="body"><div class="title">${esc(h)}</div></div><div class="meta">공휴일</div></li>`);
  for (const e of C.churchOn(d)) rows.push(`<li class="row"><span class="bullet church"></span><div class="body"><div class="title">${esc(e.title)}</div>${e.note || e.end ? `<div class="sub">${esc([e.note, e.end ? `${fmtDate(parse(e.end), false)}까지` : ''].filter(Boolean).join(', '))}</div>` : ''}</div><div class="meta">교회</div></li>`);
  const spanItems = M.items((i) => multiDay(i) && i.date < d && i.endDate >= d);
  const its = [...M.itemsOn(d), ...spanItems];
  const ordered = [...its.filter((i) => i.start).sort(byTime), ...its.filter((i) => !i.start && i.type === 'event'), ...its.filter((i) => !i.start && i.type !== 'event').sort(byTime)];
  for (const i of ordered) rows.push(itemRow(i, { time: true }));
  for (const r of M.rhythmsOn(d).filter((r) => r.freq === 'monthly')) rows.push(`<li class="row"><span class="bullet"></span><button class="body open" data-act="rhythm" data-id="${attr(r.id)}"><div class="title">${esc(r.title)}</div></button><div class="meta">${esc(r.start || '리듬')}</div></li>`);
  return `<section class="sec mpeek"><div class="sec-head"><h2>${esc(fmtDate(D))}</h2><span class="aside">${esc(C.liturgy(D).label)}</span></div>
    ${rows.length ? `<ul class="rows">${rows.join('')}</ul>` : `<p class="hint">${dow(D) === SABBATH ? '안식일입니다. 적어 둔 일이 없습니다.' : '적어 둔 일이 없습니다.'}</p>`}
    <div class="btn-row" style="margin-top:12px"><button class="btn btn-line" data-act="go" data-to="#/today/${d}">하루 화면 열기</button><button class="btn btn-quiet" data-act="sheet" data-type="quick" data-ctx="today" data-date="${d}" data-timed="1">일정 더하기</button></div>
  </section>`;
}

// ───────── 해 ─────────
const TAU = Math.PI * 2;
function polar(r, a) { return [r * Math.cos(a), r * Math.sin(a)]; }
function arcPath(r, a0, a1) {
  const [x0, y0] = polar(r, a0), [x1, y1] = polar(r, a1);
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}
const COLOR_VAR = { advent: 'var(--advent)', gold: 'var(--gold)', green: 'var(--green)', lent: 'var(--lent)', passion: 'var(--passion)', fire: 'var(--fire)' };

export function viewYear(year, sel, nowDate, draw, mode = 'table') {
  const years = [nowDate.getFullYear(), nowDate.getFullYear() + 1];
  const bar = `<div class="year-bar"><div class="year-tabs">${years.map((yy) => `<button class="${yy === year ? 'on' : ''}" data-act="go" data-to="#/year/${yy}">${yy}</button>`).join('')}</div>
    <div class="seg">${[['table', '열두 달'], ['ring', '나이테']].map(([k, t]) => `<button class="${mode === k ? 'on' : ''}" data-act="ymode" data-mode="${k}" aria-pressed="${mode === k}">${t}</button>`).join('')}</div></div>`;
  if (mode === 'table') return head('한 해', `${year}년`, '', bar) + yearTable(year, nowDate) + goalsBlock(year);

  const y0 = new Date(year, 0, 1), y1 = new Date(year + 1, 0, 1);
  const days = C.diffDays(y1, y0);
  const ang = (dstr) => (C.diffDays(parse(dstr), y0) / days) * TAU - Math.PI / 2;
  const angEnd = (dstr) => ((C.diffDays(parse(dstr), y0) + 1) / days) * TAU - Math.PI / 2;
  const clip = (a, b) => [a < `${year}-01-01` ? `${year}-01-01` : a, b > `${year}-12-31` ? `${year}-12-31` : b];
  let delay = 0;
  const dash = (r, a0, a1, extra = '') => { const len = (r * (a1 - a0)).toFixed(1); const s = draw ? `--len:${len};stroke-dasharray:${len};animation-delay:${delay}ms;` : ''; return `style="${s}${extra}"`; };

  let svg = `<svg viewBox="-200 -200 400 400" role="img" aria-label="${year}년 나이테"${draw ? ' class="ring-draw"' : ''}>`;
  // 달 눈금
  for (let m = 0; m < 12; m++) {
    const a = ang(`${year}-${String(m + 1).padStart(2, '0')}-01`);
    const [x0, yy0] = polar(170, a), [x1, yy1] = polar(181, a), [lx, ly] = polar(192, a + (TAU / 24));
    svg += `<line x1="${x0.toFixed(1)}" y1="${yy0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${yy1.toFixed(1)}" stroke="var(--rule)" stroke-width="1"/>`;
    svg += `<text class="lbl" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" dominant-baseline="central">${m + 1}</text>`;
  }
  // 교회력
  for (const b of C.liturgyBands(year)) {
    const a0 = ang(b.start), a1 = angEnd(b.end);
    const isSel = sel && sel.kind === 'lit' && sel.id === b.start;
    svg += `<path class="arc${isSel ? ' sel' : ''}" d="${arcPath(158, a0, a1)}" stroke="${COLOR_VAR[b.color]}" stroke-width="6" ${dash(158, a0, a1)} data-act="ysel" data-kind="lit" data-id="${b.start}" data-end="${b.end}" data-key="${b.key}"><title>${esc(C.LIT_NAME[b.key])}</title></path>`;
  }
  delay += 220;
  // 사역 시즌
  const td = ymd(nowDate);
  for (const s of SEASONS) {
    if (s.end < `${year}-01-01` || s.start > `${year}-12-31`) continue;
    const [st, en] = clip(s.start, s.end);
    const gap = 0.012;
    const a0 = ang(st) + gap, a1 = angEnd(en) - gap;
    const isSel = sel && sel.kind === 'season' && sel.id === s.id;
    const rest = s.id.endsWith('rest');
    const isNow = td >= s.start && td <= s.end;
    const col = isSel ? 'var(--season)' : rest ? 'color-mix(in srgb, var(--ink) 14%, transparent)' : isNow ? 'var(--ink)' : 'color-mix(in srgb, var(--ink) 42%, transparent)';
    svg += `<path class="arc${isSel ? ' sel' : ''}" d="${arcPath(138, a0, a1)}" stroke="${col}" stroke-width="10" ${dash(138, a0, a1)} data-act="ysel" data-kind="season" data-id="${s.id}"><title>${esc(s.name)}</title></path>`;
      }
  delay += 220;
  // 설교 시리즈
  const series = seriesOf(year);
  series.forEach((s, n) => {
    const a0 = ang(s.start) - TAU / days * 3 + 0.03, a1 = angEnd(addDaysStr(s.end, 3)) - 0.03;
    const isSel = sel && sel.kind === 'series' && sel.id === s.key;
    const col = isSel ? 'var(--ink)' : n % 2 ? 'color-mix(in srgb, var(--ink) 30%, transparent)' : 'color-mix(in srgb, var(--ink) 58%, transparent)';
    svg += `<path class="arc${isSel ? ' sel' : ''}" d="${arcPath(118, a0, Math.max(a1, a0 + 0.015))}" stroke="${col}" stroke-width="5" stroke-linecap="round" ${dash(118, a0, a1)} data-act="ysel" data-kind="series" data-id="${attr(s.key)}"><title>${esc(s.name)}</title></path>`;
  });
  // 공휴일과 교회 일정 점
  const dots = [];
  for (const [d, n] of Object.entries(HOLIDAYS)) if (d.startsWith(String(year))) dots.push([d, 'var(--fire)', n]);
  for (const e of CHURCH) if (e.date.startsWith(String(year))) dots.push([e.date, 'var(--season)', e.title]);
  const marks = M.items((i) => i.type === 'event' && !i.start && i.date && i.date.startsWith(String(year))).sort((a, b) => a.date.localeCompare(b.date));
  for (const i of marks) dots.push([i.date, 'var(--ink)', i.title]);
  for (const [d, c, n] of dots) { const [x, yy] = polar(102, ang(d) + TAU / days / 2); svg += `<circle cx="${x.toFixed(1)}" cy="${yy.toFixed(1)}" r="1.6" fill="${c}"><title>${esc(n)}</title></circle>`; }
  // 오늘
  let center2 = '', center3 = '';
  if (td.startsWith(String(year))) {
    const a = ang(td) + TAU / days / 2;
    const [x0, yy0] = polar(90, a), [x1, yy1] = polar(184, a), [dx, dy] = polar(184, a);
    svg += `<line x1="${x0.toFixed(1)}" y1="${yy0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${yy1.toFixed(1)}" stroke="var(--ink)" stroke-width="1.2"/><circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="3.2" fill="var(--ink)"/>`;
    center2 = C.liturgy(nowDate).label;
    center3 = `${nowDate.getMonth() + 1}월 ${nowDate.getDate()}일`;
  } else {
    center3 = year > nowDate.getFullYear() ? `${C.diffDays(y0, nowDate)}일 뒤 시작` : '';
  }
  svg += `<text class="center-s" x="0" y="-34" text-anchor="middle">${esc(center2)}</text>`;
  svg += `<text class="center-y" x="0" y="8" text-anchor="middle" dominant-baseline="middle">${year}</text>`;
  svg += `<text class="center-t" x="0" y="44" text-anchor="middle">${esc(center3)}</text>`;
  svg += '</svg>';

  let html = head('한 해', `${year}년`, '', bar);
  html += `<div class="ring-wrap">${svg}</div>
    <div class="legend"><span><i style="background:var(--advent)"></i>절기</span><span><i style="background:color-mix(in srgb, var(--ink) 42%, transparent);height:6px"></i>사역 시즌</span><span><i style="background:color-mix(in srgb, var(--ink) 58%, transparent);height:3px"></i>설교 시리즈</span><span><i style="background:var(--fire);width:6px;height:6px;border-radius:50%"></i>공휴일</span><span><i style="background:var(--ink);width:6px;height:6px;border-radius:50%"></i>내 일정</span></div>`;
  html += yearDetail(year, sel, series);
  if (marks.length) html += `<section class="sec"><div class="sec-head"><h2>내 일정의 표지</h2><span class="aside">${marks.length}개</span></div><ul class="rows">${marks.map((i) => { const D = parse(i.date); return `<li class="row" style="grid-template-columns:52px 1fr auto"><div class="meta num">${D.getMonth() + 1}/${D.getDate()}</div><button class="body open" data-act="edit" data-id="${attr(i.id)}"><div class="title">${esc(i.title)}</div>${i.note ? `<div class="sub">${esc(i.note)}</div>` : ''}</button><div class="meta">${esc(i.area || '')}</div></li>`; }).join('')}</ul><p class="hint">하루 종일 일정으로 적은 것이 여기와 나이테의 검은 점으로 나타납니다.</p></section>`;

  const ss = SEASONS.filter((s) => !(s.end < `${year}-01-01` || s.start > `${year}-12-31`));
  if (ss.length) html += `<section class="sec season-list"><div class="sec-head"><h2>사역 시즌</h2></div>${ss.map((s) => {
    const col = COLOR_VAR[C.liturgy(parse(midDate(s.start, s.end))).color];
    return `<button data-act="ysel" data-kind="season" data-id="${s.id}"><span><span class="sw" style="background:${col}"></span><span class="nm">${esc(s.name)}</span></span><span class="dt">${C.shortRange(s.start, s.end)}</span></button>`;
  }).join('')}</section>`;

  const months = Object.entries(MONTHS).filter(([k]) => k.startsWith(String(year)));
  if (months.length) html += `<section class="sec month-list"><div class="sec-head"><h2>달마다</h2></div>${months.map(([k, its]) => `<button data-act="go" data-to="#/month/${k}"><span class="m">${Number(k.slice(5))}월</span><span class="dt">${its.length}개</span><span class="its">${esc(its.join(', '))}</span></button>`).join('')}</section>`;

  return html + goalsBlock(year);
}

function goalsBlock(year) {
  const goals = GOALS.filter((g) => g.year === year);
  if (!goals.length) return '';
  return `<section class="sec"><div class="sec-head"><h2>MOSAIC ${year} 실행계획</h2><span class="aside">${goals.length}개</span></div>${goals.map((g) => `<div class="goal"><div class="dna">${esc(g.dna)}${g.tag ? `, ${esc(g.tag)}` : ''}</div><div class="act">${esc(g.action)}</div>${g.control.length ? `<div class="ctl">${esc(g.control.join('. '))}</div>` : ''}</div>`).join('')}</section>`;
}

// 열두 달 계획표: 달마다 한 줄. 교회력 색, 사역 시즌, 설교 시리즈는 그달 안의 날짜 비율대로 세로 띠로 긋고,
// 오른쪽에는 MOSAIC의 이달의 일과 날짜가 정해진 일을 적는다. 줄을 누르면 그달의 목회 달력이 열린다
function yearTable(year, nowDate) {
  const Y0 = `${year}-01-01`, Y1 = `${year}-12-31`;
  const clipS = (s) => (s < Y0 ? Y0 : s), clipE = (e) => (e > Y1 ? Y1 : e);
  const lit = C.liturgyBands(year);
  const seas = SEASONS.filter((s) => s.end >= Y0 && s.start <= Y1).map((s) => ({ name: s.name, start: clipS(s.start), end: clipE(s.end), cls: s.id.endsWith('rest') ? 'rest' : '' }));
  // 설교 한 편은 그 주일까지의 한 주를 차지한다
  const sers = seriesOf(year).map((s, k) => ({ name: s.name, small: `${s.items.length}번`, start: clipS(addDaysStr(s.start, -6)), end: s.end, cls: k % 2 ? 'alt' : '' }));
  // 이름표는 띠가 시작하는 달에 단다. 그달에 남은 몫이 작고 다음 달로 이어지면 다음 달 첫머리에 단다
  for (const b of [...seas, ...sers]) {
    const S0 = parse(b.start), dim = new Date(S0.getFullYear(), S0.getMonth() + 1, 0).getDate();
    const mEnd = ymd(new Date(S0.getFullYear(), S0.getMonth(), dim));
    b.label = (dim - S0.getDate() + 1) / dim < 0.36 && b.end > mEnd ? ymd(addDays(parse(mEnd), 1)) : b.start;
  }
  const td = ymd(nowDate);
  let rows = '';
  for (let m = 1; m <= 12; m++) {
    const mk = `${year}-${C.pad(m)}`;
    const dim = new Date(year, m, 0).getDate();
    const mFrom = `${mk}-01`, mTo = `${mk}-${C.pad(dim)}`;
    const pct = (d) => ((Number(d.slice(8, 10)) - 1) / dim) * 100;
    const segs = (bars, draw) => bars.map((b) => {
      const s = b.start < mFrom ? mFrom : b.start, e = b.end > mTo ? mTo : b.end;
      if (s > e) return '';
      const top = pct(s), h = ((Number(e.slice(8, 10)) - Number(s.slice(8, 10)) + 1) / dim) * 100;
      return draw(b, top, h, s === b.start, e === b.end);
    }).join('');
    const label = (b) => (b.label >= mFrom && b.label <= mTo ? `<span class="bl" style="top:${pct(b.label).toFixed(2)}%">${esc(b.name)}${b.small ? `<small>${esc(b.small)}</small>` : ''}</span>` : '');
    const litLane = segs(lit, (b, t, h) => `<i style="top:${t.toFixed(2)}%;height:${h.toFixed(2)}%;background:${COLOR_VAR[b.color]}"></i>`);
    // 띠가 실제로 시작하고 끝나는 자리만 조금 띄워서 이웃한 시즌과 시리즈가 갈라져 보이게 한다
    const bar = (b, t, h, s0, e0) => `<i class="${b.cls}" style="top:calc(${t.toFixed(2)}% + ${s0 ? 3 : 0}px);height:calc(${h.toFixed(2)}% - ${(s0 ? 3 : 0) + (e0 ? 3 : 0)}px)"></i>`;
    const seaLane = segs(seas, bar) + seas.map(label).join('');
    const serLane = segs(sers, bar) + sers.map(label).join('');

    // 날짜가 정해진 일: 절기의 날, 설과 추석, 교회 일정(같은 이름의 회차는 묶음), 내 일정
    const lines = [];
    for (let d = 1; d <= dim; d++) {
      const ds = `${mk}-${C.pad(d)}`;
      const k = C.keyDay(parse(ds));
      if (k) lines.push({ d: ds, when: md(ds), t: k, c: 'key', color: litColor(ds) });
      const h = HOLIDAYS[ds];
      if (h === '설날' || h === '추석') lines.push({ d: ds, when: md(ds), t: h, c: 'hol' });
    }
    const plan = MONTHS[mk] || [];
    const groups = new Map();
    for (const e of CHURCH) {
      if (e.end) { if (e.date >= mFrom && e.date <= mTo && !plan.some((p) => p.includes(e.title))) lines.push({ d: e.date, when: `${md(e.date)}~${md(e.end)}`, t: e.title, c: 'church' }); continue; }
      if (e.date < mFrom || e.date > mTo) continue;
      const base = e.title.replace(/\s*\d+회차$/, '');
      if (!groups.has(base)) groups.set(base, []);
      groups.get(base).push(e);
    }
    for (const [base, es] of groups) lines.push(es.length > 1 ? { d: es[0].date, when: es.map((e) => md(e.date)).join(', '), t: base, c: 'church' } : { d: es[0].date, when: md(es[0].date), t: es[0].title, c: 'church' });
    for (const i of M.items((i) => i.type === 'event' && !i.repeat && i.date && i.date >= mFrom && i.date <= mTo)) lines.push({ d: i.date, when: md(i.date), t: i.title, c: 'mine' });
    lines.sort((a, b) => a.d.localeCompare(b.d));
    const isNow = td.startsWith(mk);
    rows += `<a class="yrow${isNow ? ' now' : ''}" href="#/month/${mk}" aria-label="${m}월 목회 달력 열기">
      <div class="ym"><b>${m}</b>월</div>
      <div class="lane lit" aria-hidden="true">${litLane}</div>
      <div class="lane sea">${seaLane}</div>
      <div class="lane ser">${serLane}</div>
      <ul class="yev">${plan.map((t) => `<li class="yp">${esc(t)}</li>`).join('')}${lines.map((l, n) => `<li class="yl ${l.c}${n === 0 && plan.length ? ' first' : ''}"${l.color ? ` style="color:${l.color}"` : ''}><span class="d">${esc(l.when)}</span>${esc(l.t)}</li>`).join('')}</ul>
      ${isNow ? `<span class="ynow" style="top:${pct(td).toFixed(2)}%" aria-hidden="true"></span>` : ''}
    </a>`;
  }
  const legend = [['advent', '대림'], ['gold', '성탄과 부활'], ['green', '주현절 후, 성령강림절 후'], ['lent', '사순'], ['passion', '고난주간'], ['fire', '성령강림절']]
    .map(([c, t]) => `<span><i style="background:var(--${c});width:8px;height:8px;border-radius:50%"></i>${t}</span>`).join('');
  return `<div class="ytab"><div class="yhead" aria-hidden="true"><span></span><span></span><span>시즌</span><span>설교</span><span>계획과 날짜</span></div>${rows}</div>
    <div class="legend" style="justify-content:flex-start">${legend}</div>
    <p class="hint">달을 누르면 그달의 목회 달력이 열립니다.</p>`;
}

const addDaysStr = (d, n) => ymd(addDays(parse(d), n));
const midDate = (a, b) => ymd(addDays(parse(a), Math.floor(C.diffDays(parse(b), parse(a)) / 2)));

function seriesOf(year) {
  const out = [];
  for (const s of SERMONS) {
    if (!s.date.startsWith(String(year))) continue;
    const name = s.series || '설교';
    const last = out[out.length - 1];
    if (last && last.name === name && C.diffDays(parse(s.date), parse(last.end)) <= 7) { last.end = s.date; last.items.push(s); }
    else out.push({ key: `${name}-${s.date}`, name, start: s.date, end: s.date, items: [s] });
  }
  return out;
}

function yearDetail(year, sel, series) {
  if (!sel) return '';
  if (sel.kind === 'season') {
    const s = SEASONS.find((x) => x.id === sel.id);
    if (!s) return '';
    const f = S.get('season-' + s.id)?.focus || [];
    return `<section class="detail"><h3>${esc(s.name)}</h3><div class="when">${C.fmtRange(s.start, s.end)}, ${Math.round((C.diffDays(parse(s.end), parse(s.start)) + 1) / 7)}주</div>
      <div class="sec-head" style="margin-top:18px"><h2>이 시즌에 붙잡을 셋</h2><button class="link" data-act="sheet" data-type="season" data-id="${s.id}">${f.filter(Boolean).length ? '고치기' : '정하기'}</button></div>
      ${f.filter(Boolean).length ? `<ul>${f.filter(Boolean).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p class="hint">아직 정하지 않았습니다. 시즌 돌아보기 때 정합니다.</p>'}
      <div class="from">${esc(s.from)}에서 내려오는 일</div><ul>${s.mosaic.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></section>`;
  }
  if (sel.kind === 'series') {
    const s = series.find((x) => x.key === sel.id);
    if (!s) return '';
    return `<section class="detail"><h3>${esc(s.name)}</h3><div class="when">${C.shortRange(s.start, s.end)}, ${s.items.length}번</div>
      <ul class="rows" style="margin-top:8px">${s.items.map((it) => { const D = parse(it.date); return `<li class="row" style="grid-template-columns:52px 1fr"><div class="meta num">${D.getMonth() + 1}/${D.getDate()}</div><div class="body"><div class="title">${esc(it.text || '본문 미정')}</div>${it.title || it.focus ? `<div class="sub">${esc(it.title || it.focus)}</div>` : ''}</div></li>`; }).join('')}</ul></section>`;
  }
  if (sel.kind === 'lit') {
    return `<section class="detail"><h3>${esc(C.LIT_NAME[sel.key] || '')}</h3><div class="when">${C.fmtRange(sel.id, sel.end)}</div></section>`;
  }
  return '';
}

// ───────── 모음 ─────────
export function viewInbox(showSomeday) {
  const ib = M.inbox();
  const sd = M.someday();
  const dl = M.delegated();
  let html = head('모음', '모아 둔 일', '', '<p class="hint" style="margin-top:6px">언제 할지 아직 정하지 않은 일입니다. 주간 미리보기 때 자리를 정합니다.</p>');
  html += `<form class="capture" data-form="inbox"><input name="title" placeholder="생각난 일을 적어 두세요" autocomplete="off" enterkeyhint="done" data-key="inbox"><button type="submit">담기</button></form>`;
  html += `<section class="sec" style="margin-top:22px"><ul class="rows">${ib.map((i) => `<li class="row">
      ${check(false, 'toggle', i.id, '끝냄으로 표시')}
      <button class="body open" data-act="sheet" data-type="place" data-id="${attr(i.id)}"><div class="title">${esc(i.title)}</div></button>
      <div class="meta">${i.created ? `${new Date(i.created).getMonth() + 1}/${new Date(i.created).getDate()}` : ''}</div></li>`).join('')}</ul>
    ${ib.length ? '' : '<p class="hint">비어 있습니다.</p>'}</section>`;
  if (dl.length) html += `<section class="sec"><div class="sec-head"><h2>맡긴 일</h2><span class="aside">${dl.length}개</span></div><ul class="rows">${dl.map((i) => `<li class="row">${check(false, 'toggle', i.id, '끝냄으로 표시')}<button class="body open" data-act="edit" data-id="${attr(i.id)}"><div class="title">${esc(i.title)}</div><div class="sub">${esc(i.delegate.to)}에게 맡김${i.delegate.check ? `, ${fmtDate(parse(i.delegate.check), false)} 확인` : ''}</div></button><span></span></li>`).join('')}</ul></section>`;
  html += `<section class="sec"><div class="sec-head"><h2>언젠가</h2>${sd.length ? `<button class="link" data-act="toggle-someday">${showSomeday ? '접기' : `${sd.length}개 보기`}</button>` : ''}</div>${sd.length ? '' : '<p class="hint">언젠가 할 일로 미뤄 둔 것이 없습니다.</p>'}
    ${showSomeday ? `<ul class="rows">${sd.map((i) => `<li class="row">${check(false, 'toggle', i.id, '끝냄으로 표시')}<button class="body open" data-act="sheet" data-type="place" data-id="${attr(i.id)}"><div class="title">${esc(i.title)}</div></button><span></span></li>`).join('')}</ul>` : ''}</section>`;
  return html;
}

// ───────── 설정 ─────────
export function viewSettings(syncInfo) {
  const st = S.settings();
  const n = st.notify;
  const ps = pushState();
  const sess = getSession();
  let html = `<header class="head"><div><div class="kicker">설정</div><h1>나이테</h1></div><button class="icon-btn" data-act="back" aria-label="닫기"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button></header>`;

  html += `<section class="set-group"><h2>계정</h2>`;
  if (signedIn()) {
    const dot = syncInfo.status === 'error' ? 'err' : syncInfo.status === 'ok' ? 'ok' : '';
    const last = S.lastSync();
    html += `<div class="set-row"><span class="k">${esc(sess.user?.email || '')}</span><button class="v" data-act="signout">로그아웃</button></div>
      <div class="set-row"><span class="k"><span class="status-dot ${dot}"></span>${syncInfo.status === 'syncing' ? '맞추는 중' : syncInfo.status === 'error' ? '맞추지 못했습니다' : '자료가 맞춰져 있습니다'}</span><button class="v" data-act="sync-now">${last ? `${new Date(last).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })} 맞춤` : '지금 맞추기'}</button></div>
      ${syncInfo.error ? `<p class="set-note danger">${esc(syncInfo.error)}</p>` : ''}`;
  } else {
    html += `<form data-form="login" autocomplete="on">
      <label class="field"><span>이메일</span><input name="email" type="email" autocomplete="username" required></label>
      <label class="field"><span>비밀번호</span><input name="password" type="password" autocomplete="current-password" minlength="6" required></label>
      <div class="btn-row" style="margin-top:18px"><button class="btn btn-ink" type="submit" name="mode" value="in">로그인</button><button class="btn btn-line" type="submit" name="mode" value="up">계정 만들기</button></div>
    </form><p class="set-note">로그인하면 아이폰과 컴퓨터에서 같은 자료를 보고, 알림을 받을 수 있습니다. 로그인하지 않아도 이 기기 안에서는 그대로 쓸 수 있습니다.</p>`;
  }
  html += `</section>`;

  html += `<section class="set-group"><h2>알림</h2>`;
  const stateText = { install: '홈 화면에 추가한 나이테에서만 켤 수 있습니다.', unsupported: '이 브라우저는 알림을 지원하지 않습니다.', login: '로그인하면 켤 수 있습니다.', denied: '아이폰 설정의 알림에서 나이테를 허용해야 합니다.', on: '켜져 있습니다.', off: '꺼져 있습니다.' }[ps];
  html += `<div class="set-row"><span class="k">${esc(stateText)}</span>${ps === 'off' ? '<button class="btn btn-ink" style="padding:8px 14px" data-act="enable-push">알림 켜기</button>' : ps === 'on' ? '<button class="v" data-act="test-push">시험 알림 보내기</button>' : ps === 'install' ? '<button class="v" data-act="sheet" data-type="install">설치 방법</button>' : ''}</div>`;
  const sw = (key, on) => `<button class="switch${on ? ' on' : ''}" data-act="notify-toggle" data-key="${key}" role="switch" aria-checked="${on}"></button>`;
  html += `<div class="set-row"><span class="k">아침 계획 <span class="v">화~토</span></span><span style="display:flex;gap:12px;align-items:center"><input type="time" value="${n.morning.time}" data-change="notify-time" data-key="morning">${sw('morning', n.morning.on)}</span></div>
    <div class="set-row"><span class="k">하루 마감 <span class="v">화~일</span></span><span style="display:flex;gap:12px;align-items:center"><input type="time" value="${n.evening.time}" data-change="notify-time" data-key="evening">${sw('evening', n.evening.on)}</span></div>
    <div class="set-row"><span class="k">주간 미리보기</span><span style="display:flex;gap:10px;align-items:center"><select data-change="weekly-dow">${C.DOW_LONG.map((d, i) => i === 0 ? '' : `<option value="${i}"${n.weekly.dow === i ? ' selected' : ''}>${d}</option>`).join('')}</select><input type="time" value="${n.weekly.time}" data-change="notify-time" data-key="weekly">${sw('weekly', n.weekly.on)}</span></div>
    <div class="set-row"><span class="k">일정 알림 기본값</span><select data-change="event-lead">${[['', '없음'], ['0', '시작할 때'], ['5', '5분 전'], ['10', '10분 전'], ['30', '30분 전'], ['60', '1시간 전']].map(([v, t]) => `<option value="${v}"${String(n.eventLead ?? '') === v ? ' selected' : ''}>${t}</option>`).join('')}</select></div>
    <p class="set-note">월요일 안식일에는 아침과 저녁 알림을 보내지 않고, 주일 아침 알림도 쉽니다. 주간 미리보기를 하는 날에는 아침 알림 대신 미리보기 알림이 갑니다.</p></section>`;

  html += `<section class="set-group"><h2>아이폰 위젯</h2>`;
  if (!signedIn()) html += `<p class="set-note">로그인하면 Scriptable 앱으로 홈 화면 위젯을 만들 수 있습니다.</p>`;
  else if (!widgetKey()) html += `<div class="set-row"><span class="k">위젯 만들기</span><button class="btn btn-ink" style="padding:8px 14px" data-act="widget-create">위젯 스크립트 복사</button></div>
    <p class="set-note">위젯 열쇠를 새로 만들고, 그 열쇠가 들어간 스크립트를 복사합니다. Scriptable에서 새 스크립트를 만들어 붙여 넣으면 됩니다.</p>`;
  else html += `<div class="set-row"><span class="k">위젯이 켜져 있습니다</span><button class="v" data-act="widget-copy">스크립트 다시 복사</button></div>
    <div class="set-row"><span class="k">열쇠 바꾸기</span><button class="v" data-act="widget-create">새 열쇠로 복사</button></div>
    <div class="set-row"><span class="k">위젯 끄기</span><button class="v danger" data-act="widget-off">끄기</button></div>
    <p class="set-note">위젯은 이 앱이 올려 둔 앞으로 8일 치 요약을 읽습니다. 앱을 열거나 고칠 때마다 요약이 새로 올라갑니다. 열쇠를 바꾸면 예전 스크립트는 더 이상 열리지 않습니다.</p>`;
  html += `</section>`;

  html += `<section class="set-group"><h2>구글 캘린더</h2>`;
  const gs = gcalCached();
  if (!signedIn()) html += `<p class="set-note">로그인하면 구글 캘린더와 양쪽으로 맞출 수 있습니다.</p>`;
  else if (gs && gs.connected) {
    const when = gs.pulled_at ? new Date(gs.pulled_at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '아직';
    html += `<div class="set-row"><span class="k"><span class="status-dot ${gs.last_error ? 'err' : 'ok'}"></span>${esc(gs.email || '구글 계정')}</span><button class="v" data-act="gcal-sync">지금 맞추기</button></div>
      <div class="set-row"><span class="k">마지막으로 맞춘 때</span><span class="v">${esc(when)}</span></div>
      ${gs.last_error ? `<p class="set-note danger">${esc(gs.last_error)}</p>` : ''}
      <p class="set-note">나이테의 일정과 구글 기본 캘린더의 일정이 양쪽으로 맞춰집니다. 할 일과 리듬은 나이테에만 남습니다. 나이테에서 바꾼 것은 몇 초 안에 구글로 가고, 구글에서 바꾼 것은 대개 1~2분, 늦어도 10분 안에 나이테에 들어옵니다. 반복 일정은 나이테에서 고친 것을 기준으로 합니다.</p>
      <div class="set-row"><span class="k">연결 끊기</span><button class="v danger" data-act="gcal-off">끊기</button></div>`;
  } else {
    html += `<div class="set-row"><span class="k">구글 계정과 양쪽으로 맞추기</span><button class="btn btn-ink" style="padding:8px 14px" data-act="gcal-connect">연결</button></div>
      <p class="set-note">처음 연결하면 나이테에 적은 일정이 구글 캘린더로 올라가고, 구글 캘린더의 일정(지난 30일부터 앞으로 1년 남짓)이 나이테로 들어옵니다.${gs && gs.ready === false ? ' 구글 앱 등록을 마치면 연결할 수 있습니다.' : ''}</p>`;
  }
  html += `</section><section class="set-group"><h2>캘린더 구독 주소</h2>`;
  if (!signedIn()) html += `<p class="set-note">로그인하면 아이폰 캘린더 같은 다른 캘린더에서 나이테 일정을 구독할 수 있습니다.</p>`;
  else if (!icsKey()) html += `<div class="set-row"><span class="k">구독 주소 만들기</span><button class="btn btn-quiet" data-act="ics-create">만들기</button></div>
    <p class="set-note">아이폰 캘린더 같은 다른 캘린더에서 나이테 일정을 볼 수 있는 한쪽 방향 주소입니다. 구글 캘린더와는 위의 연결을 쓰세요.</p>`;
  else {
    const o = icsOptions();
    const url = icsUrl();
    const sw2 = (key, on, label) => `<div class="set-row"><span class="k">${label}</span><button class="switch${on ? ' on' : ''}" data-act="ics-opt" data-key="${key}" role="switch" aria-checked="${on}"></button></div>`;
    html += `<label class="field" style="margin-top:4px"><span>구독 주소</span><input readonly value="${attr(url)}" onfocus="this.select()" style="font-size:13px"></label>
      <div class="btn-row" style="margin:14px 0 6px"><button class="btn btn-ink" data-act="ics-copy">주소 복사</button><a class="btn btn-line" href="${attr(url.replace(/^https:/, 'webcal:'))}">아이폰 캘린더에 구독</a></div>
      <p class="set-note">구글 캘린더와 양쪽으로 연결했다면 구글 캘린더에는 이 주소를 넣지 마세요. 같은 일정이 두 번 보입니다.</p>
      <div style="margin-top:8px">${sw2('church', o.church, '교회 일정과 주일 설교 본문')}${sw2('tasks', o.tasks, '시간을 정하지 않은 할 일')}${sw2('rhythms', o.rhythms, '리듬(개인예배 같은 시간)')}</div>
      <div class="set-row"><span class="k">주소 바꾸기</span><button class="v" data-act="ics-create">새 주소 만들기</button></div>
      <div class="set-row"><span class="k">구독 끄기</span><button class="v danger" data-act="ics-off">끄기</button></div>
      <p class="set-note">일정, 시간을 정한 할 일, 반복 일정이 지난 30일부터 앞으로 1년 남짓까지 들어갑니다. 주소를 아는 사람은 이 일정을 볼 수 있으니 주소를 남에게 보내지 마세요.</p>`;
  }
  html += `</section>`;

  const rh = S.list('rhythm').sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  html += `<section class="set-group"><h2>리듬</h2>${rh.map((r) => `<button class="set-row" style="width:100%;text-align:left" data-act="rhythm" data-id="${attr(r.id)}"><span class="k">${esc(r.title)}</span><span class="v">${esc(r.freq === 'monthly' ? `매달 ${r.monthDay}일` : daysText(r.days))} ${esc(r.start || '')}</span></button>`).join('')}
    <div class="set-row"><button class="btn btn-quiet" data-act="rhythm" data-id="">리듬 더하기</button><span></span></div>
    <p class="set-note">기도, 안식, 가정의 시간처럼 먼저 자리 잡아야 할 일입니다. 오늘 화면의 시간선에 옅은 빗금으로 깔립니다.</p></section>`;

  html += `<section class="set-group"><h2>통독</h2><label class="field" style="margin-top:4px"><span>통독 앱 주소</span><input type="url" value="${attr(st.tongdokUrl || '')}" placeholder="https://" data-change="tongdok"></label><p class="set-note">주소를 넣어 두면 오늘 화면에서 통독 앱으로 바로 갈 수 있습니다.</p></section>`;

  html += `<section class="set-group"><h2>자료</h2><div class="set-row"><span class="k">모든 자료를 파일로 내려받기</span><button class="v" data-act="export">내보내기</button></div>
    <div class="set-row"><span class="k">나이테 자료 파일 들여오기</span><label class="v" style="cursor:pointer">가져오기<input type="file" accept=".json,application/json" data-change="import" class="sr"></label></div>
    <p class="set-note">가져온 항목은 같은 항목이 이미 있으면 더 새것만 남깁니다.</p></section>`;
  html += `<p class="credits">이 앱에는 네이버에서 제공한 마루 부리 글꼴과 길형진의 Pretendard 글꼴이 적용되어 있습니다(SIL Open Font License 1.1). 교회력 색은 널리 쓰는 관례를 따랐습니다.<br>나이테 1단계, 2026년 12월</p>`;
  return html;
}

export function daysText(days = []) {
  const s = [...days].sort();
  if (s.length === 7) return '매일';
  if (s.join() === '1,2,3,4,5') return '화~토';
  if (s.join() === '1,2,3,4,5,6') return '화~일';
  return s.map((d) => C.DOW[d]).join(' ');
}
