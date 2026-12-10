// Supabase 연결: 로그인과 REST 호출만 직접 다룬다(라이브러리 없이)
export const SUPA_URL = 'https://dujqmycvyrcixcqzzynv.supabase.co';
export const SUPA_KEY = 'sb_publishable_3zHFOt3BC_-C8tVSbmdEqw_jqxR0z_L';
const SKEY = 'naite.session';

let session = null;
try { session = JSON.parse(localStorage.getItem(SKEY) || 'null'); } catch (e) { session = null; }

const listeners = new Set();
export const onAuth = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => { try { fn(session); } catch (e) { console.error(e); } });

function save(s) {
  session = s;
  try { s ? localStorage.setItem(SKEY, JSON.stringify(s)) : localStorage.removeItem(SKEY); } catch (e) { /* 저장 공간 없음 */ }
  emit();
}

export const getSession = () => session;
export const signedIn = () => !!(session && session.refresh_token);

function fromToken(j) {
  return {
    access_token: j.access_token,
    refresh_token: j.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + (j.expires_in || 3600),
    user: j.user ? { id: j.user.id, email: j.user.email } : session?.user,
  };
}

async function authPost(path, body, token) {
  const res = await fetch(`${SUPA_URL}/auth/v1/${path}`, {
    method: 'POST',
    headers: { apikey: SUPA_KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body || {}),
  });
  const text = await res.text();
  let j = {};
  try { j = text ? JSON.parse(text) : {}; } catch (e) { j = { msg: text }; }
  if (!res.ok) {
    const msg = j.error_description || j.msg || j.message || j.error || `오류 ${res.status}`;
    throw new Error(authMessage(msg));
  }
  return j;
}

function authMessage(m) {
  const s = String(m).toLowerCase();
  if (s.includes('invalid login')) return '이메일이나 비밀번호가 맞지 않습니다.';
  if (s.includes('email not confirmed')) return '메일함의 확인 링크를 먼저 눌러 주세요.';
  if (s.includes('already registered') || s.includes('already been registered')) return '이미 만든 계정입니다. 로그인해 주세요.';
  if (s.includes('password should be')) return '비밀번호는 6자 이상이어야 합니다.';
  if (s.includes('rate limit')) return '요청이 많아 잠시 막혔습니다. 몇 분 뒤에 다시 해 주세요.';
  if (s.includes('signup') && s.includes('disabled')) return '이 프로젝트에서 새 계정 만들기가 꺼져 있습니다.';
  return m;
}

export async function signIn(email, password) {
  const j = await authPost('token?grant_type=password', { email, password });
  save(fromToken(j));
  return session;
}

export async function signUp(email, password) {
  const back = location.origin + location.pathname;
  const j = await authPost(`signup?redirect_to=${encodeURIComponent(back)}`, { email, password });
  if (j.access_token) { save(fromToken(j)); return { session }; }
  return { needsConfirm: true };
}

export async function signOut() {
  const s = session;
  save(null);
  if (s) { try { await authPost('logout', {}, s.access_token); } catch (e) { /* 이미 만료됨 */ } }
}

let refreshing = null;
async function freshToken() {
  if (!session) return null;
  if (session.expires_at - 60 > Date.now() / 1000) return session.access_token;
  if (!refreshing) {
    refreshing = authPost('token?grant_type=refresh_token', { refresh_token: session.refresh_token })
      .then((j) => { save(fromToken(j)); return session.access_token; })
      .catch((e) => { if (/refresh|invalid|not found/i.test(e.message)) save(null); throw e; })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

export async function rest(path, { method = 'GET', body, prefer } = {}) {
  const token = await freshToken();
  if (!token) throw new Error('로그인이 필요합니다.');
  const headers = { apikey: SUPA_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${SUPA_URL}/rest/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`서버 ${res.status}: ${t.slice(0, 160)}`);
  }
  const t = await res.text();
  return t ? JSON.parse(t) : null;
}

// 서버 함수 부르기(로그인한 사용자 표를 붙여서)
export async function callFn(path, body) {
  const token = await freshToken();
  if (!token) throw new Error('로그인이 필요합니다.');
  const res = await fetch(`${SUPA_URL}/functions/v1/${path}`, {
    method: 'POST',
    headers: { apikey: SUPA_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const t = await res.text();
  let j = null;
  try { j = t ? JSON.parse(t) : null; } catch (e) { j = { error: t.slice(0, 160) }; }
  if (!res.ok) throw new Error((j && j.error) || `서버 ${res.status}`);
  return j;
}
