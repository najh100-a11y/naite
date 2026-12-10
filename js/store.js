// 자료 저장소: 기기에 먼저 저장하고, 로그인되어 있으면 Supabase와 맞춘다
import { rest, signedIn } from './supa.js';

const KEY = 'naite.v1';
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2));

let db = { records: {}, dirty: {}, lastPull: null, lastSync: null };
try { const raw = localStorage.getItem(KEY); if (raw) db = { ...db, ...JSON.parse(raw) }; } catch (e) { /* 새로 시작 */ }

const listeners = new Set();
export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
let emitTimer = null;
// 사용자가 직접 고친 때만 알린다(서버에서 받아 온 변경은 빼고)
const editListeners = new Set();
export const onLocalEdit = (fn) => { editListeners.add(fn); return () => editListeners.delete(fn); };
const edited = (kind) => editListeners.forEach((fn) => fn(kind));
function emit() { clearTimeout(emitTimer); emitTimer = setTimeout(() => listeners.forEach((fn) => fn()), 0); }

let saveTimer = null;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { console.warn('save failed', e); } }, 50);
}

const view = (r) => ({ id: r.id, ...r.data });

export function list(kind, filter) {
  const out = [];
  for (const id in db.records) {
    const r = db.records[id];
    if (r.kind !== kind || r.deleted) continue;
    const v = view(r);
    if (!filter || filter(v)) out.push(v);
  }
  return out;
}

export function get(id) { const r = db.records[id]; return r && !r.deleted ? view(r) : null; }

export function put(kind, data, id) {
  id = id || data.id || uid();
  const { id: _drop, ...clean } = data;
  db.records[id] = { id, kind, data: clean, updated_at: new Date().toISOString(), deleted: false };
  db.dirty[id] = true;
  persist(); emit(); queueSync(); edited();
  return id;
}

export function patch(id, partial) {
  const r = db.records[id];
  if (!r) return null;
  return put(r.kind, { ...r.data, ...partial }, id);
}

export function remove(id) {
  const r = db.records[id];
  if (!r) return;
  r.deleted = true;
  r.updated_at = new Date().toISOString();
  db.dirty[id] = true;
  persist(); emit(); queueSync(); edited();
}

// 설정
export const DEFAULT_SETTINGS = {
  notify: {
    morning: { on: true, time: '08:30' },
    evening: { on: true, time: '21:30' },
    weekly: { on: true, dow: 1, time: '09:00' },
    eventLead: 10,
  },
  tongdokUrl: '',
  areas: ['목회', '하나복', '공부', '가정', '몸과 영성'],
  dismissed: {},
};

export function settings() {
  const s = get('settings');
  const base = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  if (!s) return base;
  return { ...base, ...s, notify: { ...base.notify, ...(s.notify || {}),
    morning: { ...base.notify.morning, ...(s.notify?.morning || {}) },
    evening: { ...base.notify.evening, ...(s.notify?.evening || {}) },
    weekly: { ...base.notify.weekly, ...(s.notify?.weekly || {}) } } };
}

export function saveSettings(next) { const { id, ...rest } = next; put('settings', rest, 'settings'); }

// 처음 열 때 넣어 둘 리듬(고쳐 쓰는 예시)
export function seedIfEmpty() {
  if (db.seeded) return;
  if (!list('rhythm').length) {
    put('rhythm', { title: '개인예배', days: [0, 1, 2, 3, 4, 5, 6], start: '06:30', dur: 30, strength: 'strong', remind: false }, 'rhythm-worship');
    // 예시는 아주 오래된 시각으로 둔다: 다른 기기에서 고친 값이 늘 이긴다
    db.records['rhythm-worship'].updated_at = '2000-01-01T00:00:00.000Z';
  }
  db.seeded = true;
  persist();
}

// 동기화
let syncTimer = null;
let syncing = null;
export const syncState = { status: 'idle', error: null };

export function queueSync(delay = 1500) {
  if (!signedIn()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { sync().catch(() => {}); }, delay);
}

export function markAllDirty() {
  for (const id in db.records) db.dirty[id] = true;
  db.lastPull = null;
  persist();
}

export async function sync() {
  if (!signedIn()) return;
  if (syncing) return syncing;
  syncing = (async () => {
    syncState.status = 'syncing'; syncState.error = null; emit();
    try {
      const ids = Object.keys(db.dirty);
      if (ids.length) {
        const rows = ids.map((id) => db.records[id]).filter(Boolean).map((r) => ({ id: r.id, kind: r.kind, data: r.data, updated_at: r.updated_at, deleted: !!r.deleted }));
        for (let i = 0; i < rows.length; i += 200) {
          await rest('planner_records?on_conflict=user_id,id', { method: 'POST', body: rows.slice(i, i + 200), prefer: 'resolution=merge-duplicates,return=minimal' });
        }
        ids.forEach((id) => { if (db.records[id]) delete db.dirty[id]; });
      }
      let more = true, first = true;
      while (more) {
        // 첫 쪽은 5초 겹쳐 받는다: 늦게 끝난 저장을 놓치지 않도록(겹친 것은 아래 비교에서 걸러진다)
        const from = db.lastPull ? (first ? new Date(Date.parse(db.lastPull) - 5000).toISOString() : db.lastPull) : null;
        first = false;
        const since = from ? `&synced_at=gt.${encodeURIComponent(from)}` : '';
        const got = await rest(`planner_records?select=id,kind,data,updated_at,deleted,synced_at${since}&order=synced_at.asc&limit=500`);
        for (const r of got) {
          const local = db.records[r.id];
          const rt = Date.parse(r.updated_at), lt = local ? Date.parse(local.updated_at) : 0;
          if (!local || (!db.dirty[r.id] && rt >= lt) || rt > lt) {
            db.records[r.id] = { id: r.id, kind: r.kind, data: r.data, updated_at: r.updated_at, deleted: r.deleted };
            delete db.dirty[r.id];
          }
          db.lastPull = r.synced_at;
        }
        more = got.length === 500;
      }
      db.lastSync = new Date().toISOString();
      syncState.status = 'ok';
      persist();
    } catch (e) {
      syncState.status = 'error'; syncState.error = e.message;
      throw e;
    } finally {
      syncing = null; emit();
    }
  })();
  return syncing;
}

export const lastSync = () => db.lastSync;

// 자료 파일 들여오기: 없는 항목은 더하고, 있는 항목은 더 새것일 때만 바꾼다
export function importRecords(text) {
  const j = JSON.parse(text);
  const rows = Array.isArray(j) ? j : j.records;
  if (!Array.isArray(rows)) throw new Error('나이테 자료 파일이 아닙니다.');
  let added = 0, updated = 0;
  for (const r of rows) {
    if (!r || !r.id || !r.kind || typeof r.data !== 'object') continue;
    const cur = db.records[r.id];
    const ts = r.updated_at || new Date().toISOString();
    if (cur && Date.parse(cur.updated_at) >= Date.parse(ts)) continue;
    db.records[r.id] = { id: r.id, kind: r.kind, data: r.data, updated_at: ts, deleted: !!r.deleted };
    db.dirty[r.id] = true;
    cur ? updated++ : added++;
  }
  persist(); emit(); queueSync(300);
  return { added, updated };
}

export function exportAll() {
  return JSON.stringify({ exported_at: new Date().toISOString(), records: Object.values(db.records).filter((r) => !r.deleted) }, null, 1);
}
