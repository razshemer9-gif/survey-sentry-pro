// report-pdf: the one way a final report PDF comes into being (TEST only for now, 13.12.2026).
//
// The app draws the pages on the phone as it always has, but it never hands
// the result to the consultant directly. It sends it here, and only what
// comes back is shown, shared, downloaded or printed:
//
//   finalize  (any signed-in user; the PDF as the request body)
//     1. who is asking: the user's own JWT, verified here - never a value
//        the app sends;
//     2. the report: the server's copy, read AS THAT USER, so the database's
//        own rules decide whether they may see it at all;
//     3. the copy the pages were drawn from must be the copy the server has
//        (same updated_at) - otherwise the app must sync first;
//     4. a Worker's report must be ready (identity + real content, see
//        _shared/report-rules.ts); owner and admin are exempt;
//     5. the file is marked (see ./mark.ts), stored in the private bucket,
//        and recorded with an activity-log entry - all of it BEFORE the file
//        is returned. If any step fails, no PDF is returned.
//     6. when the version is recorded, the database checks under a row lock
//        that the report was not deleted and that its identity (name, site,
//        client, bus stop addresses) is still what step 2 read; otherwise
//        nothing is issued.
//     7. the report data the PDF was drawn from (the row at the updated_at
//        the app sent) is kept with the version, so that the owner can
//        compare a PDF with what its report said.
//     The same pages produced again by the same person reuse the stored file
//     (one copy kept, the production still logged).
//
//   download  (owner only)  { version_id }   -> a link valid for 60 seconds
//   verify    (owner only)  a PDF as the body -> what this system knows of it
//
// Secrets: WATERMARK_SECRET (at least 32 characters) - set on the project,
// never in the app or in git. SUPABASE_URL / keys are provided by Supabase.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { PDFDocument } from "npm:pdf-lib@1.17.1";
import { isRestrictedRole, readinessMessage, reportReadiness, surveyTypeOf } from "../_shared/report-rules.ts";
import {
  bindingSignature, codeIsGenuine, contentFingerprint, markPdf, newCode, normalizeCode, readMarks, sha256Hex,
} from "./mark.ts";

const BUCKET = "report-pdfs";
const MAX_BYTES = 100 * 1024 * 1024;
const MAX_PAGES = 600;
const ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") || "https://shemer-test.tail84888c.ts.net,http://127.0.0.1:8080,http://localhost:8080")
  .split(",").map((s) => s.trim()).filter(Boolean);

const env = (k: string) => Deno.env.get(k) ?? "";
const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});

function cors(req: Request) {
  const o = req.headers.get("Origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-report-id, x-report-updated-at, x-accept-append",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Expose-Headers": "x-pdf-version, x-pdf-version-no, x-pdf-reused, x-pdf-mode, x-pdf-sha256, server-timing",
    "Timing-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    Vary: "Origin",
  };
}

class Refusal extends Error {
  constructor(public status: number, public code: string, message: string, public extra: Record<string, unknown> = {}) {
    super(message);
  }
}

async function log(action: string, actor: string | null, reportId: string | null, type: string | null,
                   details: Record<string, unknown>, version: string | null = null) {
  const { error } = await admin.rpc("pdf_log_event", {
    p_action: action, p_actor: actor, p_report_id: reportId, p_report_type: type, p_details: details, p_version: version,
  });
  if (error) throw new Error(`activity log: ${error.message}`);
}

function jwtOf(req: Request): string {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) throw new Refusal(401, "no_session", "not signed in");
  return jwt;
}

/** A client that reads the database as this user: row security applies. */
function userClient(jwt: string) {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
}

async function caller(req: Request) {
  const jwt = jwtOf(req);
  const { data, error } = await admin.auth.getUser(jwt);
  if (error || !data?.user) throw new Refusal(401, "bad_session", "not signed in");
  const { data: role } = await admin.rpc("pdf_actor_role", { p_actor: data.user.id });
  return { id: data.user.id, role: (role as string | null) ?? null, asUser: userClient(jwt) };
}

/** Server-Timing, so the time each step takes can be read in the browser. */
function timer() {
  const t0 = performance.now();
  let last = t0;
  const marks: string[] = [];
  return {
    mark(name: string) {
      const now = performance.now();
      marks.push(`${name};dur=${(now - last).toFixed(0)}`);
      last = now;
    },
    header() { return [...marks, `total;dur=${(performance.now() - t0).toFixed(0)}`].join(", "); },
  };
}

function secret(): string {
  const s = env("WATERMARK_SECRET");
  if (s.length < 32) throw new Error("WATERMARK_SECRET is not set");
  return s;
}

async function readBody(req: Request): Promise<Uint8Array> {
  const len = Number(req.headers.get("Content-Length") || "0");
  if (len > MAX_BYTES) throw new Refusal(413, "too_large", "file too large");
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length === 0) throw new Refusal(400, "empty_body", "no file");
  if (bytes.length > MAX_BYTES) throw new Refusal(413, "too_large", "file too large");
  return bytes;
}

/**
 * The answer to finalize. `mode` "append": the body is what follows the bytes
 * the app sent (the app joins the two and checks the result against
 * x-pdf-sha256); "full": the body is the whole final file.
 */
function pdfResponse(h: Record<string, string>, body: Uint8Array, mode: "append" | "full", fileSha: string,
                     version: { id: string; version_no: number }, reused: boolean, timing = "") {
  return new Response(body as unknown as BodyInit, {
    status: 200,
    headers: {
      ...h,
      ...(timing && { "Server-Timing": timing }),
      "Content-Type": mode === "append" ? "application/octet-stream" : "application/pdf",
      "x-pdf-mode": mode,
      "x-pdf-sha256": fileSha,
      "Cache-Control": "no-store",
      "x-pdf-version": version.id,
      "x-pdf-version-no": String(version.version_no),
      "x-pdf-reused": reused ? "1" : "0",
    },
  });
}

async function finalize(req: Request, h: Record<string, string>): Promise<Response> {
  const t = timer();
  const reportId = req.headers.get("x-report-id") ?? "";
  const clientUpdatedAt = Number(req.headers.get("x-report-updated-at") ?? "NaN");
  if (!reportId) throw new Refusal(400, "no_report", "report id missing");
  const jwt = jwtOf(req);

  // Three things at once, none acted on before the user is verified: the
  // file keeps arriving, the user's token is checked, and the report is read
  // with that same token (row security decides what it may see).
  const body = readBody(req);
  body.catch(() => {}); // awaited below; a failure before then is not unhandled
  const [me, read] = await Promise.all([
    caller(req),
    // The report as checked: photographs and other images stand in as a
    // short marker (check_data), so megabytes of pictures are not moved
    // only to see that they are there.
    userClient(jwt).from("reports")
      .select("id, device_id, updated_at, deleted_at, identity_fingerprint, check_data:report_check_data")
      .eq("id", reportId).maybeSingle(),
  ]);
  t.mark("auth_read");
  const { data: rawRow, error } = read;
  if (error) throw new Error(`read report: ${error.message}`);
  const row = rawRow ? { ...rawRow, data: rawRow.check_data } : null;
  if (!row) {
    await log("pdf_refused", me.id, reportId, null, { reason: "report_not_visible" });
    throw new Refusal(404, "not_found", "report not found");
  }
  const type = surveyTypeOf(row.data ?? {});
  if (row.deleted_at) {
    await log("pdf_refused", me.id, reportId, type, { reason: "report_deleted" });
    throw new Refusal(409, "deleted", "report was deleted");
  }
  if (!Number.isFinite(clientUpdatedAt) || Number(row.updated_at) !== clientUpdatedAt) {
    // Not a refusal of the person: the phone simply has to send its latest
    // copy first (or fetch the newer one). Nothing to log.
    throw new Refusal(409, "not_synced", "report not in step with the server",
                      { server_updated_at: Number(row.updated_at) });
  }

  if (isRestrictedRole(me.role)) {
    const readiness = reportReadiness(row.data);
    if (!readiness.ready) {
      await log("pdf_refused", me.id, reportId, type, { reason: "incomplete", missing: readiness.missing });
      throw new Refusal(422, "incomplete", readinessMessage(readiness), { missing: readiness.missing });
    }
  }

  // Keep the report data this PDF is drawn from (the version records it), in
  // the database itself, while the file is checked and marked below.
  // (A query runs each time it is awaited: wrapped, it runs once, now.)
  const capture = (async () =>
    await admin.rpc("pdf_capture_report", { p_report_id: reportId, p_updated_at: Number(row.updated_at) }))();
  capture.catch(() => {}); // awaited below; a failure before then is not unhandled

  const original = await body;
  t.mark("upload");
  let doc: PDFDocument;
  let content: string;
  try {
    doc = await PDFDocument.load(original, { updateMetadata: false });
    const pageCount = doc.getPageCount();
    if (pageCount < 1 || pageCount > MAX_PAGES) throw new Error(`page count ${pageCount}`);
    content = await contentFingerprint(doc);
  } catch (err) {
    await log("pdf_refused", me.id, reportId, type,
              { reason: "not_a_pdf", bytes: original.length, problem: String((err as Error)?.message ?? err).slice(0, 200) });
    throw new Refusal(400, "not_a_pdf", "not a PDF");
  }
  t.mark("load");

  // The same pages, produced again by the same person: the stored file.
  const { data: reusable, error: reuseErr } = await admin.rpc("pdf_reusable_version", {
    p_report_id: reportId, p_content_sha: content, p_actor: me.id,
  });
  if (reuseErr) throw new Error(`reuse check: ${reuseErr.message}`);
  if (reusable) {
    const v = reusable as { id: string; version_no: number; storage_path: string; file_sha256: string; watermark_id: string };
    const { data: blob, error: dlErr } = await admin.storage.from(BUCKET).download(v.storage_path);
    if (!dlErr && blob) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if ((await sha256Hex(bytes)) === v.file_sha256) {
        await log("pdf_reissued", me.id, reportId, type,
                  { version_no: v.version_no, watermark_id: v.watermark_id, reason: "same_pages" }, v.id);
        t.mark("reuse");
        return pdfResponse(h, bytes, "full", v.file_sha256, v, true, t.header());
      }
    }
    // The stored file could not be read back intact: make a new version.
  }

  const s = secret();
  const versionId = crypto.randomUUID();
  const code = await newCode(s);
  const producedAt = new Date();
  const marked = await markPdf(doc, original, {
    code, versionId, producedAt, signature: await bindingSignature(s, code, versionId, reportId),
  });
  const { bytes, pages } = marked;
  const fileSha = await sha256Hex(bytes);
  const path = `${reportId}/${versionId}.pdf`;
  t.mark("mark");

  const { error: upErr } = await admin.storage.from(BUCKET)
    .upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (upErr) throw new Error(`store original: ${upErr.message}`);
  t.mark("store");

  const { data: dataSha, error: capErr } = await capture;
  if (capErr?.code === "RP409") {
    // Saved again after the server read it: this PDF was drawn from an older copy.
    await log("pdf_refused", me.id, reportId, type, {
      reason: "changed_during_production", problem: capErr.message,
      storage_path: path, file_sha256: fileSha, watermark_id: code,
    });
    throw new Refusal(409, "changed_during_production", "the report changed while the PDF was being made");
  }
  if (capErr || typeof dataSha !== "string") throw new Error(`keep report data: ${capErr?.message ?? "no answer"}`);
  t.mark("data");

  const { data: recorded, error: recErr } = await admin.rpc("pdf_record_version", {
    p_id: versionId, p_report_id: reportId, p_report_type: type, p_actor: me.id, p_watermark_id: code,
    p_file_sha: fileSha, p_content_sha: content, p_storage_path: path, p_size: bytes.length, p_pages: pages,
    p_report_updated_at: Number(row.updated_at),
    // What the report was about when this started: if its name, site, client
    // or a stop address changed meanwhile, the database refuses the version.
    p_identity_fp: row.identity_fingerprint,
    // The report data this PDF was drawn from, kept for the owner to compare.
    p_data_sha: dataSha,
  });
  if (recErr?.code === "RP409" || recErr?.code === "RP404") {
    // The stored file stays (originals are never removed) and is accounted
    // for here; no PDF is returned.
    await log("pdf_refused", me.id, reportId, type, {
      reason: "changed_during_production", problem: recErr.message,
      storage_path: path, file_sha256: fileSha, watermark_id: code,
    });
    throw new Refusal(409, "changed_during_production", "the report changed while the PDF was being made");
  }
  if (recErr || !recorded) throw new Error(`record version: ${recErr?.message ?? "no answer"}`);
  t.mark("record");
  const append = marked.appendedOnly && req.headers.get("x-accept-append") === "1";
  return pdfResponse(h, append ? marked.appended : bytes, append ? "append" : "full", fileSha,
                     recorded as { id: string; version_no: number }, false, t.header());
}

async function requireOwner(req: Request, what: string) {
  const me = await caller(req);
  if (me.role !== "owner") {
    await log("archive_access_denied", me.id, null, null, { function: `report-pdf/${what}` });
    throw new Refusal(403, "owner_only", "owner only");
  }
  return me;
}

async function download(req: Request, h: Record<string, string>): Promise<Response> {
  const me = await requireOwner(req, "download");
  const { version_id } = await req.json().catch(() => ({}));
  if (typeof version_id !== "string") throw new Refusal(400, "no_version", "version id missing");
  const { data } = await admin.rpc("pdf_lookup", { p_version: version_id });
  const v = (data as Array<{ id: string; report_id: string; report_type: string; storage_path: string; version_no: number }> | null)?.[0];
  if (!v) throw new Refusal(404, "not_found", "no such version");
  const { data: link, error } = await admin.storage.from(BUCKET).createSignedUrl(v.storage_path, 60, {
    download: `${v.report_id}-v${v.version_no}.pdf`,
  });
  if (error || !link) throw new Error(`link: ${error?.message ?? "none"}`);
  await log("archive_pdf_downloaded", me.id, v.report_id, v.report_type, { version_no: v.version_no }, v.id);
  return new Response(JSON.stringify({ url: link.signedUrl }), { headers: { ...h, "Content-Type": "application/json" } });
}

async function verify(req: Request, h: Record<string, string>): Promise<Response> {
  const me = await requireOwner(req, "verify");
  const bytes = await readBody(req);
  const s = secret();
  const fileSha = await sha256Hex(bytes);
  const marks = await readMarks(bytes);

  const codes = [...new Set([marks.infoCode, marks.catalogCode, ...marks.pageCodes, ...marks.rawCodes]
    .filter((c): c is string => !!c).map((c) => normalizeCode(c)!).filter(Boolean))];
  const genuine: Record<string, boolean> = {};
  for (const c of codes) genuine[c] = await codeIsGenuine(s, c);

  const lookups: unknown[] = [];
  const { data: exact } = await admin.rpc("pdf_lookup", { p_file_sha: fileSha });
  for (const c of codes) {
    const { data } = await admin.rpc("pdf_lookup", { p_watermark: c });
    if (Array.isArray(data)) lookups.push(...data);
  }
  let signatureValid: boolean | null = null;
  const found = lookups as Array<{ id: string; report_id: string; watermark_id: string }>;
  const matched = found.find((v) => v.id === marks.catalogVersion) ?? found[0];
  if (matched && marks.catalogSignature) {
    signatureValid = marks.catalogSignature === await bindingSignature(s, matched.watermark_id, matched.id, matched.report_id);
  }
  const result = {
    file_sha256: fileSha,
    identical_to_original: Array.isArray(exact) && exact.length > 0,
    exact_match: Array.isArray(exact) ? exact.map((v) => { const { storage_path: _p, ...rest } = v as Record<string, unknown>; return rest; }) : [],
    layers: {
      metadata: marks.infoCode ?? marks.catalogCode,
      page_text: marks.pageCodes,
      raw: marks.rawCodes,
      readable_structure: marks.parsed,
    },
    codes: codes.map((c) => ({ code: c, issued_by_this_system: genuine[c] })),
    signature_valid: signatureValid,
    versions: (lookups as Array<Record<string, unknown>>).map(({ storage_path: _p, ...rest }) => rest),
  };
  await log("archive_pdf_checked", me.id, matched?.report_id ?? null, null, {
    file_sha256: fileSha, codes, identical: result.identical_to_original,
  }, matched?.id ?? null);
  return new Response(JSON.stringify(result), { headers: { ...h, "Content-Type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  const h = cors(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  const json = (body: unknown, status: number) =>
    new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const action = new URL(req.url).searchParams.get("action") ?? "finalize";
  try {
    if (action === "finalize") return await finalize(req, h);
    if (action === "download") return await download(req, h);
    if (action === "verify") return await verify(req, h);
    return json({ error: "unknown action" }, 400);
  } catch (err) {
    if (err instanceof Refusal) return json({ error: err.code, message: err.message, ...err.extra }, err.status);
    console.error("[report-pdf]", action, err);
    return json({ error: "server_error", message: "the PDF could not be stored; nothing was issued" }, 500);
  }
});
