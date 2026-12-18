// site-map: govmap for the projects' site map (owner, 18.12.2026).
//
// govmap serves its aerial photo and its address search only to pages on govmap itself (it checks the Referer), so a
// phone cannot ask it directly. This function asks for the signed-in user, nothing more: it keeps no data, logs no
// place, and passes on only govmap's public basemap tiles and search answers.
//
// POST { action: "search", q }                 -> { results: [{ text, type, x, y }] }   (x, y: EPSG:3857 metres)
// POST { action: "tiles", tiles: [[z,x,y],...] } -> { tiles: [{ z, x, y, jpg: base64 | null }] }  (up to 16, z 15-20,
//                                                     inside Israel only)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") || "https://shemer-test.tail84888c.ts.net,http://127.0.0.1:8080,http://localhost:8080")
  .split(",").map((s) => s.trim()).filter(Boolean);

function cors(req: Request) {
  const o = req.headers.get("Origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

const GOVMAP = { Referer: "https://www.govmap.gov.il/", "User-Agent": "Mozilla/5.0 (Shemer site map)" };
const LAYER = "orto2025me_update";
const MAX_TILES = 16;

// Israel, generously: lat 29.3-33.5, lon 34.0-36.0.
function tileRange(z: number) {
  const n = 2 ** z;
  const tx = (lon: number) => Math.floor((lon + 180) / 360 * n);
  const ty = (lat: number) => {
    const p = lat * Math.PI / 180;
    return Math.floor((1 - Math.log(Math.tan(p) + 1 / Math.cos(p)) / Math.PI) / 2 * n);
  };
  return { x0: tx(34.0), x1: tx(36.0), y0: ty(33.5), y1: ty(29.3) };
}

function b64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function tile(z: number, x: number, y: number): Promise<string | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(`https://basemaps.govmap.gov.il/tms/${LAYER}/${z}/${x}/${y}.jpg`, {
        headers: GOVMAP, signal: AbortSignal.timeout(15_000),
      });
      if (r.ok && (r.headers.get("content-type") ?? "").startsWith("image/")) return b64(await r.arrayBuffer());
      if (r.status === 404) return null;
    } catch { /* one more try */ }
  }
  return null;
}

Deno.serve(async (req: Request) => {
  const h = cors(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  // Signed-in users only (the anon key alone is refused).
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "unauthorized" }, 401);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
  const { data: who, error: whoErr } = await sb.auth.getUser(token);
  if (whoErr || !who?.user) return json({ error: "unauthorized" }, 401);

  let body: { action?: string; q?: unknown; tiles?: unknown };
  try { body = await req.json(); } catch { return json({ error: "bad request" }, 400); }

  if (body.action === "search") {
    const q = typeof body.q === "string" ? body.q.trim().slice(0, 120) : "";
    if (q.length < 2) return json({ results: [] });
    try {
      const r = await fetch("https://www.govmap.gov.il/api/search-service/autocomplete", {
        method: "POST",
        headers: { ...GOVMAP, "Content-Type": "application/json" },
        body: JSON.stringify({ searchText: q, language: "he", isAccurate: false, maxResults: 8 }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) return json({ error: `govmap ${r.status}` }, 502);
      const d = await r.json() as { results?: unknown[]; suggestions?: unknown[] };
      const all = [...(d.results ?? []), ...(d.suggestions ?? [])] as { text?: string; type?: string; shape?: string }[];
      const seen = new Set<string>();
      const results = all.flatMap((it) => {
        const m = /POINT\(\s*([-\d.]+)\s+([-\d.]+)\s*\)/.exec(it.shape ?? "");
        if (!m || !it.text || seen.has(it.text)) return [];
        seen.add(it.text);
        return [{ text: it.text, type: it.type ?? "", x: Number(m[1]), y: Number(m[2]) }];
      }).slice(0, 8);
      return json({ results });
    } catch {
      return json({ error: "govmap did not answer" }, 504);
    }
  }

  if (body.action === "tiles") {
    const list = Array.isArray(body.tiles) ? body.tiles : [];
    if (list.length === 0 || list.length > MAX_TILES) return json({ error: `1-${MAX_TILES} tiles` }, 400);
    const ok = list.every((t) => Array.isArray(t) && t.length === 3 && t.every((n) => Number.isInteger(n)));
    if (!ok) return json({ error: "bad tiles" }, 400);
    for (const [z, x, y] of list as number[][]) {
      if (z < 15 || z > 20) return json({ error: "zoom 15-20" }, 400);
      const r = tileRange(z);
      if (x < r.x0 || x > r.x1 || y < r.y0 || y > r.y1) return json({ error: "outside Israel" }, 400);
    }
    const tiles = await Promise.all((list as number[][]).map(async ([z, x, y]) => ({ z, x, y, jpg: await tile(z, x, y) })));
    return json({ tiles });
  }

  return json({ error: "unknown action" }, 400);
});
