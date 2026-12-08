// 나이테 알림 발송: pg_cron이 1분마다 부른다(보낼 알림이 있을 때만).
// 때가 된 알림을 집어 사용자의 구독 기기로 Web Push를 보낸다.
import { buildPushRequest, type Subscription, type VapidKeys } from "./webpush.ts";

const BASE = Deno.env.get("SUPABASE_URL")!;
const SUBJECT = "https://najh100-a11y.github.io/naite/";

function serverKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    if (keys && keys.default) return keys.default;
  } catch (_) { /* 옛 방식 키로 */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}
const KEY = serverKey();
const HEADERS: Record<string, string> = { apikey: KEY, "Content-Type": "application/json" };
if (!KEY.startsWith("sb_secret_")) HEADERS.Authorization = `Bearer ${KEY}`;

async function db(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}) {
  const res = await fetch(`${BASE}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: init.prefer ? { ...HEADERS, Prefer: init.prefer } : HEADERS,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`db ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

// 열쇠들은 planner_secrets 표에 있다(RLS로 막혀 있어 서버 키로만 읽힌다)
let secrets: { cron: string; vapid: VapidKeys } | null = null;
async function loadSecrets() {
  if (secrets) return secrets;
  const rows: { name: string; value: any }[] = await db("planner_secrets?select=name,value");
  const get = (n: string) => rows.find((r) => r.name === n)?.value;
  secrets = { cron: get("cron_key"), vapid: { publicKey: get("vapid").publicKey, privateJWK: get("vapid").privateJWK } };
  return secrets;
}

Deno.serve(async (req) => {
  const { cron, vapid } = await loadSecrets();
  if (!cron || req.headers.get("x-cron-key") !== cron) return json({ error: "forbidden" }, 403);

  const now = new Date();
  const since = new Date(now.getTime() - 6 * 3600 * 1000);
  const q = (d: Date) => encodeURIComponent(d.toISOString());

  const due = await db(`planner_push_queue?select=id&sent_at=is.null&fire_at=lte.${q(now)}&fire_at=gte.${q(since)}&order=fire_at.asc&limit=100`);
  if (!due.length) return json({ sent: 0 });

  // 먼저 집어 둔다: 겹쳐 불려도 두 번 보내지 않도록
  const claimed: { id: number; user_id: string; title: string; body: string | null; url: string | null; tag: string | null }[] = await db(
    `planner_push_queue?id=in.(${due.map((r: { id: number }) => r.id).join(",")})&sent_at=is.null&select=id,user_id,title,body,url,tag`,
    { method: "PATCH", body: { sent_at: now.toISOString() }, prefer: "return=representation" },
  );
  if (!claimed.length) return json({ sent: 0 });

  const users = [...new Set(claimed.map((r) => r.user_id))];
  const subs: { id: number; user_id: string; endpoint: string; p256dh: string; auth: string }[] = await db(
    `planner_push_subs?select=id,user_id,endpoint,p256dh,auth&user_id=in.(${users.join(",")})`,
  );

  let sent = 0;
  const gone = new Set<number>();
  for (const row of claimed) {
    const mine = subs.filter((s) => s.user_id === row.user_id && !gone.has(s.id));
    const errors: string[] = [];
    if (!mine.length) errors.push("구독한 기기 없음");
    for (const s of mine) {
      const sub: Subscription = { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } };
      try {
        const r = await buildPushRequest(sub, { title: row.title, body: row.body ?? "", url: row.url ?? "./#/today", tag: row.tag ?? undefined }, vapid, SUBJECT,
          { ttl: 2 * 3600, urgency: "high", topic: row.tag ?? undefined });
        const res = await fetch(r.endpoint, { method: "POST", headers: r.headers, body: r.body });
        if (res.status === 404 || res.status === 410) { gone.add(s.id); errors.push(`구독 만료 ${res.status}`); }
        else if (!res.ok) errors.push(`${res.status} ${(await res.text()).slice(0, 120)}`);
        else { sent++; await res.body?.cancel(); }
      } catch (e) { errors.push(String(e).slice(0, 160)); }
    }
    if (errors.length) await db(`planner_push_queue?id=eq.${row.id}`, { method: "PATCH", body: { error: errors.join("; ") }, prefer: "return=minimal" });
  }
  if (gone.size) await db(`planner_push_subs?id=in.(${[...gone].join(",")})`, { method: "DELETE", prefer: "return=minimal" });
  return json({ claimed: claimed.length, sent, removed: gone.size });
});
