// 아래에서 올라오는 시트: 빠른 입력, 항목 고치기, 자리 정하기, 설교 단계, 하루 마감, 주간 미리보기, 리듬, 시즌, 설치 안내
import * as S from './store.js';
import * as M from './model.js';
import * as C from './cal.js';
import { GOALS, STAGES, AREAS, SEASONS } from './data.js';
import { esc, attr, check, toast } from './ui.js';

const { ymd, parse, addDays, dow, monday, fmtDate, SABBATH, LORDS_DAY } = C;
let cur = null;
let root = null;
let onClose = null;

export const isOpen = () => !!cur;
export function initSheets(el, cb) { root = el; onClose = cb; }

export function openSheet(type, ctx = {}) {
  cur = { type, ctx, step: 0, draft: {} };
  INIT[type]?.(cur);
  render(true);
}

export function closeSheet() {
  if (!cur) return;
  cur = null;
  root.classList.remove('enter');
  root.classList.add('closing');
  setTimeout(() => { if (!cur) { root.innerHTML = ''; root.classList.remove('closing'); } }, 170);
  document.documentElement.classList.remove('locked');
  onClose?.();
}

function render(first = false) {
  const old = root.querySelector('.sheet');
  const top = old ? old.scrollTop : 0;
  const body = VIEW[cur.type](cur);
  root.classList.remove('closing');
  root.classList.toggle('enter', first);
  root.innerHTML = `<div class="scrim" data-act="s-close"></div><div class="sheet" role="dialog" aria-modal="true"><div class="in"><div class="grab" aria-hidden="true"></div>${body}</div></div>`;
  document.documentElement.classList.add('locked');
  const sh = root.querySelector('.sheet');
  if (first) { const f = root.querySelector('[autofocus]'); if (f) setTimeout(() => f.focus({ preventScroll: true }), 80); }
  else sh.scrollTop = top;
}

// 시트 안 입력값을 초안에 담는다(name="d.x" 또는 "d.x.y")
function harvest() {
  if (!cur) return;
  root.querySelectorAll('[name^="d."]').forEach((el) => {
    const path = el.name.slice(2).split('.');
    let o = cur.draft;
    while (path.length > 1) { const k = path.shift(); o[k] = o[k] && typeof o[k] === 'object' ? o[k] : {}; o = o[k]; }
    o[path[0]] = el.type === 'checkbox' ? el.checked : el.value;
  });
}
const dv = (k, fb = '') => esc(cur.draft[k] ?? fb);
const chip = (field, val, label, on) => `<button type="button" class="chip${on ? ' on' : ''}" data-act="s-chip" data-field="${field}" data-val="${attr(val)}" aria-pressed="${on}">${esc(label)}</button>`;
const foot = (left, right) => `<div class="sheet-foot"><div>${left || ''}</div><div class="btn-row">${right || ''}</div></div>`;
const todayStr = () => ymd(C.today());
const dayLabel = (d) => { const n = C.diffDays(parse(d), C.today()); return n === 0 ? '오늘' : n === 1 ? '내일' : C.DOW_LONG[dow(parse(d))]; };

// 반복 고르기: 안 함, 매일, 매주, 매달 그리고 언제까지
function repeatFields(d, startDate) {
  const S0 = startDate ? parse(startDate) : C.today();
  const wk = C.DOW_LONG[dow(S0)];
  const nthR = d.keepNth || M.nthRule(ymd(S0));
  let html = `<div class="chip-label">반복</div><div class="chips">${chip('rep', '', '안 함', !d.rep)}${chip('rep', 'weekly', `매주 ${wk}`, d.rep === 'weekly')}${chip('rep', 'daily', '매일', d.rep === 'daily')}${chip('rep', 'monthly', `매달 ${S0.getDate()}일`, d.rep === 'monthly')}${nthR.nth <= 5 ? chip('rep', 'monthlyNth', M.nthLabel(nthR), d.rep === 'monthlyNth') : ''}</div>`;
  if (d.rep) {
    html += `<div class="chip-label">언제까지</div><div class="chips">${chip('endMode', 'never', '계속', d.endMode === 'never')}${chip('endMode', 'count', '횟수로', d.endMode === 'count')}${chip('endMode', 'until', '날짜까지', d.endMode === 'until')}</div>`;
    if (d.endMode === 'count') html += `<label class="field"><span>몇 번</span><input type="number" inputmode="numeric" min="1" max="200" name="d.count" value="${dv('count')}" placeholder="예: 7"></label>`;
    if (d.endMode === 'until') html += `<label class="field"><span>마지막 날</span><input type="date" name="d.until" value="${dv('until')}"></label>`;
  }
  return html;
}
function buildRepeat(d, start) {
  if (!d.rep || !start) return null;
  let until = null, count = null;
  const rule = d.rep === 'monthlyNth' ? (d.keepNth || M.nthRule(start)) : null;
  if (d.endMode === 'count') { count = Math.min(200, Math.max(1, parseInt(d.count, 10) || 1)); until = M.nthDate(start, d.rep, count, rule); }
  else if (d.endMode === 'until' && d.until) until = d.until < start ? start : d.until;
  return rule ? { freq: d.rep, nth: rule.nth, wd: rule.wd, offset: rule.offset || 0, until, count } : { freq: d.rep, until, count };
}

// ───────── 초기값 ─────────
const INIT = {
  quick(c) {
    const t = todayStr(), tm = ymd(addDays(C.today(), 1));
    const d = c.ctx.date;
    let when = c.ctx.where || 'today';
    if (d) when = d === t ? 'today' : d === tm ? 'tomorrow' : 'date';
    c.draft = { title: '', when, date: d || t, start: c.ctx.start || '', end: '', kind: c.ctx.start || c.ctx.timed ? 'event' : 'task', rep: '', endMode: 'never', count: '', until: '' };
  },
  item(c) {
    c.mid = M.masterId(c.ctx.id);
    c.occ = String(c.ctx.id).includes('@') ? String(c.ctx.id).split('@')[1] : null;
    const i = S.get(c.mid);
    if (!i) return;
    const r = i.repeat || {};
    c.draft = { ...i, dur: i.dur ? String(i.dur) : '', remind: i.remind == null ? '' : String(i.remind), to: i.delegate?.to || '', check: i.delegate?.check || '',
      rep: r.freq || '', endMode: r.count ? 'count' : r.until ? 'until' : 'never', count: r.count ? String(r.count) : '', until: r.until || '',
      keepNth: r.freq === 'monthlyNth' ? { nth: r.nth, wd: r.wd, offset: r.offset || 0 } : null };
  },
  place(c) { c.draft = { open: '' }; },
  close(c) {
    const d = c.ctx.date;
    const rv = M.reviewOf('day', d);
    c.draft = { moves: {}, to: {}, thanks: rv?.thanks || '', heavy: rv?.heavy || '' };
    if (rv && !c.ctx.again) c.step = 'view';
  },
  weekly(c) {
    const m = c.ctx.week;
    const rv = M.reviewOf('week', m);
    const pins = M.weekPins(m);
    c.draft = { good: rv?.good || '', change: rv?.change || '', ib: {}, rest: rv?.rest || '', restDay: rv?.restDay || '' };
    for (let k = 0; k < 3; k++) { c.draft['p' + k] = pins[k]?.title || ''; c.draft['w' + k] = pins[k]?.ifthen || ''; c.draft['id' + k] = pins[k]?.id || ''; }
    if (rv && !c.ctx.again) c.step = 'view';
  },
  rhythm(c) {
    const r = c.ctx.id ? S.get(c.ctx.id) : null;
    c.draft = r ? { ...r, freq: r.freq || 'weekly', monthDay: String(r.monthDay || 1), note: r.note || '', days: [...(r.days || [])], dur: String(r.dur || 30) }
      : { title: '', freq: 'weekly', monthDay: '1', note: '', days: [1, 2, 3, 4, 5, 6], start: '06:30', dur: '30', remind: false };
  },
  season(c) {
    const f = S.get('season-' + c.ctx.id)?.focus || [];
    c.draft = { f0: f[0] || '', f1: f[1] || '', f2: f[2] || '' };
  },
};

// ───────── 화면 ─────────
const VIEW = {
  quick(c) {
    const d = c.draft;
    const dated = ['today', 'tomorrow', 'date'].includes(d.when);
    return `<form data-form="s-quick" autocomplete="off">
      <h2>적어 두기</h2>
      <label class="field big"><span class="sr">무엇을</span><input name="d.title" value="${dv('title')}" placeholder="무엇을 할까요" enterkeyhint="done" autofocus required></label>
      <div class="chip-label">언제</div>
      <div class="chips">${chip('when', 'today', '오늘', d.when === 'today')}${chip('when', 'tomorrow', '내일', d.when === 'tomorrow')}${chip('when', 'week', '이번 주', d.when === 'week')}${chip('when', 'date', '날짜 고르기', d.when === 'date')}${chip('when', 'inbox', '모음', d.when === 'inbox')}</div>
      ${d.when === 'date' ? `<label class="field"><span>날짜</span><input type="date" name="d.date" value="${dv('date')}"></label>` : ''}
      ${dated ? `<div class="chip-label">종류</div><div class="chips">${chip('kind', 'task', '할 일', d.kind === 'task')}${chip('kind', 'event', '일정', d.kind === 'event')}</div>
      <div class="pair"><label class="field"><span>시작</span><input type="time" name="d.start" value="${dv('start')}"></label><label class="field"><span>끝</span><input type="time" name="d.end" value="${dv('end')}"></label></div>
      ${repeatFields(d, quickDate(d))}` : ''}
      ${d.when === 'inbox' ? '<p class="mini">언제 할지는 주간 미리보기 때 정합니다.</p>' : ''}
      ${foot('<button type="button" class="btn btn-quiet" data-act="s-close">닫기</button>', '<button class="btn btn-ink" type="submit">담기</button>')}
    </form>`;
  },

  item(c) {
    const d = c.draft;
    if (!d.id) return '<p class="lead">찾을 수 없는 항목입니다.</p>';
    const yr = Number((d.date || todayStr()).slice(0, 4));
    const goals = GOALS.filter((g) => g.year === yr || g.year === yr + 1);
    const durs = [['', '정하지 않음'], ['15', '15분'], ['30', '30분'], ['60', '1시간'], ['90', '1시간 30분'], ['120', '2시간'], ['180', '3시간']];
    return `<form data-form="s-item" autocomplete="off">
      <label class="field big"><span class="sr">제목</span><input name="d.title" value="${dv('title')}" required></label>
      ${c.occ ? `<p class="mini">반복 일정입니다. 여기서 고치면 모든 날에 적용됩니다. ${esc(fmtDate(parse(c.occ), false))} 하루만 빼려면 아래에서 그날만 빼기를 누르세요.</p>` : ''}
      <div class="chips" style="margin-top:14px">${chip('type', 'task', '할 일', d.type !== 'event')}${chip('type', 'event', '일정', d.type === 'event')}</div>
      <div class="pair"><label class="field"><span>${d.rep ? '시작일' : '날짜'}</span><input type="date" name="d.date" value="${dv('date')}"></label><label class="field"><span>장소</span><input name="d.place" value="${dv('place')}"></label></div>
      <div class="pair"><label class="field"><span>시작</span><input type="time" name="d.start" value="${dv('start')}"></label><label class="field"><span>끝</span><input type="time" name="d.end" value="${dv('end')}"></label></div>
      <div class="pair">
        <label class="field"><span>알림</span><select name="d.remind">${[['', '없음'], ['0', '시작할 때'], ['5', '5분 전'], ['10', '10분 전'], ['30', '30분 전'], ['60', '1시간 전'], ['1440', '하루 전']].map(([v, t]) => `<option value="${v}"${d.remind === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        ${d.type !== 'event' ? `<label class="field"><span>걸릴 시간</span><select name="d.dur">${durs.map(([v, t]) => `<option value="${v}"${d.dur === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>` : '<span></span>'}
      </div>
      ${d.gcal && d.gcal.origin === 'google' ? '<p class="mini">구글 캘린더에서 온 일정입니다. 반복은 구글 캘린더에서 정합니다.</p>' : repeatFields(d, d.date)}
      ${d.type !== 'event' && !d.rep ? `<div class="chip-label">붙잡기</div><div class="chips">${chip('pin', '', '없음', !d.pin)}${chip('pin', 'day', '오늘의 셋', d.pin === 'day')}${chip('pin', 'week', '이번 주의 셋', d.pin === 'week')}${chip('evening', d.evening ? '' : '1', '저녁에', !!d.evening)}</div>
      <label class="field"><span>언제, 어디서</span><input name="d.ifthen" value="${dv('ifthen')}" placeholder="예: 수요일 오전, 서재에서"></label>` : ''}
      <div class="chip-label">영역</div><div class="chips">${AREAS.map((a) => chip('area', d.area === a ? '' : a, a, d.area === a)).join('')}</div>
      ${goals.length ? `<label class="field"><span>이어지는 실행계획</span><select name="d.goal"><option value="">없음</option>${goals.map((g) => `<option value="${g.id}"${d.goal === g.id ? ' selected' : ''}>${esc(`${g.year} ${g.dna}: ${g.action}`)}</option>`).join('')}</select></label>` : ''}
      ${d.type !== 'event' ? `<div class="pair"><label class="field"><span>맡긴 사람</span><input name="d.to" value="${dv('to')}"></label><label class="field"><span>확인할 날</span><input type="date" name="d.check" value="${dv('check')}"></label></div>` : ''}
      <label class="field"><span>메모</span><textarea name="d.note" rows="3">${dv('note')}</textarea></label>
      ${c.occ
        ? `<div class="btn-row" style="margin-top:22px;gap:18px"><button type="button" class="btn btn-quiet" data-act="s-skip">${esc(fmtDate(parse(c.occ), false))}만 빼기</button><button type="button" class="btn btn-quiet danger" data-act="s-del">반복 전체 지우기</button></div>`
          + foot('', '<button type="button" class="btn btn-line" data-act="s-close">닫기</button><button class="btn btn-ink" type="submit">저장</button>')
        : foot('<button type="button" class="btn btn-quiet danger" data-act="s-del">지우기</button>', '<button type="button" class="btn btn-line" data-act="s-close">닫기</button><button class="btn btn-ink" type="submit">저장</button>')}
    </form>`;
  },

  place(c) {
    const i = S.get(c.ctx.id);
    if (!i) return '<p class="lead">찾을 수 없는 항목입니다.</p>';
    const t = C.today(), nx = M.nextWorkday(t);
    const o = c.draft.open;
    return `<div class="step">자리 정하기</div><h2>${esc(i.title)}</h2>
      <div style="margin-top:12px">
        <button class="opt" data-act="s-place" data-to="today"><span>오늘</span><span class="v">${fmtDate(t)}</span></button>
        <button class="opt" data-act="s-place" data-to="next"><span>${C.diffDays(nx, t) === 1 ? '내일' : C.DOW_LONG[dow(nx)]}</span><span class="v">${fmtDate(nx)}</span></button>
        <button class="opt" data-act="s-place" data-to="week"><span>이번 주 목록</span><span class="v">${M.weekList(ymd(monday(t))).length} / 10</span></button>
        <button class="opt" data-act="s-chip" data-field="open" data-val="${o === 'date' ? '' : 'date'}"><span>날짜 고르기</span><span class="v"></span></button>
        ${o === 'date' ? `<div class="opt-body"><label class="field"><span>날짜</span><input type="date" name="d.date" value="${dv('date', ymd(addDays(t, 2)))}"></label><div class="btn-row" style="margin-top:12px"><button class="btn btn-ink" data-act="s-place" data-to="date">정하기</button></div></div>` : ''}
        <button class="opt" data-act="s-place" data-to="someday"><span>언젠가</span><span class="v"></span></button>
        <button class="opt" data-act="s-chip" data-field="open" data-val="${o === 'delegate' ? '' : 'delegate'}"><span>맡기기</span><span class="v"></span></button>
        ${o === 'delegate' ? `<div class="opt-body"><div class="pair"><label class="field"><span>누구에게</span><input name="d.to" value="${dv('to')}"></label><label class="field"><span>확인할 날</span><input type="date" name="d.check" value="${dv('check', ymd(addDays(t, 7)))}"></label></div><div class="btn-row" style="margin-top:12px"><button class="btn btn-ink" data-act="s-place" data-to="delegate">맡기기</button></div></div>` : ''}
        <button class="opt" data-act="s-edit" data-id="${attr(i.id)}"><span>자세히 고치기</span><span class="v"></span></button>
        <button class="opt danger" data-act="s-place" data-to="drop"><span>지우기</span><span class="v"></span></button>
      </div>
      ${foot('', '<button class="btn btn-line" data-act="s-close">닫기</button>')}`;
  },

  stages(c) {
    const sun = c.ctx.sunday;
    const s = M.sermonFor(sun) || { stages: {}, text: '', title: '', series: '', focus: '' };
    const D = parse(sun);
    return `<div class="step">${D.getMonth() + 1}월 ${D.getDate()}일 주일</div>
      <h2>${esc(s.text || '본문을 정하지 않았습니다')}</h2>
      ${s.series || s.focus ? `<p class="lead">${esc([s.series, s.focus].filter(Boolean).join(', '))}</p>` : ''}
      <ul class="rows" style="margin-top:8px">${STAGES.map((st) => `<li class="row${s.stages[st.key] ? ' is-done' : ''}">${check(s.stages[st.key], 's-stage', st.key, st.name)}<div class="body"><div class="title">${esc(st.name)}</div></div><div class="meta">${C.DOW_LONG[st.dow]}</div></li>`).join('')}</ul>
      <form data-form="s-sermon" autocomplete="off">
        <label class="field"><span>본문</span><input name="d.text" value="${esc(s.text || '')}" placeholder="예: 미가 6:1-8"></label>
        <label class="field"><span>제목</span><input name="d.title" value="${esc(s.title || '')}"></label>
        ${foot('<button type="button" class="btn btn-quiet" data-act="s-close">닫기</button>', '<button class="btn btn-ink" type="submit">본문과 제목 저장</button>')}
      </form>`;
  },

  close(c) {
    const d = c.ctx.date;
    const all = M.itemsOn(d).filter((i) => i.type !== 'event');
    const done = all.filter((i) => i.done);
    const left = all.filter((i) => !i.done && !i.master);
    const nx = ymd(M.nextWorkday(d));
    const D = parse(d);
    const isSun = dow(D) === LORDS_DAY;
    const sameWeek = ymd(monday(parse(nx))) === ymd(monday(D));
    if (c.step === 'view') {
      const rv = M.reviewOf('day', d);
      return `<div class="step">${fmtDate(D)}</div><h2>마감한 하루</h2>
        <p class="lead">${esc(rv.summary || '')}</p>
        ${rv.thanks ? `<div class="chip-label">감사한 순간</div><p class="quote">${esc(rv.thanks)}</p>` : ''}
        ${rv.heavy ? `<div class="chip-label">무거웠던 순간</div><p class="quote">${esc(rv.heavy)}</p>` : ''}
        ${foot('<button class="btn btn-quiet" data-act="s-again">다시 마감하기</button>', '<button class="btn btn-ink" data-act="s-close">닫기</button>')}`;
    }
    const steps = left.length ? 3 : 2;
    if (c.step === 0) {
      return `<div class="step">하루 마감 1/${steps}</div><h2>오늘 한 일</h2>
        <p class="lead">${all.length ? '끝낸 일에 표시하세요.' : '오늘 적어 둔 할 일이 없습니다.'}</p>
        <ul class="rows">${all.map((i) => `<li class="row${i.done ? ' is-done' : ''}">${check(i.done, 's-toggle', i.id, i.done ? '되돌리기' : '끝냄으로 표시')}<div class="body"><div class="title">${esc(i.title)}</div></div><div class="meta">${i.pin === 'day' ? '오늘의 셋' : ''}</div></li>`).join('')}</ul>
        ${foot('<button class="btn btn-quiet" data-act="s-close">닫기</button>', `<button class="btn btn-ink" data-act="s-next">${done.length ? `${done.length}개 끝냄, 다음` : '다음'}</button>`)}`;
    }
    if (c.step === 1 && left.length) {
      const nxLabel = C.diffDays(parse(nx), D) === 1 ? '내일' : C.DOW_LONG[dow(parse(nx))];
      return `<div class="step">하루 마감 2/${steps}</div><h2>남은 일</h2>
        <p class="lead">남은 일마다 자리를 정합니다. 그냥 두면 ${esc(nxLabel)}로 넘어갑니다.</p>
        ${left.map((i) => {
          const mv = c.draft.moves[i.id] || 'next';
          const ch = (v, l) => `<button type="button" class="chip${mv === v ? ' on' : ''}" data-act="s-move" data-id="${attr(i.id)}" data-val="${v}">${l}</button>`;
          return `<div class="choice-row"><div class="t">${esc(i.title)}</div><div class="chips">${ch('next', nxLabel)}${ch('week', sameWeek ? '이번 주' : '다음 주')}${ch('inbox', '모음')}${ch('delegate', '맡기기')}${ch('drop', '내려놓기')}</div>
          ${mv === 'delegate' ? `<label class="field"><span>누구에게</span><input name="d.to.${attr(i.id)}" value="${esc(c.draft.to[i.id] || '')}"></label>` : ''}</div>`;
        }).join('')}
        ${foot('<button class="btn btn-quiet" data-act="s-back">이전</button>', '<button class="btn btn-ink" data-act="s-next">다음</button>')}`;
    }
    if (c.step === 1 || c.step === 2) {
      return `<div class="step">하루 마감 ${steps}/${steps}</div><h2>돌아보기</h2>
        <p class="lead">한 줄이면 충분합니다. 비워 두어도 됩니다.</p>
        <label class="field"><span>감사한 순간</span><textarea name="d.thanks" rows="2">${dv('thanks')}</textarea></label>
        <label class="field"><span>무거웠던 순간</span><textarea name="d.heavy" rows="2">${dv('heavy')}</textarea></label>
        ${foot('<button class="btn btn-quiet" data-act="s-back">이전</button>', '<button class="btn btn-ink" data-act="s-finish">마감하기</button>')}`;
    }
    // 끝
    return `<div class="done-mark">${isSun ? '안식으로' : '마감'}</div>
      <p class="lead">${esc(c.draft.summary || '')}</p>
      ${isSun ? '<p class="lead">수고하셨습니다. 내일은 안식일입니다.</p>' : ''}
      ${foot('', '<button class="btn btn-ink" data-act="s-close">닫기</button>')}`;
  },

  weekly(c) {
    const m = c.ctx.week, M0 = parse(m);
    const prev = ymd(addDays(M0, -7));
    const sun = ymd(addDays(M0, 6));
    if (c.step === 'view') {
      const rv = M.reviewOf('week', m);
      const pins = M.weekPins(m);
      return `<div class="step">${C.fmtRange(m, sun)}</div><h2>이번 주를 열었습니다</h2>
        ${pins.length ? `<div class="chip-label">이번 주의 셋</div><ul class="rows">${pins.map((i) => `<li class="row${i.done ? ' is-done' : ''}">${check(i.done, 's-toggle', i.id, '끝냄으로 표시')}<div class="body"><div class="title">${esc(i.title)}</div>${i.ifthen ? `<div class="sub">${esc(i.ifthen)}</div>` : ''}</div><span></span></li>`).join('')}</ul>` : ''}
        ${rv.good ? `<div class="chip-label">지난주에 잘된 것</div><p class="quote">${esc(rv.good)}</p>` : ''}
        ${rv.change ? `<div class="chip-label">바꿀 것</div><p class="quote">${esc(rv.change)}</p>` : ''}
        ${rv.rest ? `<div class="chip-label">이번 주의 쉼</div><p class="quote">${esc(rv.rest)}</p>` : ''}
        ${foot('<button class="btn btn-quiet" data-act="s-again">다시 하기</button>', '<button class="btn btn-ink" data-act="s-close">닫기</button>')}`;
    }
    if (c.step === 0) {
      const lastPins = M.weekPins(prev);
      const t0 = parse(prev).getTime(), t1 = M0.getTime();
      const doneN = M.items((i) => i.done && i.doneAt >= t0 && i.doneAt < t1).length;
      return `<div class="step">주간 미리보기 1/4</div><h2>지난주</h2>
        <p class="lead">${C.fmtRange(prev, ymd(addDays(M0, -1)))}. 끝낸 일 ${doneN}개.</p>
        ${lastPins.length ? `<ul class="rows">${lastPins.map((i) => `<li class="row${i.done ? ' is-done' : ''}">${check(i.done, 's-toggle', i.id, '끝냄으로 표시')}<div class="body"><div class="title">${esc(i.title)}</div></div><div class="meta">지난주의 셋</div></li>`).join('')}</ul>` : ''}
        <label class="field"><span>잘된 것</span><textarea name="d.good" rows="2">${dv('good')}</textarea></label>
        <label class="field"><span>바꿀 것</span><textarea name="d.change" rows="2">${dv('change')}</textarea></label>
        ${foot('<button class="btn btn-quiet" data-act="s-close">닫기</button>', '<button class="btn btn-ink" data-act="s-next">다음</button>')}`;
    }
    if (c.step === 1) {
      let scan = '';
      for (let k = 0; k < 7; k++) {
        const D = addDays(M0, k), d = ymd(D), w = dow(D);
        const bits = [];
        const h = C.holidayOf(d); if (h) bits.push(h);
        C.churchOn(d).filter((e) => e.date === d || w === 1).forEach((e) => bits.push(e.title));
        if (w === LORDS_DAY) { const s = M.sermonFor(d); if (s && s.text) bits.push(`설교 ${s.text}`); }
        M.timedOn(d).forEach((i) => bits.push(`${i.start} ${i.title}`));
        scan += `<div><b>${C.DOW[w]} ${D.getDate()}</b><span class="${w === SABBATH ? 'rest' : ''}">${w === SABBATH ? '안식일' + (bits.length ? `, ${esc(bits.join(', '))}` : '') : bits.length ? esc(bits.join(', ')) : '<span class="rest">비어 있음</span>'}</span></div>`;
      }
      const ib = M.inbox();
      const shown = ib.slice(0, 8);
      return `<div class="step">주간 미리보기 2/4</div><h2>이번 주 훑기</h2>
        <p class="lead">${C.fmtRange(m, sun)}</p>
        <div class="scan">${scan}</div>
        ${ib.length ? `<div class="chip-label" style="margin-top:24px">모음에 ${ib.length}개가 있습니다</div>
          ${shown.map((i) => { const v = c.draft.ib[i.id] || 'keep'; const ch = (val, l) => `<button type="button" class="chip${v === val ? ' on' : ''}" data-act="s-ib" data-id="${attr(i.id)}" data-val="${val}">${l}</button>`; return `<div class="choice-row"><div class="t">${esc(i.title)}</div><div class="chips">${ch('week', '이번 주')}${ch('someday', '언젠가')}${ch('keep', '그대로')}</div></div>`; }).join('')}
          ${ib.length > shown.length ? `<p class="mini">나머지 ${ib.length - shown.length}개는 모음 화면에서 정리할 수 있습니다.</p>` : ''}` : ''}
        ${foot('<button class="btn btn-quiet" data-act="s-back">이전</button>', '<button class="btn btn-ink" data-act="s-next">다음</button>')}`;
    }
    if (c.step === 2) {
      const season = C.seasonOf(addDaysStr(m, 1));
      const sug = season ? season.mosaic : [];
      return `<div class="step">주간 미리보기 3/4</div><h2>이번 주의 셋</h2>
        <p class="lead">주일 저녁에 이것만은 이루었다고 말하고 싶은 일 셋입니다. 언제, 어디서 할지까지 정해 두면 실제로 손대기 쉬워집니다.</p>
        ${[0, 1, 2].map((k) => `<div class="slot3"><label class="field big"><span class="sr">${k + 1}번째</span><input name="d.p${k}" value="${dv('p' + k)}" placeholder="${k === 0 ? '가장 중요한 일' : '그다음 일'}"></label><label class="field"><span class="sr">언제, 어디서</span><input name="d.w${k}" value="${dv('w' + k)}" placeholder="언제, 어디서 (예: 수요일 오전, 서재에서)"></label></div>`).join('')}
        ${sug.length ? `<div class="sug"><div class="chip-label">${esc(season.name)} 시즌에서 내려오는 일</div><div class="chips">${sug.map((t) => `<button type="button" class="chip" data-act="s-fill" data-val="${attr(t)}">${esc(t)}</button>`).join('')}</div></div>` : ''}
        ${foot('<button class="btn btn-quiet" data-act="s-back">이전</button>', '<button class="btn btn-ink" data-act="s-next">다음</button>')}`;
    }
    if (c.step === 3) {
      return `<div class="step">주간 미리보기 4/4</div><h2>쉼 하나</h2>
        <p class="lead">안식일 말고도 이번 주에 가족이나 자신을 위해 누릴 쉼을 하나 정합니다. 고른 날의 저녁 목록에 들어갑니다.</p>
        <label class="field big"><span class="sr">쉼</span><input name="d.rest" value="${dv('rest')}" placeholder="예: 아이들과 저녁 산책"></label>
        <div class="chips" style="margin-top:14px">${[1, 2, 3, 4, 5, 6].map((w) => { const d = ymd(addDays(M0, w)); return chip('restDay', d, `${C.DOW[w]} ${addDays(M0, w).getDate()}`, c.draft.restDay === d); }).join('')}</div>
        ${foot('<button class="btn btn-quiet" data-act="s-back">이전</button>', '<button class="btn btn-ink" data-act="s-finish">이번 주 열기</button>')}`;
    }
    return `<div class="done-mark">한 주</div><p class="lead">${esc(c.draft.summary || '')}</p>
      ${foot('', '<button class="btn btn-ink" data-act="s-close">닫기</button>')}`;
  },

  rhythm(c) {
    const d = c.draft;
    const days = d.days.map(Number);
    return `<form data-form="s-rhythm" autocomplete="off">
      <h2>${d.id ? '리듬 고치기' : '새 리듬'}</h2>
      <p class="lead">날마다 또는 주마다 먼저 자리 잡는 시간입니다.</p>
      <label class="field big"><span class="sr">이름</span><input name="d.title" value="${dv('title')}" placeholder="예: 개인예배, 통독, 가족 저녁" required ${d.id ? '' : 'autofocus'}></label>
      <div class="chip-label">되풀이</div>
      <div class="chips">${chip('freq', 'weekly', '매주', d.freq !== 'monthly')}${chip('freq', 'monthly', '매달', d.freq === 'monthly')}</div>
      ${d.freq === 'monthly'
        ? `<label class="field"><span>매달 며칠</span><select name="d.monthDay">${Array.from({ length: 31 }, (_, k) => k + 1).map((n) => `<option value="${n}"${String(d.monthDay) === String(n) ? ' selected' : ''}>${n}일</option>`).join('')}</select></label>${Number(d.monthDay) > 28 ? '<p class="mini">그달에 없는 날이면 말일에 걸립니다.</p>' : ''}`
        : `<div class="chips">${C.DOW.map((n, i) => `<button type="button" class="chip${days.includes(i) ? ' on' : ''}" data-act="s-day" data-val="${i}" aria-pressed="${days.includes(i)}">${n}</button>`).join('')}</div>`}
      <div class="pair"><label class="field"><span>시작</span><input type="time" name="d.start" value="${dv('start')}"></label>
      <label class="field"><span>길이</span><select name="d.dur">${['15', '20', '30', '45', '60', '90', '120'].map((v) => `<option value="${v}"${String(d.dur) === v ? ' selected' : ''}>${C.durText(Number(v))}</option>`).join('')}</select></label></div>
      <label class="field"><span>메모</span><textarea name="d.note" rows="2">${dv('note')}</textarea></label>
      <div class="set-row" style="margin-top:16px"><span class="k">시작할 때 알림</span><button type="button" class="switch${d.remind ? ' on' : ''}" data-act="s-chip" data-field="remind" data-val="${d.remind ? '' : '1'}" role="switch" aria-checked="${!!d.remind}"></button></div>
      ${foot(d.id ? '<button type="button" class="btn btn-quiet danger" data-act="s-del">지우기</button>' : '', '<button type="button" class="btn btn-line" data-act="s-close">닫기</button><button class="btn btn-ink" type="submit">저장</button>')}
    </form>`;
  },

  season(c) {
    const s = SEASONS.find((x) => x.id === c.ctx.id);
    return `<form data-form="s-season" autocomplete="off">
      <div class="step">${C.fmtRange(s.start, s.end)}</div><h2>${esc(s.name)} 시즌에 붙잡을 셋</h2>
      <p class="lead">이 시즌이 끝났을 때 돌아보며 확인할 세 가지입니다.</p>
      ${[0, 1, 2].map((k) => `<label class="field"><span class="sr">${k + 1}번째</span><input name="d.f${k}" value="${dv('f' + k)}"></label>`).join('')}
      <div class="sug"><div class="chip-label">${esc(s.from)}에서 내려오는 일</div><div class="chips">${s.mosaic.map((t) => `<button type="button" class="chip" data-act="s-fill-f" data-val="${attr(t)}">${esc(t)}</button>`).join('')}</div></div>
      ${foot('<button type="button" class="btn btn-quiet" data-act="s-close">닫기</button>', '<button class="btn btn-ink" type="submit">저장</button>')}
    </form>`;
  },

  text(c) {
    return `<h2>${esc(c.ctx.title || '')}</h2>
      <p class="lead">${esc(c.ctx.lead || '')}</p>
      <label class="field"><span class="sr">내용</span><textarea readonly rows="10" style="font-size:12px;font-family:ui-monospace,Menlo,monospace" onfocus="this.select()">${esc(c.ctx.body || '')}</textarea></label>
      ${foot('', '<button class="btn btn-ink" data-act="s-close">닫기</button>')}`;
  },

  install() {
    return `<h2>홈 화면에 추가하기</h2>
      <p class="lead">아이폰에서는 홈 화면에 추가한 웹앱만 알림을 받을 수 있습니다. iOS 16.4 이상이 필요합니다.</p>
      <ol class="steps">
        <li>이 페이지를 Safari에서 엽니다.</li>
        <li>공유 버튼을 누릅니다. 공유 버튼이 보이지 않으면 주소창 옆의 점 세 개 버튼을 먼저 누르면 그 안에 있습니다.</li>
        <li>목록을 내려 ‘홈 화면에 추가’를 누릅니다. 웹 앱으로 여는 스위치가 보이면 켜 둔 채로 오른쪽 위의 ‘추가’를 누릅니다.</li>
        <li>이제 홈 화면의 나이테 아이콘으로 엽니다. 거기서 로그인한 뒤 설정에서 알림을 켭니다.</li>
      </ol>
      ${foot('<button class="btn btn-quiet" data-act="s-dismiss" data-key="install">다시 보지 않기</button>', '<button class="btn btn-ink" data-act="s-close">닫기</button>')}`;
  },
};

const addDaysStr = (d, n) => ymd(addDays(parse(d), n));
function quickDate(d) {
  const t = C.today();
  return d.when === 'today' ? ymd(t) : d.when === 'tomorrow' ? ymd(addDays(t, 1)) : d.when === 'date' ? (d.date || ymd(t)) : null;
}

// ───────── 동작 ─────────
export function sheetAct(act, el) {
  if (!cur && act !== 's-close') return;
  const c = cur;
  switch (act) {
    case 's-close': closeSheet(); return;
    case 's-chip': harvest(); c.draft[el.dataset.field] = el.dataset.val; render(); return;
    case 's-next': harvest(); c.step = c.type === 'close' && c.step === 0 && !hasLeft(c) ? 2 : c.step + 1; render(); return;
    case 's-back': harvest(); c.step = c.type === 'close' && c.step === 2 && !hasLeft(c) ? 0 : Math.max(0, c.step - 1); render(); return;
    case 's-again': c.ctx.again = true; INIT[c.type](c); c.step = 0; render(); return;
    case 's-toggle': M.toggleDone(el.dataset.id); harvest(); render(); return;
    case 's-move': harvest(); c.draft.moves[el.dataset.id] = el.dataset.val; render(); return;
    case 's-ib': harvest(); c.draft.ib[el.dataset.id] = el.dataset.val; render(); return;
    case 's-day': { harvest(); const v = Number(el.dataset.val); const ds = c.draft.days.map(Number); c.draft.days = ds.includes(v) ? ds.filter((x) => x !== v) : [...ds, v].sort(); render(); return; }
    case 's-fill': { harvest(); const k = [0, 1, 2].find((n) => !String(c.draft['p' + n] || '').trim()); if (k == null) { toast('세 칸이 모두 찼습니다'); return; } c.draft['p' + k] = el.dataset.val; render(); return; }
    case 's-fill-f': { harvest(); const k = [0, 1, 2].find((n) => !String(c.draft['f' + n] || '').trim()); if (k == null) { toast('세 칸이 모두 찼습니다'); return; } c.draft['f' + k] = el.dataset.val; render(); return; }
    case 's-stage': { const sun = c.ctx.sunday; const s = M.sermonFor(sun); M.setStage(sun, el.dataset.id, !(s && s.stages[el.dataset.id])); render(); return; }
    case 's-place': harvest(); place(c, el.dataset.to); return;
    case 's-edit': openSheet('item', { id: el.dataset.id }); return;
    case 's-del': return del(c);
    case 's-skip': M.skipOccurrence(c.ctx.id); toast(`${fmtDate(parse(c.occ), false)}만 뺐습니다`); closeSheet(); return;
    case 's-finish': harvest(); return c.type === 'close' ? finishClose(c) : finishWeek(c);
    case 's-dismiss': { const st = S.settings(); S.saveSettings({ ...st, dismissed: { ...(st.dismissed || {}), [el.dataset.key]: true } }); closeSheet(); return; }
  }
}

function hasLeft(c) { return M.itemsOn(c.ctx.date).some((i) => i.type !== 'event' && !i.done && !i.master); }

export function sheetSubmit(form) {
  if (!cur) return;
  harvest();
  const c = cur, d = c.draft;
  const kind = form.dataset.form;
  if (kind === 's-quick') return saveQuick(d);
  if (kind === 's-item') return saveItem(c, d);
  if (kind === 's-sermon') { M.saveSermonText(c.ctx.sunday, d.text.trim(), d.title.trim()); toast('저장했습니다'); render(); return; }
  if (kind === 's-rhythm') return saveRhythm(d);
  if (kind === 's-season') { S.put('season', { focus: [d.f0, d.f1, d.f2].map((x) => x.trim()) }, 'season-' + c.ctx.id); toast('저장했습니다'); closeSheet(); }
}

function saveQuick(d) {
  const title = d.title.trim();
  if (!title) return;
  const st = S.settings();
  const t = C.today();
  const f = { title };
  let where = '';
  if (d.when === 'today') f.date = ymd(t);
  else if (d.when === 'tomorrow') f.date = ymd(addDays(t, 1));
  else if (d.when === 'date') f.date = d.date || ymd(t);
  else if (d.when === 'week') {
    const m = ymd(monday(t));
    if (M.weekList(m).length >= 10) where = '이번 주 목록이 차서 모음에 담았습니다';
    else f.week = m;
  }
  if (f.date) {
    f.type = d.kind;
    const rep = buildRepeat(d, f.date);
    if (rep) f.repeat = rep;
    if (d.start) { f.start = d.start; if (d.end && d.end > d.start) f.end = d.end; if (st.notify.eventLead !== '' && st.notify.eventLead != null) f.remind = Number(st.notify.eventLead); }
  }
  M.newItem(f);
  if (!where && f.repeat) where = `${M.repeatText({ ...f, start0: null })}${f.start ? ` ${f.start}` : ''} 일정으로 담았습니다`;
  if (!where) where = f.date ? `${dayLabel(f.date)}${f.start ? ` ${f.start}` : ''}에 담았습니다` : f.week ? '이번 주 목록에 담았습니다' : '모음에 담았습니다';
  toast(where);
  closeSheet();
}

function saveItem(c, d) {
  const title = d.title.trim();
  if (!title) return;
  const p = {
    title, type: d.type === 'event' ? 'event' : 'task', date: d.date || null, place: d.place.trim() || null,
    start: d.start || null, end: d.start && d.end && d.end > d.start ? d.end : null,
    remind: d.remind === '' ? null : Number(d.remind), note: d.note.trim() || null,
    area: d.area || null, goal: d.goal || null,
  };
  if (p.type === 'task') {
    p.dur = d.dur ? Number(d.dur) : null;
    p.pin = d.pin || null;
    p.evening = !!d.evening;
    p.ifthen = (d.ifthen || '').trim() || null;
    p.delegate = d.to.trim() ? { to: d.to.trim(), check: d.check || null } : null;
  } else { p.pin = null; p.delegate = null; p.dur = null; }
  if (p.pin === 'day' && !p.date) p.date = todayStr();
  if (p.pin === 'week') p.week = c.draft.week || ymd(monday(p.date ? parse(p.date) : C.today()));
  else if (p.date) p.week = null;
  else p.week = c.draft.week || null;
  if (p.date || p.week) p.someday = false;
  if (d.rep && !p.date) p.date = c.occ || todayStr();
  p.repeat = buildRepeat(d, p.date);
  if (p.repeat) { p.pin = null; p.week = null; }
  S.patch(c.mid || c.ctx.id, p);
  toast('저장했습니다');
  closeSheet();
}

function saveRhythm(d) {
  const title = d.title.trim();
  const monthly = d.freq === 'monthly';
  if (!title) { toast('이름을 적어 주세요'); return; }
  if (!monthly && !d.days.length) { toast('요일을 하나 이상 고르세요'); return; }
  const base = d.id ? (S.get(d.id) || {}) : {};
  const { id: _i, ...keep } = base;
  S.put('rhythm', { ...keep, title, freq: monthly ? 'monthly' : 'weekly', days: monthly ? [] : d.days.map(Number), monthDay: monthly ? Number(d.monthDay) || 1 : null,
    start: d.start || null, dur: Number(d.dur) || 30, remind: !!d.remind, note: (d.note || '').trim() || null }, d.id || undefined);
  toast('저장했습니다');
  closeSheet();
}

function del(c) {
  if (c.type === 'item') { S.remove(c.mid || c.ctx.id); toast(c.occ ? '반복 일정을 모두 지웠습니다' : '지웠습니다'); closeSheet(); }
  else if (c.type === 'rhythm' && c.draft.id) { S.remove(c.draft.id); toast('지웠습니다'); closeSheet(); }
}

function place(c, to) {
  const id = c.ctx.id;
  const t = C.today();
  const base = { date: null, week: null, start: null, end: null, pin: null, someday: false, delegate: null };
  let msg = '';
  if (to === 'today') { S.patch(id, { ...base, date: ymd(t) }); msg = '오늘로 옮겼습니다'; }
  else if (to === 'next') { const n = M.nextWorkday(t); S.patch(id, { ...base, date: ymd(n) }); msg = `${dayLabel(ymd(n))}로 옮겼습니다`; }
  else if (to === 'week') {
    const m = ymd(monday(t));
    if (M.weekList(m).length >= 10) { toast('이번 주 목록이 찼습니다'); return; }
    S.patch(id, { ...base, week: m }); msg = '이번 주 목록에 담았습니다';
  }
  else if (to === 'date') { const d = c.draft.date || ymd(addDays(t, 2)); S.patch(id, { ...base, date: d }); msg = `${fmtDate(parse(d), false)}로 옮겼습니다`; }
  else if (to === 'someday') { S.patch(id, { ...base, someday: true }); msg = '언젠가로 옮겼습니다'; }
  else if (to === 'delegate') {
    const who = (c.draft.to || '').trim();
    if (!who) { toast('맡을 사람을 적어 주세요'); return; }
    S.patch(id, { ...base, delegate: { to: who, check: c.draft.check || ymd(addDays(t, 7)) } }); msg = `${who}에게 맡겼습니다`;
  }
  else if (to === 'drop') { S.remove(id); msg = '지웠습니다'; }
  toast(msg);
  closeSheet();
}

function finishClose(c) {
  const d = c.ctx.date;
  const D = parse(d);
  const all = M.itemsOn(d).filter((i) => i.type !== 'event');
  const left = all.filter((i) => !i.done && !i.master);
  const nx = ymd(M.nextWorkday(d));
  const wk = ymd(monday(parse(nx)));
  const counts = { next: 0, week: 0, inbox: 0, delegate: 0, drop: 0 };
  for (const i of left) {
    let mv = c.draft.moves[i.id] || 'next';
    const who = (c.draft.to[i.id] || '').trim();
    if (mv === 'delegate' && !who) mv = 'inbox';
    counts[mv]++;
    const base = { start: null, end: null, pin: null };
    if (mv === 'next') S.patch(i.id, { ...base, date: nx, evening: !!i.evening });
    else if (mv === 'week') S.patch(i.id, { ...base, date: null, week: wk });
    else if (mv === 'inbox') S.patch(i.id, { ...base, date: null, week: null });
    else if (mv === 'delegate') S.patch(i.id, { ...base, date: null, week: null, delegate: { to: who, check: ymd(addDays(D, 7)) } });
    else if (mv === 'drop') S.patch(i.id, { dropped: true });
  }
  const doneN = all.filter((i) => i.done).length;
  const nxLabel = C.diffDays(parse(nx), D) === 1 ? '내일' : C.DOW_LONG[dow(parse(nx))];
  const moved = [
    counts.next && `${nxLabel}로 ${counts.next}개`, counts.week && `${ymd(monday(D)) === wk ? '이번 주' : '다음 주'} 목록으로 ${counts.week}개`,
    counts.inbox && `모음으로 ${counts.inbox}개`, counts.delegate && `맡긴 일 ${counts.delegate}개`, counts.drop && `내려놓은 일 ${counts.drop}개`,
  ].filter(Boolean);
  const summary = `끝낸 일 ${doneN}개.${moved.length ? ` ${moved.join(', ')}.` : ''}`;
  M.saveReview('day', d, { done: doneN, counts, thanks: c.draft.thanks.trim(), heavy: c.draft.heavy.trim(), summary });
  c.draft.summary = summary;
  c.step = 'done';
  render();
}

function finishWeek(c) {
  const m = c.ctx.week, d = c.draft;
  let pinsN = 0;
  for (let k = 0; k < 3; k++) {
    const title = String(d['p' + k] || '').trim();
    const ifthen = String(d['w' + k] || '').trim() || null;
    const id = d['id' + k];
    if (id && S.get(id)) { if (title) { S.patch(id, { title, ifthen }); pinsN++; } }
    else if (title) { M.newItem({ title, ifthen, pin: 'week', week: m }); pinsN++; }
  }
  let ibN = 0;
  for (const [id, v] of Object.entries(d.ib)) {
    if (v === 'week') { S.patch(id, { week: m }); ibN++; }
    else if (v === 'someday') { S.patch(id, { someday: true }); ibN++; }
  }
  const rest = String(d.rest || '').trim();
  const restDay = d.restDay || ymd(addDays(parse(m), 5));
  const prevRv = M.reviewOf('week', m);
  if (rest && (!prevRv || prevRv.rest !== rest || prevRv.restDay !== restDay)) M.newItem({ title: rest, date: restDay, evening: true, area: '가정' });
  const summary = [`이번 주의 셋 ${pinsN}개를 정했습니다.`, ibN ? `모음에서 ${ibN}개를 옮겼습니다.` : '', rest ? `${C.DOW_LONG[dow(parse(restDay))]} 저녁에 쉼이 있습니다.` : ''].filter(Boolean).join(' ');
  M.saveReview('week', m, { good: d.good.trim(), change: d.change.trim(), rest, restDay: rest ? restDay : '', summary });
  c.draft.summary = summary;
  c.step = 'done';
  render();
}
