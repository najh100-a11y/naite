// 나이테 캘린더 구독 주소: /functions/v1/planner-ics?key=열쇠
// 앱이 올려 둔 iCalendar 글(planner_ics)을 열쇠 해시로 찾아 그대로 내준다. 구글 캘린더나 아이폰 캘린더가 주기적으로 읽어 간다.
const BASE = Deno.env.get("SUPABASE_URL")!;

function serverKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    if (keys && keys.default) return keys.default;
  } catch (_) { /* 옛 방식 키로 */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}
const KEY = serverKey();
const HEADERS: Record<string, string> = { apikey: KEY };
if (!KEY.startsWith("sb_secret_")) HEADERS.Authorization = `Bearer ${KEY}`;

async function sha256hex(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const notFound = () => new Response("not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });

Deno.serve(async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("method not allowed", { status: 405 });
  const url = new URL(req.url);
  let key = url.searchParams.get("key") ?? "";
  if (!key) { const m = url.pathname.match(/([0-9a-f]{32,})(?:\.ics)?$/); if (m) key = m[1]; }
  if (!/^[0-9a-f]{32,128}$/.test(key)) return notFound();
  const hash = await sha256hex(key);
  const res = await fetch(`${BASE}/rest/v1/planner_ics?key_hash=eq.${hash}&select=ics,updated_at`, { headers: HEADERS });
  if (!res.ok) return new Response("error", { status: 502 });
  const rows = await res.json();
  if (!rows.length) return notFound();
  return new Response(req.method === "HEAD" ? null : rows[0].ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="naite.ics"',
      "Cache-Control": "max-age=300",
      "Last-Modified": new Date(rows[0].updated_at).toUTCString(),
    },
  });
});
