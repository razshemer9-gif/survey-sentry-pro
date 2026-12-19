// files-r2: short-lived links to Cloudflare R2 for one file at a time (owner, 7.12.2026; TEST only for now).
//
// R2 holds a file only while it travels (docs: SHEMER CAD\docs\SHEMER_R2_TRANSIT_2026-12-07.md). The R2 keys are
// secrets of this function and nowhere else: never in the app, the bridge, git or a log. Every request is checked
// first by the database, as the caller (projects.r2_authorize): who may move which file, and the monthly ceilings.
//
// POST { action, file_id, ... }
//   put       -> single upload link (R2 checks the sha256 itself), or a multipart upload for big files; resumable:
//                pass upload_id again and only the parts not yet in R2 get links
//   complete  -> after the upload: R2 must hold the object at the exact size; then the database marks it uploaded
//   get       -> download link (15 minutes)
//   delete    -> delete from R2 (the database allows it only after the PC confirmed the file, or for a removed one)
//   exists    -> is the object still in R2 (the 30-day rule may have removed it)
//   health    -> owner / PC only: are the secrets set and does R2 answer

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { AwsClient } from "npm:aws4fetch@1.0.20";

const LINK_SECONDS = 900;
const SINGLE_MAX = 16 * 1024 * 1024;     // up to 16 MB: one request; above: 8 MB parts that survive a cut
const PART = 8 * 1024 * 1024;
// Allowed site addresses: the secret ALLOWED_ORIGINS (comma-separated) on each project; TEST keeps its own default.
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

const env = (k: string) => Deno.env.get(k) ?? "";
const R2 = { id: env("R2_ACCESS_KEY_ID"), secret: env("R2_SECRET_ACCESS_KEY"), endpoint: env("R2_ENDPOINT").replace(/\/+$/, ""), bucket: env("R2_BUCKET") };
const aws = new AwsClient({ accessKeyId: R2.id, secretAccessKey: R2.secret, service: "s3", region: "auto" });

const objUrl = (key: string) => new URL(`${R2.endpoint}/${R2.bucket}/${key.split("/").map(encodeURIComponent).join("/")}`);

async function presign(method: string, key: string, query: Record<string, string> = {}, headers: Record<string, string> = {}) {
  const url = objUrl(key);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  url.searchParams.set("X-Amz-Expires", String(LINK_SECONDS));
  const signed = await aws.sign(new Request(url, { method, headers }), { aws: { signQuery: true } });
  return signed.url;
}

const hexToB64 = (hex: string) => btoa(String.fromCharCode(...hex.match(/../g)!.map((h) => parseInt(h, 16))));
const unxml = (v: string) => v.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const xmlAll = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, "g"))].map((m) => unxml(m[1]));

Deno.serve(async (req: Request) => {
  const h = cors(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const auth = req.headers.get("Authorization") ?? "";
  if (!/^Bearer\s+\S+/i.test(auth)) return json({ error: "not signed in" }, 401);
  // The database sees the caller's own token, so its permission rules decide.
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false },
  }).schema("projects");

  let body: { action?: string; file_id?: string; upload_id?: string; parts?: { n: number; etag: string }[]; inline?: boolean; reason?: string };
  try { body = await req.json(); } catch { return json({ error: "bad request" }, 400); }
  const action = body.action ?? "";

  if (action === "health") {
    const { data: usage, error } = await db.rpc("r2_usage_report");
    if (error || !usage) return json({ error: "owner or office PC only" }, 403);
    const secrets = { R2_ACCESS_KEY_ID: !!R2.id, R2_SECRET_ACCESS_KEY: !!R2.secret, R2_ENDPOINT: /^https:\/\/[0-9a-f]{32}\.(eu\.)?r2\.cloudflarestorage\.com$/.test(R2.endpoint), R2_BUCKET: !!R2.bucket };
    let r2 = "not tried";
    if (Object.values(secrets).every(Boolean)) {
      const r = await aws.fetch(objUrl("health/probe"), { method: "HEAD" });
      r2 = r.status === 404 ? "ok" : r.status === 403 ? "refused: the key has no access to this bucket" : `HTTP ${r.status}`;
      if (r.status !== 404) {   // HEAD has no body: ask again with GET for R2's own error code (never a secret)
        const g = await aws.fetch(objUrl("health/probe"), { method: "GET" });
        const x = await g.text();
        r2 += ` · ${xmlAll(x, "Code")[0] ?? ""}: ${(xmlAll(x, "Message")[0] ?? "").slice(0, 200)}`;
      }
    }
    return json({ secrets, eu: R2.endpoint.includes(".eu."), bucket: R2.bucket, r2, usage });
  }

  const fileId = body.file_id ?? "";
  if (!/^[0-9a-f-]{36}$/.test(fileId)) return json({ error: "bad file" }, 400);
  const ask = async (act: string, ops = 1) => {
    const { data, error } = await db.rpc("r2_authorize", { p_file: fileId, p_action: act, p_ops: ops });
    if (error) return { error: error.message.replace(/^projects:\s*/, "") };
    return data as { error?: string; key: string; size: number; sha256: string; mime: string | null; name: string; office: boolean };
  };

  try {
    if (action === "put") {
      // How big is it? Ask without counting first would leak nothing, but r2_authorize counts: size comes back with it.
      const probe = await ask("put", 1);
      if (probe.error) return json({ error: probe.error }, 409);
      const type = probe.mime || "application/octet-stream";
      if (probe.size <= SINGLE_MAX) {
        const headers = { "content-type": type, "x-amz-checksum-sha256": hexToB64(probe.sha256) };
        return json({ mode: "single", key: probe.key, url: await presign("PUT", probe.key, {}, headers), headers });
      }
      const total = Math.ceil(probe.size / PART);
      let uploadId = body.upload_id ?? "";
      const have = new Map<number, string>();
      if (uploadId) {
        const r = await aws.fetch(`${objUrl(probe.key)}?uploadId=${encodeURIComponent(uploadId)}&max-parts=10000`, { method: "GET" });
        if (r.ok) {
          const xml = await r.text();
          const ns = xmlAll(xml, "PartNumber").map(Number), tags = xmlAll(xml, "ETag");
          ns.forEach((n, i) => have.set(n, tags[i]));
        } else uploadId = "";   // gone (aborted or too old): start again
      }
      if (!uploadId) {
        const r = await aws.fetch(`${objUrl(probe.key)}?uploads`, { method: "POST", headers: { "content-type": type } });
        if (!r.ok) return json({ error: `R2 refused the upload (${r.status})` }, 502);
        uploadId = xmlAll(await r.text(), "UploadId")[0];
      }
      const missing = Array.from({ length: total }, (_, i) => i + 1).filter((n) => !have.has(n));
      if (missing.length > 1) {
        const more = await ask("put", missing.length);   // count the part uploads too (principle 9)
        if (more.error) return json({ error: more.error }, 409);
      }
      const links = await Promise.all(missing.map(async (n) => ({ n, url: await presign("PUT", probe.key, { partNumber: String(n), uploadId }) })));
      return json({ mode: "multipart", key: probe.key, upload_id: uploadId, part_size: PART, total, done: [...have].map(([n, etag]) => ({ n, etag })), links });
    }

    if (action === "complete") {
      const { data: row, error } = await db.from("files").select("project_id, size_bytes, role").eq("id", fileId).maybeSingle();
      if (error || !row) return json({ error: "not found" }, 404);
      const office = ["review_pdf", "final_pdf", "final_dwg", "final_dwf", "final_zip", "binder_review_pdf", "final_binder_pdf", "final_binder_docx", "final_survey_pdf", "final_survey_docx"].includes(row.role);
      const key = `${office ? "products" : "transit"}/${row.project_id}/${fileId}`;
      if (body.upload_id) {
        const parts = (body.parts ?? []).slice().sort((a, b) => a.n - b.n);
        const xml = `<CompleteMultipartUpload>${parts.map((p) => `<Part><PartNumber>${p.n}</PartNumber><ETag>${esc(String(p.etag))}</ETag></Part>`).join("")}</CompleteMultipartUpload>`;
        const r = await aws.fetch(`${objUrl(key)}?uploadId=${encodeURIComponent(body.upload_id)}`, { method: "POST", body: xml, headers: { "content-type": "application/xml" } });
        if (!r.ok) return json({ error: `R2 could not join the parts (${r.status}): ${(await r.text()).slice(0, 300)}` }, 502);
      }
      const head = await aws.fetch(objUrl(key), { method: "HEAD" });
      if (!head.ok) return json({ error: "the file is not in R2" }, 409);
      if (Number(head.headers.get("content-length")) !== Number(row.size_bytes)) {
        await aws.fetch(objUrl(key), { method: "DELETE" });   // a short file never counts as uploaded (principle 10)
        return json({ error: "the upload is incomplete; it will start again" }, 409);
      }
      const { data: res, error: e2 } = await db.rpc("r2_mark_uploaded", { p_file: fileId, p_key: key });
      if (e2) return json({ error: e2.message.replace(/^projects:\s*/, "") }, 409);
      return json({ result: res });
    }

    if (action === "get") {
      const a = await ask("get");
      if (a.error) return json({ error: a.error }, 409);
      const disp = `${body.inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(a.name)}`;
      return json({ url: await presign("GET", a.key, { "response-content-disposition": disp }), size: a.size, sha256: a.sha256, name: a.name });
    }

    if (action === "delete") {
      const reason = body.reason ?? "received";
      const a = await ask("delete");
      if (a.error) return json({ error: a.error }, 409);
      const r = await aws.fetch(objUrl(a.key), { method: "DELETE" });
      if (!r.ok && r.status !== 404) return json({ error: `R2 refused the delete (${r.status})` }, 502);
      const { error } = await db.rpc("r2_mark_deleted", { p_file: fileId, p_reason: reason });
      if (error) return json({ error: error.message.replace(/^projects:\s*/, "") }, 409);
      return json({ result: "deleted" });
    }

    if (action === "exists") {
      const { data: staff } = await db.rpc("r2_usage_report");
      if (!staff) return json({ error: "owner or office PC only" }, 403);
      const { data: row }= await db.from("files").select("storage_path").eq("id", fileId).maybeSingle();
      if (!row?.storage_path) return json({ exists: false });
      const r = await aws.fetch(objUrl(row.storage_path), { method: "HEAD" });
      return json({ exists: r.ok });
    }
  } catch (e) {
    return json({ error: `R2: ${(e as Error).message}` }, 502);
  }
  return json({ error: "unknown action" }, 400);
});
