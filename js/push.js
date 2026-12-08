// 알림: 구독 저장과 예약 목록 올리기. 실제 발송은 Supabase의 planner-push 함수가 1분마다 한다.
import { rest, signedIn } from './supa.js';
import { reminders } from './model.js';
import { settings } from './store.js';

export const VAPID_PUBLIC = 'BMlRdaFd9fBU4lasj5X6v46w9boZOg2YSQi1SA4h2XEMPuqI5JTh26TQKycZ5AEScTyOZemr43_c8T6rlKgIgC4';

export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export function pushState() {
  if (!pushSupported()) return isIOS() && !isStandalone() ? 'install' : 'unsupported';
  if (!signedIn()) return 'login';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission === 'granted' && localStorage.getItem('naite.pushOn') === '1') return 'on';
  return 'off';
}

function keyBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export async function enablePush() {
  if (!pushSupported()) throw new Error(isIOS() ? '홈 화면에 추가한 나이테에서만 알림을 켤 수 있습니다.' : '이 브라우저는 알림을 지원하지 않습니다.');
  if (!signedIn()) throw new Error('알림을 켜려면 먼저 로그인해 주세요.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('알림 허용이 꺼져 있습니다. 아이폰 설정의 알림에서 나이테를 허용해 주세요.');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC) });
  const j = sub.toJSON();
  await rest('planner_push_subs?on_conflict=endpoint', {
    method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
    body: [{ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, ua: navigator.userAgent.slice(0, 200) }],
  });
  localStorage.setItem('naite.pushOn', '1');
  localStorage.removeItem('naite.queueHash');
  await syncReminders(true);
}

export async function disablePush() {
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await rest(`planner_push_subs?endpoint=eq.${encodeURIComponent(sub.endpoint)}`, { method: 'DELETE' }).catch(() => {});
      await sub.unsubscribe();
    }
  } finally {
    localStorage.removeItem('naite.pushOn');
  }
}

export async function sendTest() {
  await rest('planner_push_queue', { method: 'POST', prefer: 'return=minimal', body: [{ fire_at: new Date().toISOString(), title: '나이테', body: '알림이 잘 도착합니다.', url: './#/today', tag: 'test', source: 'test' }] });
}

function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); }

let timer = null;
export function queueReminders(delay = 4000) {
  if (pushState() !== 'on') return;
  clearTimeout(timer);
  timer = setTimeout(() => { syncReminders().catch((e) => console.warn('reminders', e)); }, delay);
}

export async function syncReminders(force = false) {
  if (!signedIn() || localStorage.getItem('naite.pushOn') !== '1') return;
  const rows = reminders(settings());
  const h = hash(JSON.stringify(rows));
  const day = new Date().toDateString();
  if (!force && localStorage.getItem('naite.queueHash') === h + day) return;
  await rest(`planner_push_queue?source=eq.auto&sent_at=is.null`, { method: 'DELETE' });
  if (rows.length) await rest('planner_push_queue', { method: 'POST', prefer: 'return=minimal', body: rows.map((r) => ({ ...r, source: 'auto' })) });
  localStorage.setItem('naite.queueHash', h + day);
}
