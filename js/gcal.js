// 구글 캘린더 양방향 동기화(서버 함수 planner-gcal이 실제로 맞춘다)
import * as S from './store.js';
import { callFn, signedIn, getSession } from './supa.js';

const KEY = 'naite.gcal';
export const gcalCached = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } };
export const gcalOn = () => signedIn() && !!gcalCached()?.connected;

let fetchedAt = 0;
export async function gcalStatus(force = false) {
  if (!signedIn()) return null;
  if (!force && Date.now() - fetchedAt < 60_000) return gcalCached();
  fetchedAt = Date.now();
  const s = await callFn('planner-gcal/status');
  localStorage.setItem(KEY, JSON.stringify(s));
  return s;
}

export async function gcalConnect() {
  const r = await callFn('planner-gcal/start', { email: getSession()?.user?.email });
  location.href = r.url;
}

let timer = null, running = false;
export function queueGcal(delay = 3000) {
  if (!gcalOn()) return;
  clearTimeout(timer);
  timer = setTimeout(() => { gcalSync().catch((e) => console.warn('gcal', e)); }, delay);
}

// 먼저 이 기기의 변경을 올리고, 서버가 구글과 맞춘 뒤, 바뀐 것을 다시 받는다
export async function gcalSync() {
  if (!gcalOn() || running) return null;
  running = true;
  try {
    await S.sync();
    const r = await callFn('planner-gcal/sync');
    if (r && (r.fromGoogle || r.deletedHere)) await S.sync();
    if (r && r.more) queueGcal(1500);
    fetchedAt = 0;
    return r;
  } finally { running = false; }
}

export async function gcalDisconnect() {
  await callFn('planner-gcal/disconnect');
  localStorage.removeItem(KEY);
  fetchedAt = 0;
}
