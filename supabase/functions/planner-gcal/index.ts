// 나이테와 구글 캘린더 양방향 동기화
//   POST /start       로그인한 사용자: 구글 연결 주소를 만든다
//   GET  /callback    구글이 돌려보낸다: 열쇠를 받아 저장하고 첫 동기화
//   POST /sync        로그인한 사용자: 지금 맞추기
//   POST /status      로그인한 사용자: 연결 상태
//   POST /disconnect  로그인한 사용자: 연결 끊기
//   POST /hook        구글 푸시 알림: 바뀐 것이 있으면 바로 맞춘다
//   POST /cron        pg_cron(10분마다): 놓친 것 맞추기와 알림 채널 갱신
// 동기화 대상: 나이테의 '일정'(type=event)과 구글 기본 캘린더의 일정. 할 일과 리듬은 나이테에만 둔다.

const BASE = Deno.env.get("SUPABASE_URL")!;
let CLIENT_ID = Deno.env.get("GOOGLE_CLIENT_ID") ?? "";
let CLIENT_SECRET = Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "";
const REDIRECT = `${BASE}/functions/v1/planner-gcal/callback`;
const HOOK = `${BASE}/functions/v1/planner-gcal/hook`;
const APP_URL = "https://najh100-a11y.github.io/naite/";
const SCOPE = "https://www.googleapis.com/auth/calendar.events";
const GCAL = "https://www.googleapis.com/calendar/v3";
const TZ = "Asia/Seoul";
const MAX_WRITES = 120;

function serverKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    if (keys && keys.default) return keys.default;
  } catch (_) { /* 옛 방식 */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}
const KEY = serverKey();
const SVC: Record<string, string> = { apikey: KEY, "Content-Type": "application/json" };
if (!KEY.startsWith("sb_secret_")) SVC.Authorization = `Bearer ${KEY}`;

async function db(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}) {
  const res = await fetch(`${BASE}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: init.prefer ? { ...SVC, Prefer: init.prefer } : SVC,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const t = await res.text();
  if (!res.ok) throw new Error(`db ${res.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), {
  status, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type" },
});
const redirect = (to: string) => new Response(null, { status: 302, headers: { Location: to } });
const rand = (n = 24) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");

async function userFromJwt(req: Request): Promise<string | null> {
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return null;
  const res = await fetch(`${BASE}/auth/v1/user`, { headers: { apikey: KEY, Authorization: auth } });
  if (!res.ok) return null;
  const u = await res.json();
  return u?.id ?? null;
}

// ───────── 구글 열쇠 ─────────
type Link = { user_id: string; email: string | null; calendar_id: string; refresh_token: string; access_token: string | null; access_exp: string | null;
  channel_id: string | null; channel_resource: string | null; channel_token: string | null; channel_exp: string | null; lock_until: string | null };

async function accessToken(link: Link): Promise<string> {
  if (link.access_token && link.access_exp && Date.parse(link.access_exp) > Date.now() + 60_000) return link.access_token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, refresh_token: link.refresh_token, grant_type: "refresh_token" }),
  });
  const j = await res.json();
  if (!res.ok) {
    const msg = j.error === "invalid_grant" ? "구글 연결이 끊겼습니다. 설정에서 다시 연결해 주세요." : `구글 열쇠 갱신 실패: ${j.error ?? res.status}`;
    await db(`planner_gcal?user_id=eq.${link.user_id}`, { method: "PATCH", body: { last_error: msg }, prefer: "return=minimal" });
    throw new Error(msg);
  }
  link.access_token = j.access_token;
  link.access_exp = new Date(Date.now() + (j.expires_in ?? 3600) * 1000).toISOString();
  await db(`planner_gcal?user_id=eq.${link.user_id}`, { method: "PATCH", body: { access_token: link.access_token, access_exp: link.access_exp }, prefer: "return=minimal" });
  return link.access_token!;
}

async function g(link: Link, path: string, init: { method?: string; body?: unknown } = {}) {
  const token = await accessToken(link);
  const res = await fetch(`${GCAL}${path}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const t = await res.text();
  return { status: res.status, ok: res.ok, data: t ? JSON.parse(t) : null };
}

// ───────── 나이테 일정과 구글 일정 사이 바꾸기 ─────────
type Data = Record<string, any>;
const WD = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDay = (s: string, n: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };
const toMin = (hm: string) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };
const fromMin = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
// 한국 시각(일광절약 없음, UTC+9)
function kst(iso: string) { const d = new Date(Date.parse(iso) + 9 * 3600_000); return { date: ymd(d), hm: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` }; }

function hashOf(d: Data, deleted = false): string {
  const s = JSON.stringify([d.title ?? "", d.type ?? "", d.date ?? "", d.start ?? "", d.end ?? "", d.place ?? "", d.note ?? "", d.repeat ?? null, d.skip ?? [], !!d.dropped, deleted]);
  let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return String(h >>> 0);
}

function rrule(d: Data): string[] {
  const r = d.repeat;
  if (!r) return [];
  let rule = "";
  if (r.freq === "daily") rule = "FREQ=DAILY";
  else if (r.freq === "weekly") rule = "FREQ=WEEKLY";
  else if (r.freq === "monthly") rule = `FREQ=MONTHLY;BYMONTHDAY=${Number(d.date.slice(8, 10))}`;
  else if (r.freq === "monthlyNth") {
    const off = r.offset || 0;
    if (!off) rule = `FREQ=MONTHLY;BYDAY=${r.nth}${WD[r.wd]}`;
    else {
      const lo = (r.nth - 1) * 7 + 1 + off, hi = r.nth * 7 + off;
      const days = []; for (let k = lo; k <= Math.min(hi, 31); k++) days.push(k);
      rule = `FREQ=MONTHLY;BYDAY=${WD[(r.wd + off) % 7]};BYMONTHDAY=${days.join(",")}`;
    }
  } else return [];
  if (r.until) {
    if (d.start) { const u = new Date(Date.parse(`${r.until}T23:59:59+09:00`)); rule += `;UNTIL=${u.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`; }
    else rule += `;UNTIL=${r.until.replace(/-/g, "")}`;
  }
  const out = [`RRULE:${rule}`];
  for (const s of d.skip ?? []) out.push(d.start ? `EXDATE;TZID=${TZ}:${s.replace(/-/g, "")}T${d.start.replace(":", "")}00` : `EXDATE;VALUE=DATE:${s.replace(/-/g, "")}`);
  return out;
}

function toGoogle(id: string, d: Data, origin: "app" | "google") {
  const body: Data = { summary: d.title || "(제목 없음)", location: d.place || "", description: d.note || "" };
  if (d.start) {
    const end = d.end && d.end > d.start ? d.end : fromMin(Math.min(toMin(d.start) + 60, 23 * 60 + 59));
    body.start = { dateTime: `${d.date}T${d.start}:00`, timeZone: TZ };
    body.end = { dateTime: `${d.date}T${end}:00`, timeZone: TZ };
  } else {
    body.start = { date: d.date };
    body.end = { date: d.endDate && d.endDate > d.date ? addDay(d.endDate, 1) : addDay(d.date, 1) };
  }
  if (origin === "app") {
    body.extendedProperties = { private: { naiteId: id } };
    const rec = rrule(d);
    if (rec.length) body.recurrence = rec;
    // 나이테가 알림을 보내는 일정은 구글 알림을 꺼서 두 번 울리지 않게 한다
    if (d.remind != null && d.remind !== "") body.reminders = { useDefault: false, overrides: [] };
  }
  return body;
}

function stripHtml(s: string) {
  return s.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").trim();
}

function fromGoogle(ev: Data): Data {
  const f: Data = { title: ev.summary || "(제목 없음)", type: "event", place: ev.location || null, note: ev.description ? stripHtml(ev.description) : null };
  if (ev.start?.dateTime) {
    const s = kst(ev.start.dateTime), e = ev.end?.dateTime ? kst(ev.end.dateTime) : null;
    f.date = s.date; f.start = s.hm;
    f.end = e ? (e.date === s.date ? e.hm : "23:59") : null;
    if (f.end && f.end <= f.start) f.end = null;
    f.endDate = null;
  } else {
    f.date = ev.start?.date; f.start = null; f.end = null;
    const last = ev.end?.date ? addDay(ev.end.date, -1) : f.date;
    f.endDate = last > f.date ? last : null;
  }
  return f;
}

// ───────── 동기화 ─────────
type Rec = { id: string; data: Data; deleted: boolean; updated_at: string };
type MapRow = { user_id: string; naite_id: string; gcal_id: string; origin: "app" | "google"; hash: string | null; gupdated: string | null };

async function lock(uid: string): Promise<Link | null> {
  const until = new Date(Date.now() + 90_000).toISOString();
  const now = new Date().toISOString();
  const rows = await db(`planner_gcal?user_id=eq.${uid}&or=(lock_until.is.null,lock_until.lt.${encodeURIComponent(`"${now}"`)})`, { method: "PATCH", body: { lock_until: until }, prefer: "return=representation" });
  return rows && rows[0] ? rows[0] : null;
}
const unlock = (uid: string, extra: Data = {}) => db(`planner_gcal?user_id=eq.${uid}`, { method: "PATCH", body: { lock_until: null, updated_at: new Date().toISOString(), ...extra }, prefer: "return=minimal" });

async function syncUser(uid: string) {
  const link = await lock(uid);
  if (!link) return { busy: true };
  const stats = { fromGoogle: 0, toGoogle: 0, deletedHere: 0, deletedThere: 0 };
  const recWrites = new Map<string, Data>();
  const mapUpserts = new Map<string, MapRow>();
  const mapDeletes = new Set<string>();
  const persist = async () => {
    if (recWrites.size) await db("planner_records?on_conflict=user_id,id", { method: "POST", body: [...recWrites.values()], prefer: "resolution=merge-duplicates,return=minimal" });
    if (mapDeletes.size) await db(`planner_gcal_map?user_id=eq.${uid}&naite_id=in.(${[...mapDeletes].map((x) => `"${x.replace(/"/g, '\\"')}"`).join(",")})`, { method: "DELETE", prefer: "return=minimal" });
    if (mapUpserts.size) await db("planner_gcal_map?on_conflict=user_id,naite_id", { method: "POST", body: [...mapUpserts.values()], prefer: "resolution=merge-duplicates,return=minimal" });
  };
  try {
    const recRows: (Rec & { kind: string })[] = await db(`planner_records?user_id=eq.${uid}&select=id,kind,data,deleted,updated_at&or=(kind.eq.item,id.eq.settings)`);
    const settings = recRows.find((r) => r.id === "settings")?.data ?? {};
    const lead = settings?.notify?.eventLead;
    const recs = new Map<string, Rec>(recRows.filter((r) => r.kind === "item").map((r) => [r.id, r]));
    const maps: MapRow[] = await db(`planner_gcal_map?user_id=eq.${uid}&select=*`);
    const byNaite = new Map(maps.map((m) => [m.naite_id, m]));
    const byGcal = new Map(maps.map((m) => [m.gcal_id, m]));
    const now = new Date().toISOString();
    const writeRec = (id: string, data: Data, deleted = false) => {
      recWrites.set(id, { user_id: uid, id, kind: "item", data, deleted, updated_at: now });
      recs.set(id, { id, data, deleted, updated_at: now });
    };
    const setMap = (m: MapRow) => { byNaite.set(m.naite_id, m); byGcal.set(m.gcal_id, m); mapUpserts.set(m.naite_id, m); mapDeletes.delete(m.naite_id); };
    const dropMap = (m: MapRow) => { byNaite.delete(m.naite_id); byGcal.delete(m.gcal_id); mapUpserts.delete(m.naite_id); mapDeletes.add(m.naite_id); };

    // 1) 구글에서 나이테로
    const winStart = new Date(Date.now() - 30 * 86400_000), winEnd = new Date(Date.now() + 400 * 86400_000);
    const wS = kst(winStart.toISOString()).date, wE = kst(winEnd.toISOString()).date;
    const events: Data[] = [];
    let pageToken = "";
    for (let page = 0; page < 10; page++) {
      const q = new URLSearchParams({ singleEvents: "true", timeMin: winStart.toISOString(), timeMax: winEnd.toISOString(), maxResults: "2500", showDeleted: "false",
        fields: "items(id,status,summary,description,location,start,end,updated,recurringEventId,extendedProperties,eventType),nextPageToken" });
      if (pageToken) q.set("pageToken", pageToken);
      const r = await g(link, `/calendars/${encodeURIComponent(link.calendar_id)}/events?${q}`);
      if (!r.ok) throw new Error(`구글 일정 읽기 실패 ${r.status}`);
      events.push(...(r.data.items ?? []));
      pageToken = r.data.nextPageToken ?? "";
      if (!pageToken) break;
    }
    const seenG = new Set<string>(), seenApp = new Set<string>();
    for (const ev of events) {
      if (ev.status === "cancelled") continue;
      if (ev.eventType && !["default", "fromGmail"].includes(ev.eventType)) continue;
      const nid = ev.extendedProperties?.private?.naiteId as string | undefined;
      if (nid) {
        seenApp.add(nid);
        if (ev.recurringEventId) continue; // 나이테 반복 일정의 회차: 나이테가 기준
        const m = byNaite.get(nid), rec = recs.get(nid);
        if (!rec) continue;
        if (!m) { setMap({ user_id: uid, naite_id: nid, gcal_id: ev.id, origin: "app", hash: hashOf(rec.data, rec.deleted), gupdated: ev.updated }); continue; }
        if (ev.updated !== m.gupdated && !rec.deleted) {
          const data = { ...rec.data, ...fromGoogle(ev) };
          if (rec.data.repeat) { data.date = rec.data.date; } // 반복의 시작일은 나이테 기준
          if (hashOf(data) !== hashOf(rec.data)) { writeRec(nid, data); stats.fromGoogle++; }
          setMap({ ...m, hash: hashOf(data), gupdated: ev.updated });
        }
        continue;
      }
      seenG.add(ev.id);
      const m = byGcal.get(ev.id);
      const f = fromGoogle(ev);
      if (!f.date) continue;
      if (!m) {
        const id = `g-${ev.id}`.slice(0, 120);
        const old = recs.get(id);
        const data = old && !old.deleted ? { ...old.data, ...f } : { ...f, done: false, pin: null, created: Date.now(), remind: lead === "" || lead === null ? null : typeof lead === "number" ? lead : 10, gcal: { origin: "google" } };
        writeRec(id, data);
        setMap({ user_id: uid, naite_id: id, gcal_id: ev.id, origin: "google", hash: hashOf(data), gupdated: ev.updated });
        stats.fromGoogle++;
      } else if (ev.updated !== m.gupdated) {
        const rec = recs.get(m.naite_id);
        if (rec && !rec.deleted) {
          const data = { ...rec.data, ...f };
          if (hashOf(data) !== hashOf(rec.data)) { writeRec(m.naite_id, data); stats.fromGoogle++; }
          setMap({ ...m, hash: hashOf(data), gupdated: ev.updated });
        }
      }
    }
    // 구글에서 지운 일정은 나이테에서도 지운다(읽은 기간 안의 것만)
    for (const m of [...byNaite.values()]) {
      const rec = recs.get(m.naite_id);
      if (!rec || rec.deleted) continue;
      const d = rec.data;
      if (!d.date || d.date < wS || d.date > wE) continue;
      const gone = m.origin === "google" ? !seenG.has(m.gcal_id) : (!d.repeat && !seenApp.has(m.naite_id));
      if (gone) { writeRec(m.naite_id, { ...d }, true); dropMap(m); stats.deletedHere++; }
    }

    // 2) 나이테에서 구글로
    let writes = 0;
    for (const rec of recs.values()) {
      if (writes >= MAX_WRITES) break;
      const d = rec.data;
      const m = byNaite.get(rec.id);
      if (d.repeat && m?.origin === "google" && !rec.deleted) continue; // 구글 일정에 나이테 반복을 붙인 경우는 건드리지 않는다
      const eligible = !rec.deleted && !d.dropped && d.type === "event" && !!d.date;
      if (eligible) {
        const h = hashOf(d);
        if (m && m.hash === h) continue;
        const origin = m?.origin ?? "app";
        const body = toGoogle(rec.id, d, origin);
        let r;
        if (m) {
          r = await g(link, `/calendars/${encodeURIComponent(link.calendar_id)}/events/${encodeURIComponent(m.gcal_id)}`, { method: "PATCH", body });
          if (r.status === 404 || r.status === 410) { dropMap(m); r = null; }
        }
        if (!r) {
          if (origin === "google") continue; // 구글에서 사라진 구글 일정은 다시 만들지 않는다
          r = await g(link, `/calendars/${encodeURIComponent(link.calendar_id)}/events`, { method: "POST", body: toGoogle(rec.id, d, "app") });
        }
        writes++;
        if (!r.ok) throw new Error(`구글에 쓰기 실패 ${r.status} ${JSON.stringify(r.data?.error?.message ?? "")}`);
        setMap({ user_id: uid, naite_id: rec.id, gcal_id: r.data.id, origin: m?.origin ?? "app", hash: h, gupdated: r.data.updated });
        stats.toGoogle++;
      } else if (m) {
        const r = await g(link, `/calendars/${encodeURIComponent(link.calendar_id)}/events/${encodeURIComponent(m.gcal_id)}`, { method: "DELETE" });
        writes++;
        if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error(`구글에서 지우기 실패 ${r.status}`);
        dropMap(m);
        stats.deletedThere++;
      }
    }
    // 맵에만 남은 것(기록 자체가 없는 것)도 구글에서 지운다
    for (const m of [...byNaite.values()]) {
      if (recs.has(m.naite_id) || writes >= MAX_WRITES) continue;
      await g(link, `/calendars/${encodeURIComponent(link.calendar_id)}/events/${encodeURIComponent(m.gcal_id)}`, { method: "DELETE" });
      writes++; dropMap(m); stats.deletedThere++;
    }

    // 3) 저장
    await persist();
    await unlock(uid, { pulled_at: new Date().toISOString(), last_error: null });
    return { ok: true, ...stats, more: writes >= MAX_WRITES };
  } catch (e) {
    await persist().catch((x) => console.error("persist", x));
    await unlock(uid, { last_error: String((e as Error).message ?? e).slice(0, 300) }).catch(() => {});
    throw e;
  }
}

// ───────── 알림 채널 ─────────
async function startWatch(link: Link) {
  const id = crypto.randomUUID(), token = rand(16);
  const r = await g(link, `/calendars/${encodeURIComponent(link.calendar_id)}/events/watch`, { method: "POST", body: { id, type: "web_hook", address: HOOK, token, expiration: Date.now() + 7 * 86400_000 } });
  if (!r.ok) throw new Error(`구글 알림 채널 만들기 실패 ${r.status}`);
  const old = { id: link.channel_id, res: link.channel_resource };
  const exp = r.data.expiration ? new Date(Number(r.data.expiration)).toISOString() : new Date(Date.now() + 6 * 86400_000).toISOString();
  await db(`planner_gcal?user_id=eq.${link.user_id}`, { method: "PATCH", body: { channel_id: id, channel_resource: r.data.resourceId, channel_token: token, channel_exp: exp }, prefer: "return=minimal" });
  if (old.id && old.res) await g(link, "/channels/stop", { method: "POST", body: { id: old.id, resourceId: old.res } }).catch(() => {});
}

async function cronKey(): Promise<string> {
  const rows = await db("planner_secrets?name=eq.cron_key&select=value");
  return rows?.[0]?.value ?? "";
}

// 구글 클라이언트 정보: 함수 비밀값이 없으면 planner_secrets(서버 키로만 읽히는 표)에서 읽는다
async function loadConfig() {
  if (CLIENT_ID && CLIENT_SECRET) return;
  const rows: { name: string; value: string }[] = await db("planner_secrets?name=in.(google_client_id,google_client_secret)&select=name,value");
  CLIENT_ID = CLIENT_ID || (rows.find((r) => r.name === "google_client_id")?.value ?? "");
  CLIENT_SECRET = CLIENT_SECRET || (rows.find((r) => r.name === "google_client_secret")?.value ?? "");
}

// ───────── 길잡이 ─────────
Deno.serve(async (req) => {
  await loadConfig().catch((e) => console.error("config", e));
  const url = new URL(req.url);
  const route = url.pathname.split("/").filter(Boolean).pop() ?? "";
  if (req.method === "OPTIONS") return json({});
  try {
    if (route === "callback") {
      const back = (q: string) => redirect(`${APP_URL}#/settings?${q}`);
      const err = url.searchParams.get("error");
      if (err) return back(`gcal=error&m=${encodeURIComponent(err === "access_denied" ? "연결을 취소했습니다" : err)}`);
      const code = url.searchParams.get("code") ?? "", state = url.searchParams.get("state") ?? "";
      const rows = await db(`planner_gcal_oauth?nonce=eq.${encodeURIComponent(state)}&select=user_id,created_at`);
      await db(`planner_gcal_oauth?nonce=eq.${encodeURIComponent(state)}`, { method: "DELETE", prefer: "return=minimal" });
      if (!rows?.length || Date.now() - Date.parse(rows[0].created_at) > 20 * 60_000) return back("gcal=error&m=" + encodeURIComponent("연결 요청이 오래되었습니다. 다시 눌러 주세요"));
      const uid = rows[0].user_id;
      const tr = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: REDIRECT, grant_type: "authorization_code" }),
      });
      const tj = await tr.json();
      if (!tr.ok || !tj.refresh_token) return back("gcal=error&m=" + encodeURIComponent(`구글 열쇠를 받지 못했습니다(${tj.error ?? "refresh_token 없음"})`));
      if (!String(tj.scope ?? "").includes("calendar.events")) return back("gcal=error&m=" + encodeURIComponent("캘린더 권한에 체크해야 합니다. 다시 연결해 주세요"));
      const row = { user_id: uid, refresh_token: tj.refresh_token, access_token: tj.access_token, access_exp: new Date(Date.now() + (tj.expires_in ?? 3600) * 1000).toISOString(),
        calendar_id: "primary", last_error: null, lock_until: null, updated_at: new Date().toISOString() };
      await db("planner_gcal?on_conflict=user_id", { method: "POST", body: [row], prefer: "resolution=merge-duplicates,return=minimal" });
      const link: Link = (await db(`planner_gcal?user_id=eq.${uid}&select=*`))[0];
      const cal = await g(link, `/calendars/primary`);
      if (cal.ok) await db(`planner_gcal?user_id=eq.${uid}`, { method: "PATCH", body: { email: cal.data.id }, prefer: "return=minimal" });
      await startWatch(link).catch((e) => console.error(e));
      await syncUser(uid).catch((e) => console.error(e));
      return back("gcal=ok");
    }

    if (route === "hook") {
      const cid = req.headers.get("x-goog-channel-id") ?? "", tok = req.headers.get("x-goog-channel-token") ?? "";
      const state = req.headers.get("x-goog-resource-state") ?? "";
      if (!cid) return new Response("", { status: 200 });
      const rows = await db(`planner_gcal?channel_id=eq.${encodeURIComponent(cid)}&select=user_id,channel_token`);
      if (!rows?.length || rows[0].channel_token !== tok) return new Response("", { status: 200 });
      if (state !== "sync") await syncUser(rows[0].user_id).catch((e) => console.error(e));
      return new Response("", { status: 200 });
    }

    if (route === "cron") {
      if (req.headers.get("x-cron-key") !== (await cronKey())) return json({ error: "forbidden" }, 403);
      const links: Link[] = await db("planner_gcal?select=*");
      const out = [];
      for (const link of links) {
        try {
          if (!link.channel_exp || Date.parse(link.channel_exp) < Date.now() + 36 * 3600_000) await startWatch(link);
          out.push(await syncUser(link.user_id));
        } catch (e) { out.push({ error: String(e) }); }
      }
      return json({ users: links.length, out });
    }

    // 아래는 로그인한 사용자만
    const uid = await userFromJwt(req);
    if (!uid) return json({ error: "로그인이 필요합니다." }, 401);

    if (route === "start") {
      if (!CLIENT_ID || !CLIENT_SECRET) return json({ error: "구글 앱 정보가 아직 서버에 없습니다." }, 503);
      const nonce = rand(24);
      await db("planner_gcal_oauth", { method: "POST", body: [{ nonce, user_id: uid }], prefer: "return=minimal" });
      const q = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: "code", scope: SCOPE, access_type: "offline", prompt: "consent", include_granted_scopes: "true", state: nonce });
      const hint = (await req.json().catch(() => ({})))?.email;
      if (hint) q.set("login_hint", hint);
      return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` });
    }
    if (route === "status") {
      const rows = await db(`planner_gcal?user_id=eq.${uid}&select=email,pulled_at,last_error,channel_exp`);
      return json(rows?.length ? { connected: true, ...rows[0] } : { connected: false, ready: !!(CLIENT_ID && CLIENT_SECRET) });
    }
    if (route === "sync") {
      const rows = await db(`planner_gcal?user_id=eq.${uid}&select=user_id`);
      if (!rows?.length) return json({ connected: false });
      return json(await syncUser(uid));
    }
    if (route === "disconnect") {
      const rows: Link[] = await db(`planner_gcal?user_id=eq.${uid}&select=*`);
      if (rows?.length) {
        const link = rows[0];
        if (link.channel_id && link.channel_resource) await g(link, "/channels/stop", { method: "POST", body: { id: link.channel_id, resourceId: link.channel_resource } }).catch(() => {});
        await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(link.refresh_token)}`, { method: "POST" }).catch(() => {});
        await db(`planner_gcal_map?user_id=eq.${uid}`, { method: "DELETE", prefer: "return=minimal" });
        await db(`planner_gcal?user_id=eq.${uid}`, { method: "DELETE", prefer: "return=minimal" });
      }
      return json({ ok: true });
    }
    return json({ error: "not found" }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: String((e as Error).message ?? e).slice(0, 300) }, 500);
  }
});
