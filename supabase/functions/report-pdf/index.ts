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
//   reserve   the number the report is about to be printed with
//             (SH-2026-00001, see supabase/report-numbers), after checks 1-4:
//             the pages are drawn on the phone, number included, so it has to
//             be known first. Asked again it gives the same number; it becomes
//             the report's own only when its PDF is recorded.
//
//   issue     the same as finalize, from a light copy of the drawn file
//             (its images replaced by their SHA-256): the marks come back as
//             a few bytes the app puts after its file, so the person has the
//             final PDF at once even on a weak connection. The version is
//             recorded without its file (awaiting upload).
//   upload    (the person who produced it) the whole drawn file of an issued
//             version, sent in the background: it must be the file the light
//             copy was made from; the file as handed out is stored, checked
//             (pages, marks) and recorded once.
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
  bindingSignature, codeIsGenuine, contentFingerprint, fileCodes, lightFingerprint, markPdf, newCode, normalizeCode,
  readMarks, sha256Hex, type OriginalShape,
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
      "authorization, x-client-info, apikey, content-type, x-report-id, x-report-updated-at, x-accept-append, " +
      "x-original-length, x-original-xref, x-original-eol, x-original-sha256, x-pdf-version, x-report-number",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Expose-Headers": "x-pdf-version, x-pdf-version-no, x-pdf-reused, x-pdf-mode, x-pdf-sha256, x-pdf-tail-sha256, server-timing",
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

type Timer = ReturnType<typeof timer>;

/**
 * What every production starts with (steps 1-4, and 7 begun): who asks, the
 * report as they may see it, in step with the app's copy, ready if they are
 * a Worker - and the report data being kept meanwhile.
 */
async function prepare(req: Request, t: Timer, keepData = true) {
  const reportId = req.headers.get("x-report-id") ?? "";
  const clientUpdatedAt = Number(req.headers.get("x-report-updated-at") ?? "NaN");
  if (!reportId) throw new Refusal(400, "no_report", "report id missing");
  const jwt = jwtOf(req);

  // Two things at once, none acted on before the user is verified: the
  // user's token is checked, and the report is read with that same token
  // (row security decides what it may see).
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
  // the database itself, while the file is checked and marked.
  // (A query runs each time it is awaited: wrapped, it runs once, now.)
  const capture = (async () => !keepData ? { data: null, error: null } :
    await admin.rpc("pdf_capture_report", { p_report_id: reportId, p_updated_at: Number(row.updated_at) }))();
  capture.catch(() => {}); // awaited below; a failure before then is not unhandled
  // The number the pages were printed with. The database checks that it is
  // this report's, and refuses a numbered type without one.
  const reportNo = req.headers.get("x-report-number") || null;
  return { me, reportId, row, type, capture, reportNo };
}
type Prepared = Awaited<ReturnType<typeof prepare>>;

/** The kept report data's hash, or a refusal if the report was saved again meanwhile. */
async function keptData(p: Prepared, refusalDetails: Record<string, unknown>): Promise<string> {
  const { data: dataSha, error: capErr } = await p.capture;
  if (capErr?.code === "RP409") {
    // Saved again after the server read it: this PDF was drawn from an older copy.
    await log("pdf_refused", p.me.id, p.reportId, p.type,
              { reason: "changed_during_production", problem: capErr.message, ...refusalDetails });
    throw new Refusal(409, "changed_during_production", "the report changed while the PDF was being made");
  }
  if (capErr || typeof dataSha !== "string") throw new Error(`keep report data: ${capErr?.message ?? "no answer"}`);
  return dataSha;
}

/** Step 6: the version, recorded under the report's row lock. */
async function recordVersion(p: Prepared, args: Record<string, unknown>, refusalDetails: Record<string, unknown>) {
  const { data: recorded, error: recErr } = await admin.rpc("pdf_record_numbered", {
    p_report_no: p.reportNo,
    p_report_id: p.reportId, p_report_type: p.type, p_actor: p.me.id,
    p_report_updated_at: Number(p.row.updated_at),
    // What the report was about when this started: if its name, site, client
    // or a stop address changed meanwhile, the database refuses the version.
    p_identity_fp: p.row.identity_fingerprint,
    ...args,
  });
  if (recErr?.code === "RP409" || recErr?.code === "RP404") {
    // A stored file stays (originals are never removed) and is accounted
    // for here; no PDF is returned.
    await log("pdf_refused", p.me.id, p.reportId, p.type,
              { reason: "changed_during_production", problem: recErr.message, ...refusalDetails });
    throw new Refusal(409, "changed_during_production", "the report changed while the PDF was being made");
  }
  if (recErr?.code === "RP422") {
    // An app from before reports were numbered: it has to be refreshed.
    await log("pdf_refused", p.me.id, p.reportId, p.type, { reason: "no_report_number", ...refusalDetails });
    throw new Refusal(426, "number_needed", "this report is printed with a number; refresh the app");
  }
  if (recErr || !recorded) throw new Error(`record version: ${recErr?.message ?? "no answer"}`);
  return recorded as { id: string; version_no: number };
}

/** A PDF that is not one: logged, refused. */
async function loadPdf(p: Prepared, bytes: Uint8Array, light: boolean) {
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    const pageCount = doc.getPageCount();
    if (pageCount < 1 || pageCount > MAX_PAGES) throw new Error(`page count ${pageCount}`);
    const content = light ? await lightFingerprint(doc, true) : await contentFingerprint(doc);
    return { doc, content };
  } catch (err) {
    await log("pdf_refused", p.me.id, p.reportId, p.type,
              { reason: "not_a_pdf", light, bytes: bytes.length, problem: String((err as Error)?.message ?? err).slice(0, 200) });
    throw new Refusal(400, "not_a_pdf", "not a PDF");
  }
}

async function finalize(req: Request, h: Record<string, string>): Promise<Response> {
  const t = timer();
  // The file keeps arriving while the person and the report are checked.
  const body = readBody(req);
  body.catch(() => {}); // awaited below; a failure before then is not unhandled
  const p = await prepare(req, t);
  const { me, reportId, type } = p;

  const original = await body;
  t.mark("upload");
  const { doc, content } = await loadPdf(p, original, false);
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

  const accounted = { storage_path: path, file_sha256: fileSha, watermark_id: code };
  const dataSha = await keptData(p, accounted);
  t.mark("data");

  const recorded = await recordVersion(p, {
    p_id: versionId, p_watermark_id: code, p_file_sha: fileSha, p_content_sha: content, p_storage_path: path,
    p_size: bytes.length, p_pages: pages,
    // The report data this PDF was drawn from, kept for the owner to compare.
    p_data_sha: dataSha,
  }, accounted);
  t.mark("record");
  const append = marked.appendedOnly && req.headers.get("x-accept-append") === "1";
  return pdfResponse(h, append ? marked.appended : bytes, append ? "append" : "full", fileSha,
                     recorded, false, t.header());
}

/** The report's number, given now if it has none (null: a type without numbers). */
async function reserve(req: Request, h: Record<string, string>): Promise<Response> {
  const p = await prepare(req, timer(), false);
  const { data, error } = await admin.rpc("pdf_reserve_number", { p_report_id: p.reportId, p_actor: p.me.id });
  if (error?.code === "RP409") throw new Refusal(409, "deleted", "report was deleted");
  if (error?.code === "RP404") throw new Refusal(404, "not_found", "report not found");
  if (error) throw new Error(`reserve number: ${error.message}`);
  return new Response(JSON.stringify({ report_no: data ?? null }),
                      { headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

/** The shape of the file the app keeps, from its headers. */
function shapeFrom(req: Request): { shape: OriginalShape; originalSha: string } {
  const length = Number(req.headers.get("x-original-length") ?? "NaN");
  const prevXref = Number(req.headers.get("x-original-xref") ?? "NaN");
  const eol = req.headers.get("x-original-eol");
  const originalSha = (req.headers.get("x-original-sha256") ?? "").toLowerCase();
  if (!Number.isSafeInteger(length) || length <= 0 || length > MAX_BYTES
      || !Number.isSafeInteger(prevXref) || prevXref <= 0 || prevXref >= length
      || (eol !== "1" && eol !== "0") || !/^[0-9a-f]{64}$/.test(originalSha)) {
    throw new Refusal(400, "no_shape", "the file's shape is missing");
  }
  return { shape: { length, prevXref, endsWithEol: eol === "1" }, originalSha };
}

/**
 * issue: the same production as finalize, from a light copy of the drawn
 * file (each image replaced by its SHA-256, see the app's lib/pdf-light.ts).
 * The marks are added after the file, so the server needs only its
 * structure; the app puts the returned bytes after the file it keeps and
 * hands that out at once. The whole file follows with "upload".
 */
async function issue(req: Request, h: Record<string, string>): Promise<Response> {
  const t = timer();
  const { shape, originalSha } = shapeFrom(req);
  const body = readBody(req);
  body.catch(() => {});
  const p = await prepare(req, t);
  const { reportId } = p;
  const light = await body;
  t.mark("upload");
  const { doc, content } = await loadPdf(p, light, true);
  t.mark("load");

  const s = secret();
  const versionId = crypto.randomUUID();
  const code = await newCode(s);
  const producedAt = new Date();
  const marked = await markPdf(doc, shape, {
    code, versionId, producedAt, signature: await bindingSignature(s, code, versionId, reportId),
  });
  const tail = marked.appended;
  t.mark("mark");

  const accounted = { watermark_id: code, awaiting_upload: true };
  const dataSha = await keptData(p, accounted);
  t.mark("data");

  const recorded = await recordVersion(p, {
    p_id: versionId, p_watermark_id: code, p_file_sha: null, p_content_sha: content, p_storage_path: null,
    p_size: shape.length + tail.length, p_pages: marked.pages, p_data_sha: dataSha,
    p_tail: "\\x" + [...tail].map((b) => b.toString(16).padStart(2, "0")).join(""),
    p_original_sha: originalSha, p_original_size: shape.length, p_marked_at: producedAt.toISOString(),
  }, accounted);
  t.mark("record");
  return new Response(tail as unknown as BodyInit, {
    status: 200,
    headers: {
      ...h,
      "Server-Timing": t.header(),
      "Content-Type": "application/octet-stream",
      "Cache-Control": "no-store",
      "x-pdf-mode": "append",
      "x-pdf-tail-sha256": await sha256Hex(tail),
      "x-pdf-version": recorded.id,
      "x-pdf-version-no": String(recorded.version_no),
      "x-pdf-reused": "0",
    },
  });
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * upload: the whole drawn file of a version issued from a light copy, sent
 * by the phone that produced it, in the background. It must be the very
 * file the light copy was made from (its SHA-256); the version's file is
 * then that file followed by the marks the server issued - exactly what
 * the person was handed - stored and recorded once. Whether its pages and
 * marks are what the server marked is checked and recorded with it.
 */
async function upload(req: Request, h: Record<string, string>): Promise<Response> {
  const versionId = req.headers.get("x-pdf-version") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(versionId)) throw new Refusal(400, "no_version", "version id missing");
  const body = readBody(req);
  body.catch(() => {});
  const me = await caller(req);
  const { data: pending, error } = await admin.rpc("pdf_pending_version", { p_id: versionId });
  if (error) throw new Error(`pending version: ${error.message}`);
  const v = pending as null | {
    id: string; report_id: string; report_type: string | null; version_no: number; produced_by: string;
    watermark_id: string; content_sha256: string; file_sha256: string | null; stored: boolean;
    original_sha256: string; original_size: number; tail: string;
  };
  if (!v) throw new Refusal(404, "not_found", "no such version");
  if (v.produced_by !== me.id) {
    await log("pdf_upload_refused", me.id, v.report_id, v.report_type, { reason: "not_the_producer" }, v.id);
    throw new Refusal(403, "not_the_producer", "only the person who produced it sends its file");
  }
  const original = await body;
  const originalSha = await sha256Hex(original);
  if (original.length !== Number(v.original_size) || originalSha !== v.original_sha256) {
    await log("pdf_upload_refused", me.id, v.report_id, v.report_type,
              { reason: "not_the_issued_file", bytes: original.length, sha256: originalSha }, v.id);
    throw new Refusal(422, "not_the_issued_file", "this is not the file the PDF was issued for");
  }
  const tail = fromBase64(v.tail);
  const full = new Uint8Array(original.length + tail.length);
  full.set(original, 0);
  full.set(tail, original.length);
  const fileSha = await sha256Hex(full);
  if (v.stored) {
    if (v.file_sha256 === fileSha) {
      return new Response(JSON.stringify({ stored: true, already: true, file_sha256: fileSha, version_no: v.version_no }),
                          { headers: { ...h, "Content-Type": "application/json" } });
    }
    throw new Refusal(409, "already_stored", "this version already has its file");
  }

  // The file as handed out: its pages are the ones the light copy described,
  // and it carries the marks the server issued.
  const problems: string[] = [];
  try {
    const doc = await PDFDocument.load(full, { updateMetadata: false });
    if ((await lightFingerprint(doc, false)) !== v.content_sha256) problems.push("pages differ from the light copy");
    const codes = fileCodes(doc);
    if (codes.info !== v.watermark_id || codes.catalog !== v.watermark_id) problems.push("marks not found");
  } catch (err) {
    problems.push(`not readable: ${String((err as Error)?.message ?? err).slice(0, 120)}`);
  }

  const path = `${v.report_id}/${v.id}.pdf`;
  const { error: upErr } = await admin.storage.from(BUCKET)
    .upload(path, full, { contentType: "application/pdf", upsert: false });
  // Already there: an earlier attempt stored it and did not get to record it.
  // The same path can only hold this version's file, checked below by its hash.
  if (upErr && !/exist|duplicate/i.test(upErr.message)) throw new Error(`store original: ${upErr.message}`);
  if (upErr) {
    const { data: blob, error: dlErr } = await admin.storage.from(BUCKET).download(path);
    if (dlErr || !blob || (await sha256Hex(new Uint8Array(await blob.arrayBuffer()))) !== fileSha) {
      throw new Error("stored file differs from the upload");
    }
  }
  const { data: stored, error: stErr } = await admin.rpc("pdf_store_version", {
    p_id: v.id, p_actor: me.id, p_file_sha: fileSha, p_storage_path: path,
    p_intact: problems.length === 0, p_problem: problems.length ? problems.join("; ") : null,
  });
  if (stErr?.code === "RP409") throw new Refusal(409, "already_stored", "this version already has its file");
  if (stErr || !stored) throw new Error(`store version: ${stErr?.message ?? "no answer"}`);
  return new Response(JSON.stringify({ stored: true, already: false, file_sha256: fileSha, version_no: v.version_no,
                                       intact: problems.length === 0 }),
                      { headers: { ...h, "Content-Type": "application/json" } });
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
  const v = (data as Array<{ id: string; report_id: string; report_type: string; storage_path: string | null; version_no: number; report_no?: string | null }> | null)?.[0];
  if (!v) throw new Refusal(404, "not_found", "no such version");
  // Issued from a light copy, and its phone has not sent the file yet.
  if (!v.storage_path) throw new Refusal(409, "awaiting_upload", "the file has not arrived from the phone yet");
  const { data: link, error } = await admin.storage.from(BUCKET).createSignedUrl(v.storage_path, 60, {
    download: `${v.report_no || v.report_id}-v${v.version_no}.pdf`,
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
    if (action === "reserve") return await reserve(req, h);
    if (action === "finalize") return await finalize(req, h);
    if (action === "issue") return await issue(req, h);
    if (action === "upload") return await upload(req, h);
    if (action === "download") return await download(req, h);
    if (action === "verify") return await verify(req, h);
    return json({ error: "unknown action" }, 400);
  } catch (err) {
    if (err instanceof Refusal) return json({ error: err.code, message: err.message, ...err.extra }, err.status);
    console.error("[report-pdf]", action, err);
    return json({ error: "server_error", message: "the PDF could not be stored; nothing was issued" }, 500);
  }
});
