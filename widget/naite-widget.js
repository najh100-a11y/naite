// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-green; icon-glyph: tree;

// 나이테 위젯 (Scriptable)
// 나이테 설정의 '위젯 스크립트 복사'로 받은 것을 그대로 붙여 넣으면 열쇠와 주소가 채워져 있다.
const WIDGET_KEY = '';
const SUPA_URL = '';
const SUPA_KEY = '';
const APP_URL = '';

// ───────── 색 ─────────
const dyn = (l, d) => Color.dynamic(new Color(l), new Color(d));
const C = {
  paper: dyn('#F1F3F0', '#151A1C'),
  ink: dyn('#1E2529', '#E4E8E4'),
  ink2: dyn('#59636A', '#A9B1B3'),
  ink3: dyn('#959DA1', '#6E777B'),
  rule: dyn('#DCE0DA', '#2C3437'),
};
const SEASON = {
  advent: ['#4B4A8B', '#A3A2E2'], gold: ['#84661F', '#D4B266'], green: ['#2E6650', '#86BEA2'],
  lent: ['#6C405F', '#C99ABA'], passion: ['#7C2E3C', '#D98B97'], fire: ['#B1432F', '#EE9178'],
};
const seasonColor = (k, alpha = 1) => { const [l, d] = SEASON[k] || SEASON.green; return Color.dynamic(new Color(l, alpha), new Color(d, alpha)); };

// ───────── 자료 ─────────
const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), 'naite-widget-cache.json');

async function load() {
  if (!WIDGET_KEY || !SUPA_URL) throw new Error('나이테 설정에서 위젯 스크립트를 복사해 붙여 넣어 주세요.');
  let j;
  try {
    const req = new Request(`${SUPA_URL}/rest/v1/rpc/planner_widget_get`);
    req.method = 'POST';
    req.timeoutInterval = 15;
    req.headers = { apikey: SUPA_KEY, 'Content-Type': 'application/json' };
    req.body = JSON.stringify({ p_key: WIDGET_KEY });
    j = await req.loadJSON();
  } catch (e) {
    // 연결이 안 될 때는 마지막으로 받은 요약을 쓴다
    if (fm.fileExists(cachePath)) return JSON.parse(fm.readString(cachePath));
    throw new Error('나이테 서버에 연결하지 못했습니다.');
  }
  if (j && j.payload) { fm.writeString(cachePath, JSON.stringify(j)); return j; }
  if (j === null) {
    if (fm.fileExists(cachePath)) fm.remove(cachePath);
    throw new Error('위젯 열쇠가 맞지 않습니다. 나이테 설정에서 위젯 스크립트를 다시 복사해 붙여 넣어 주세요.');
  }
  if (fm.fileExists(cachePath)) return JSON.parse(fm.readString(cachePath));
  throw new Error((j && j.message) || '자료를 받지 못했습니다.');
}

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toMin = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };

function nextUp(day, now) {
  const nm = now.getHours() * 60 + now.getMinutes();
  return day.timed.find((x) => !x.done && (x.e ? toMin(x.e) : toMin(x.s) + 30) > nm) || null;
}

// ───────── 글자 도우미 ─────────
function text(parent, s, size, color, weight = 'regular', lines = 1) {
  const t = parent.addText(s);
  t.font = weight === 'light' ? Font.lightSystemFont(size) : weight === 'medium' ? Font.mediumSystemFont(size) : weight === 'semibold' ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = lines;
  t.minimumScaleFactor = 0.8;
  return t;
}
function pinRow(parent, p, size) {
  const row = parent.addStack();
  row.centerAlignContent();
  row.spacing = 6;
  const dot = row.addText(p.done ? '●' : '○');
  dot.font = Font.systemFont(size - 3);
  dot.textColor = p.done ? C.ink3 : C.ink2;
  const t = text(row, p.t, size, p.done ? C.ink3 : C.ink);
  return t;
}
const pinCount = (day) => `${day.pins.filter((p) => p.done).length}/${Math.max(3, day.pins.length)}`;
const eventLine = (x) => `${x.s} ${x.t}`;

// ───────── 크기별 ─────────
function small(w, day, now) {
  const sc = seasonColor(day.color);
  text(w, day.dow, 12, C.ink2);
  text(w, day.title, 22, C.ink, 'light');
  text(w, day.lit, 11, sc, 'semibold');
  w.addSpacer();
  if (day.sabbath) { text(w, '안식일', 15, sc, 'medium'); text(w, '할 일을 세지 않는 날', 11, C.ink3); return; }
  const n = nextUp(day, now);
  if (n) { text(w, n.s, 11, C.ink3); text(w, n.t, 13, C.ink, 'medium', 2); }
  else if (day.lordsDay && day.sermon) { text(w, '오늘 설교', 11, C.ink3); text(w, day.sermon.text || '설교', 13, C.ink, 'medium', 2); }
  else { text(w, `오늘의 셋 ${pinCount(day)}`, 12, C.ink2); }
}

function medium(w, day, now) {
  const sc = seasonColor(day.color);
  const row = w.addStack();
  const left = row.addStack();
  left.layoutVertically();
  left.size = new Size(118, 0);
  text(left, day.dow, 12, C.ink2);
  text(left, day.title, 23, C.ink, 'light');
  text(left, day.lit, 11, sc, 'semibold');
  left.addSpacer();
  if (day.word) { const t = text(left, day.word, 34, seasonColor(day.color, 0.28), 'light'); t.minimumScaleFactor = 0.6; }
  row.addSpacer(10);
  const right = row.addStack();
  right.layoutVertically();
  right.spacing = 3;
  if (day.sabbath) {
    text(right, '안식일', 15, sc, 'medium');
    text(right, '오늘은 할 일을 세지 않는 날입니다.', 12, C.ink2, 'regular', 2);
    right.addSpacer();
    const ev = day.timed.filter((x) => x.ev).slice(0, 2);
    ev.forEach((x) => text(right, eventLine(x), 12, C.ink2));
    return;
  }
  const hd = right.addStack();
  text(hd, '오늘의 셋', 11, C.ink3);
  hd.addSpacer();
  text(hd, pinCount(day), 11, C.ink3);
  if (day.pins.length) day.pins.slice(0, 3).forEach((p) => pinRow(right, p, 13));
  else text(right, '아직 정하지 않았습니다', 12, C.ink3);
  right.addSpacer();
  if (day.lordsDay && day.sermon && day.sermon.text) { text(right, `오늘 설교 ${day.sermon.text}`, 12, C.ink2); return; }
  const n = nextUp(day, now);
  if (n) text(right, eventLine(n), 12, C.ink2);
  else if (day.sermon) text(right, `설교 준비 ${day.sermon.done}/${day.sermon.total}`, 12, C.ink3);
}

function large(w, day, now) {
  const sc = seasonColor(day.color);
  const top = w.addStack();
  const tl = top.addStack();
  tl.layoutVertically();
  text(tl, day.dow, 12, C.ink2);
  text(tl, day.title, 26, C.ink, 'light');
  text(tl, [day.lit, day.holiday].filter(Boolean).join(', '), 12, sc, 'semibold');
  top.addSpacer();
  if (day.word) { const t = text(top, day.word, 40, seasonColor(day.color, 0.25), 'light'); t.minimumScaleFactor = 0.6; }
  w.addSpacer(10);

  if (day.sabbath) {
    text(w, '안식일', 18, sc, 'medium');
    text(w, '오늘은 할 일을 세지 않는 날입니다. 알림도 쉽니다.', 13, C.ink2, 'regular', 2);
    w.addSpacer(8);
    day.timed.filter((x) => x.ev).slice(0, 4).forEach((x) => text(w, eventLine(x), 13, C.ink2));
    w.addSpacer();
    return;
  }
  const sec = (title, aside) => { const h = w.addStack(); text(h, title, 12, C.ink3, 'semibold'); h.addSpacer(); if (aside) text(h, aside, 12, C.ink3); w.addSpacer(3); };

  sec('오늘 붙잡을 셋', pinCount(day));
  if (day.pins.length) day.pins.slice(0, 3).forEach((p) => { pinRow(w, p, 14); w.addSpacer(2); });
  else text(w, '아직 정하지 않았습니다', 13, C.ink3);
  w.addSpacer(10);

  const nm = now.getHours() * 60 + now.getMinutes();
  const rest = day.timed.filter((x) => (x.e ? toMin(x.e) : toMin(x.s) + 30) > nm).slice(0, 4);
  const allDay = [...(day.church || []), ...(day.allDay || [])];
  if (rest.length || allDay.length) {
    sec('하루');
    allDay.slice(0, 2).forEach((t) => text(w, t, 13, sc));
    rest.forEach((x) => {
      const r = w.addStack(); r.spacing = 8;
      const tm = text(r, x.s, 12, C.ink3); tm.font = Font.regularMonospacedSystemFont(12);
      text(r, x.t, 13, x.rh ? C.ink3 : x.done ? C.ink3 : C.ink);
      w.addSpacer(2);
    });
    w.addSpacer(10);
  }

  if (day.sermon) {
    sec(day.lordsDay ? '오늘 설교' : '설교 주간', `${day.sermon.done}/${day.sermon.total}`);
    text(w, [day.sermon.text, day.sermon.title].filter(Boolean).join('  ') || '본문을 정하지 않았습니다', 13, C.ink);
    if (!day.lordsDay && day.sermon.today.length) text(w, `오늘은 ${day.sermon.today.join(', ')} 차례`, 12, C.ink2);
  }
  w.addSpacer();
  if (day.week && day.week.length) {
    const left = day.week.filter((p) => !p.done).map((p) => p.t);
    if (left.length) text(w, `이번 주의 셋: ${left.join(', ')}`, 11, C.ink3, 'regular', 2);
  }
}

function accessory(w, fam, day, now) {
  const n = day.sabbath ? null : nextUp(day, now);
  if (fam === 'accessoryInline') { w.addText(day.sabbath ? '안식일' : n ? eventLine(n) : `오늘의 셋 ${pinCount(day)}`); return; }
  if (fam === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true;
    const s = w.addStack(); s.layoutVertically(); s.centerAlignContent();
    const a = s.addText(day.sabbath ? '안식' : pinCount(day)); a.font = Font.semiboldSystemFont(14); a.centerAlignText();
    return;
  }
  const t1 = w.addText(day.sabbath ? '안식일' : n ? eventLine(n) : '다음 일정 없음'); t1.font = Font.semiboldSystemFont(14); t1.lineLimit = 1;
  const t2 = w.addText(`${day.title} ${day.lit}`); t2.font = Font.systemFont(12); t2.lineLimit = 1;
  if (!day.sabbath) { const t3 = w.addText(`오늘의 셋 ${pinCount(day)}${day.sermon ? `, 설교 ${day.sermon.done}/${day.sermon.total}` : ''}`); t3.font = Font.systemFont(12); t3.lineLimit = 1; }
}

function message(w, msg) {
  text(w, '나이테', 13, C.ink2, 'semibold');
  w.addSpacer(6);
  text(w, msg, 12, C.ink2, 'regular', 4);
}

// ───────── 실행 ─────────
const fam = config.widgetFamily || 'medium';
const w = new ListWidget();
const accessoryFam = fam.startsWith('accessory');
if (!accessoryFam) { w.backgroundColor = C.paper; w.setPadding(14, 16, 14, 16); }
if (APP_URL) w.url = APP_URL;
const now = new Date();
try {
  const j = await load();
  const day = (j.payload.days || []).find((d) => d.date === ymd(now));
  if (!day) message(w, '요약이 오래되었습니다. 나이테 앱을 한 번 열면 새로 채워집니다.');
  else if (accessoryFam) accessory(w, fam, day, now);
  else if (fam === 'small') small(w, day, now);
  else if (fam === 'large' || fam === 'extraLarge') large(w, day, now);
  else medium(w, day, now);
  if (day) {
    const nm = now.getHours() * 60 + now.getMinutes();
    const nx = day.timed.find((x) => toMin(x.s) > nm);
    const soon = nx ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, toMin(nx.s) + 1) : null;
    const later = new Date(now.getTime() + 30 * 60 * 1000);
    w.refreshAfterDate = soon && soon < later ? soon : later;
  }
} catch (e) {
  message(w, String(e.message || e));
}

if (config.runsInWidget) Script.setWidget(w);
else if (fam === 'small') await w.presentSmall();
else if (fam === 'large') await w.presentLarge();
else await w.presentMedium();
Script.complete();
