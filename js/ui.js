// 화면 조각과 작은 도우미
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const attr = esc;

export const ICON = {
  check: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.2 6.4l2.4 2.4 5.2-5.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  plus: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.5v13M3.5 10h13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  plusSmall: '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  // 설정: 나이테처럼 겹친 원
  rings: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="12.4" cy="11.7" r="5.6" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="12.7" cy="11.5" r="2.1" fill="currentColor"/></svg>',
};

export function check(done, act, id, label) {
  return `<button class="ck" data-act="${act}" data-id="${attr(id)}" aria-label="${attr(label)}" aria-pressed="${done ? 'true' : 'false'}">${ICON.check}</button>`;
}

let toastTimer = null;
export function toast(msg) {
  let el = document.querySelector('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 2600);
}

export const plural = (n, word) => `${word} ${n}개`;
