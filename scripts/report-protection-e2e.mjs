#!/usr/bin/env node
// End-to-end checks of report protection, against the TEST project only.
//
//   E2E_PW=... node scripts/report-protection-e2e.mjs
//
// Signs in as four TEST users (owner, admin, two workers - all
// *@test.invalid, created only in TEST) and tries, through the public API
// exactly as an app or a curious user could, everything the protection is
// meant to allow and to refuse. Every row it creates has an id starting
// "E2E-" and stays in TEST (reports are never really deleted - that is the
// point).
//
// It refuses to run against the live project.
import { createClient } from "@supabase/supabase-js";
import { jsPDF } from "jspdf";
import { PDFDocument } from "pdf-lib";
import { createHash, randomUUID } from "node:crypto";

const LIVE_REF = "dkbujtvotivpqyomyhnf";
const URL_ = process.env.E2E_SUPABASE_URL || "https://lbyunqijwtwviothfwnh.supabase.co";
const KEY = process.env.E2E_SUPABASE_KEY || "sb_publishable_JLXODEVN8J4K-0o_1l8Gig_P_0pqxkU";
const PW = process.env.E2E_PW;
if (URL_.includes(LIVE_REF)) { console.error("refusing to run against LIVE"); process.exit(2); }
if (!PW) { console.error("E2E_PW is not set"); process.exit(2); }
const FN = `${URL_}/functions/v1/report-pdf`;

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
}
const sha = (b) => createHash("sha256").update(b).digest("hex");

async function signIn(email) {
  const c = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password: PW });
  if (error) throw new Error(`${email}: ${error.message}`);
  return { c, token: data.session.access_token, id: data.user.id, email };
}

// A PDF the way the app makes one: jsPDF, one JPEG per A4 page.
const JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
function appPdf(pages, label) {
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: [210, 297] });
  for (let i = 0; i < pages; i++) {
    if (i > 0) pdf.addPage([210, 297], "portrait");
    pdf.addImage(JPEG, "JPEG", 0, 0, 210, 297, `img-${label}-${i}`, "FAST");
    // jsPDF dedupes identical images; a page-count change is what makes
    // different "content" here.
    pdf.text(`${label} ${i + 1} / ${pages}`, 105, 293, { align: "center" });
  }
  return new Uint8Array(pdf.output("arraybuffer"));
}

async function finalize(u, reportId, updatedAt, pdf, { append = true, token } = {}) {
  const res = await fetch(`${FN}?action=finalize`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token ?? u.token}`, apikey: KEY, "Content-Type": "application/pdf",
      "x-report-id": reportId, "x-report-updated-at": String(updatedAt), ...(append ? { "x-accept-append": "1" } : {}),
    },
    body: pdf,
  });
  const body = new Uint8Array(await res.arrayBuffer());
  const h = (k) => res.headers.get(k);
  let file = null, json = null;
  if (res.ok) {
    file = h("x-pdf-mode") === "append" ? Buffer.concat([Buffer.from(pdf), Buffer.from(body)]) : Buffer.from(body);
  } else {
    try { json = JSON.parse(new TextDecoder().decode(body)); } catch { json = { raw: new TextDecoder().decode(body) }; }
  }
  return { status: res.status, mode: h("x-pdf-mode"), sha: h("x-pdf-sha256"), version: h("x-pdf-version"),
           versionNo: Number(h("x-pdf-version-no")), reused: h("x-pdf-reused") === "1", bodyLen: body.length, file, json };
}

async function ownerCall(u, action, body, isJson = true) {
  const res = await fetch(`${FN}?action=${action}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${u.token}`, apikey: KEY, "Content-Type": isJson ? "application/json" : "application/pdf" },
    body: isJson ? JSON.stringify(body) : body,
  });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json };
}

async function newReport(u, id, data) {
  const now = Date.now();
  const { error } = await u.c.from("reports").insert({ id, device_id: u.id, data: { id, ...data, updatedAt: now }, created_at: now, updated_at: now });
  if (error) throw new Error(`insert ${id}: ${error.message}`);
  return now;
}
async function update(u, id, patch) {
  const { data: row } = await u.c.from("reports").select("data").eq("id", id).maybeSingle();
  const now = Date.now();
  const res = await u.c.from("reports").update({ data: { ...row.data, ...patch, updatedAt: now }, updated_at: now }).eq("id", id).select("data, updated_at, identity_locked_at, deleted_at");
  return { now, res };
}
const read = (u, id) => u.c.from("reports").select("data, updated_at, identity_locked_at, deleted_at, device_id").eq("id", id).maybeSingle();

const run = `E2E-${Date.now().toString(36)}`;
const [owner, admin, worker, worker2] = await Promise.all([
  signIn("e2e-owner@test.invalid"), signIn("e2e-admin@test.invalid"),
  signIn("e2e-worker@test.invalid"), signIn("e2e-worker2@test.invalid"),
]);

// ── 1. Empty / partial report: Worker refused, admin and owner not ──────
const R1 = `${run}-w1`;
let ts = await newReport(worker, R1, { surveyType: "general_safety", date: "2026-12-13", inspectorName: "E2E Worker", items: [] });
let r = await finalize(worker, R1, ts, appPdf(2, "a"));
check("Worker: PDF of an empty report is refused (422)", r.status === 422 && r.json?.error === "incomplete", JSON.stringify(r.json?.missing));

({ now: ts } = await update(worker, R1, { placeName: "   ", address: "​", items: [{ id: "i1", title: "", notes: " ", fieldNotes: "" }] }));
r = await finalize(worker, R1, ts, appPdf(2, "a"));
check("Worker: spaces and invisible characters do not count as content", r.status === 422, JSON.stringify(r.json?.missing));

({ now: ts } = await update(worker, R1, { placeName: "בית ספר בדיקה", address: "רחוב הבדיקה 1" }));
r = await finalize(worker, R1, ts, appPdf(2, "a"));
check("Worker: identity without professional content is refused", r.status === 422 && r.json?.missing?.length === 1, JSON.stringify(r.json?.missing));

r = await finalize(worker, R1, ts - 5, appPdf(2, "a"));
check("A PDF drawn from an out-of-date copy is refused (409 not_synced)", r.status === 409 && r.json?.error === "not_synced");

const RA = `${run}-admin-empty`;
const tsA = await newReport(admin, RA, { surveyType: "general_safety", items: [] });
r = await finalize(admin, RA, tsA, appPdf(1, "admin"));
check("Admin: exempt from the completeness rule (empty report produced)", r.status === 200, `status ${r.status}`);
check("Admin's PDF is still kept and marked (version 1)", r.versionNo === 1 && !!r.sha);

// ── 2. A ready report: produced, kept, marked, locked ──────────────────
({ now: ts } = await update(worker, R1, { clientName: "לקוח בדיקה", items: [{ id: "i1", title: "מעקה חסר", fieldNotes: "חסר מעקה במדרגות", notes: "" }] }));
const pdfA = appPdf(2, "a");
const t0 = Date.now();
r = await finalize(worker, R1, ts, pdfA);
const elapsed = Date.now() - t0;
check("Worker: a ready report is produced (200)", r.status === 200, `${elapsed} ms round trip`);
check("Only the addition travels back (append mode)", r.mode === "append" && r.bodyLen < 50_000, `${r.bodyLen} bytes back for a ${pdfA.length}-byte PDF`);
check("The joined file is exactly the one the server stored (sha256)", r.file && sha(r.file) === r.sha);
const v1 = r;
const parsed = await PDFDocument.load(r.file);
check("The final file opens and has every page", parsed.getPageCount() === 2);
check("The final file carries the reference code", /SB-[0-9A-Z]{5}-[0-9A-Z]{5}-[0-9A-Z]{6}/.test(Buffer.from(r.file).toString("latin1")));

let row = (await read(worker, R1)).data;
check("The first final PDF locks the report's identity", !!row?.identity_locked_at);

// ── 3. Identity lock: Worker cannot change it, other edits still work ──
({ now: ts } = await update(worker, R1, { placeName: "שם אחר", clientName: "לקוח אחר", address: "כתובת אחרת", generalNotes: "הערה חדשה" }));
row = (await read(worker, R1)).data;
check("Worker: locked name / client / address stay as they were", row.data.placeName === "בית ספר בדיקה" && row.data.clientName === "לקוח בדיקה" && row.data.address === "רחוב הבדיקה 1");
check("Worker: other content can still be edited after the PDF", row.data.generalNotes === "הערה חדשה");
ts = Number(row.updated_at);
const { data: wipeTry } = await worker.c.from("reports").update({ data: { id: R1, surveyType: "general_safety" }, updated_at: Date.now() }).eq("id", R1).select("data");
check("Worker: resetting the whole report does not remove the locked identity", wipeTry?.[0]?.data?.placeName === "בית ספר בדיקה" && wipeTry?.[0]?.data?.clientName === "לקוח בדיקה");
// put the content back for the next steps
({ now: ts } = await update(worker, R1, { surveyType: "general_safety", items: [{ id: "i1", title: "מעקה חסר", fieldNotes: "חסר מעקה במדרגות" }], generalNotes: "הערה חדשה" }));

const { data: unlockTry } = await worker.c.from("reports").update({ identity_locked_at: null }).eq("id", R1).select("identity_locked_at");
check("Worker: cannot unlock the report through the API", !!unlockTry?.[0]?.identity_locked_at);

// Admin (exempt) can change identity on a locked report of their own.
const { data: adminRow } = await admin.c.from("reports").select("data, identity_locked_at").eq("id", RA).single();
const nowA = Date.now();
await admin.c.from("reports").update({ data: { ...adminRow.data, placeName: "שם שהמנהל שינה" }, updated_at: nowA }).eq("id", RA);
const { data: adminAfter } = await admin.c.from("reports").select("data, identity_locked_at").eq("id", RA).single();
check("Admin: may change identity fields of a locked report", adminRow.identity_locked_at && adminAfter.data.placeName === "שם שהמנהל שינה");

// ── 4. Versions, re-issue, concurrency ──────────────────────────────────
r = await finalize(worker, R1, ts, pdfA);
check("Same pages by the same person: the stored file is re-issued, not stored twice", r.status === 200 && r.reused && r.versionNo === 1 && sha(r.file) === v1.sha);
r = await finalize(worker, R1, ts, appPdf(3, "b"));
check("Different pages: a new version (2), the old one untouched", r.status === 200 && r.versionNo === 2 && !r.reused);
const conc = await Promise.all([4, 5, 6].map((n) => finalize(worker, R1, ts, appPdf(n, "c"))));
const nos = conc.map((x) => x.versionNo).sort();
check("Concurrent productions get distinct version numbers", conc.every((x) => x.status === 200) && new Set(nos).size === 3, nos.join(","));

// ── 5. Other people's reports, no session, bad input ───────────────────
r = await finalize(worker2, R1, ts, appPdf(1, "x"));
check("Another worker cannot produce a PDF of a report that is not theirs (404)", r.status === 404);
r = await finalize(worker, R1, ts, appPdf(1, "x"), { token: KEY });
check("No user session: refused (401)", r.status === 401);
r = await finalize(worker, R1, ts, new TextEncoder().encode("%PDF-1.4 not really"));
check("Not a PDF: refused (400)", r.status === 400, `${r.status} ${JSON.stringify(r.json)}`);

// ── 6. Direct database / storage bypass attempts ───────────────────────
for (const [who, u] of [["Worker", worker], ["Admin", admin]]) {
  const rec = await u.c.rpc("pdf_record_version", { p_id: randomUUID(), p_report_id: R1, p_report_type: "x", p_actor: u.id,
    p_watermark_id: "SB-AAAAA-BBBBB-CCCCCC", p_file_sha: "0", p_content_sha: "0", p_storage_path: "x", p_size: 1, p_pages: 1, p_report_updated_at: 1 });
  check(`${who}: cannot record a PDF version directly`, !!rec.error, rec.error?.code);
  const lg = await u.c.rpc("pdf_log_event", { p_action: "pdf_refused", p_actor: owner.id, p_report_id: R1, p_report_type: "x", p_details: {} });
  check(`${who}: cannot write to the activity log or forge an actor`, !!lg.error, lg.error?.code);
  const ls = await u.c.rpc("archive_list_reports", {});
  check(`${who}: the archive returns nothing`, !ls.error && (ls.data?.length ?? 0) === 0);
  const gr = await u.c.rpc("archive_get_report", { p_id: R1 });
  check(`${who}: cannot open a report in the archive`, !gr.error && gr.data === null);
  const rs = await u.c.rpc("archive_restore_report", { p_id: R1 });
  check(`${who}: cannot restore`, !rs.error && rs.data === false);
  const ac = await u.c.rpc("archive_audit_check");
  check(`${who}: cannot run the log check`, !ac.error && ac.data === null);
  const st = await u.c.storage.from("report-pdfs").list(R1);
  check(`${who}: cannot list stored PDFs`, (st.data?.length ?? 0) === 0);
  const dl = await u.c.storage.from("report-pdfs").download(`${R1}/${v1.version}.pdf`);
  check(`${who}: cannot download a stored PDF`, !!dl.error);
  const up = await u.c.storage.from("report-pdfs").upload(`${R1}/${v1.version}.pdf`, new Blob(["x"]), { upsert: true });
  check(`${who}: cannot overwrite a stored PDF`, !!up.error);
  const rm = await u.c.storage.from("report-pdfs").remove([`${R1}/${v1.version}.pdf`]);
  check(`${who}: cannot delete a stored PDF`, !!rm.error || (rm.data?.length ?? 0) === 0);
  const dw = await ownerCall(u, "download", { version_id: v1.version });
  check(`${who}: the download service refuses (403)`, dw.status === 403);
  const vf = await ownerCall(u, "verify", v1.file, false);
  check(`${who}: the check-a-PDF service refuses (403)`, vf.status === 403);
  const esc = await u.c.from("profiles").update({ role: "owner" }).eq("user_id", u.id).select("role");
  const { data: prof } = await u.c.from("profiles").select("role").eq("user_id", u.id).single();
  check(`${who}: cannot raise their own role`, prof.role !== "owner", JSON.stringify(esc.error?.code ?? esc.data));
}
const audit = await worker.c.schema("audit").from("events").select("*").limit(1);
check("The activity log is not reachable through the API at all", !!audit.error, audit.error?.code);
const arch = await worker.c.schema("archive").from("pdf_versions").select("*").limit(1);
check("The PDF version table is not reachable through the API at all", !!arch.error, arch.error?.code);

const { data: forged } = await worker.c.from("reports").update({ device_id: worker2.id, created_at: 1, deleted_at: new Date().toISOString() }).eq("id", R1).select("device_id, created_at, deleted_at");
check("Worker: cannot change owner, creation time or deletion fields directly", forged?.[0]?.device_id === worker.id && forged?.[0]?.created_at !== 1 && forged?.[0]?.deleted_at === null);

const RI = `${run}-w-inserted-deleted`;
const ins = await worker.c.from("reports").insert({ id: RI, device_id: worker.id, data: { id: RI }, created_at: 1, updated_at: 1, deleted_at: new Date().toISOString(), identity_locked_at: new Date().toISOString() }).select("deleted_at, identity_locked_at");
check("Worker: cannot create a report already deleted or locked", ins.data?.[0]?.deleted_at === null && ins.data?.[0]?.identity_locked_at === null);
const insOther = await worker.c.from("reports").insert({ id: `${run}-impersonate`, device_id: worker2.id, data: {}, created_at: 1, updated_at: 1 });
check("Worker: cannot create a report in someone else's name", !!insOther.error, insOther.error?.code);

// ── 7. Delete: hidden from the worker, kept, visible to the owner ──────
const del = await worker.c.from("reports").delete().eq("id", R1);
const afterDel = await read(worker, R1);
check("Worker: delete works and the report disappears from their list", !del.error && afterDel.data === null);
const { data: list } = await worker.c.rpc("list_report_summaries");
check("Worker: the deleted report is not in their summaries either", !(list ?? []).some((s) => s.id === R1));
const { data: arc } = await owner.c.rpc("archive_list_reports", { p_report_id: R1 });
check("Owner: the deleted report is in the archive, with all its PDFs", arc?.[0]?.status === "deleted" && arc?.[0]?.pdf_count >= 5, JSON.stringify({ status: arc?.[0]?.status, pdfs: arc?.[0]?.pdf_count, deleted_by: arc?.[0]?.deleted_by_name }));
r = await finalize(worker, R1, ts, appPdf(1, "z"));
check("Worker: no PDF of a deleted report", r.status === 404 || r.status === 409);
const upd = await worker.c.from("reports").update({ data: { x: 1 } }).eq("id", R1).select("id");
check("Worker: cannot edit a deleted report", (upd.data?.length ?? 0) === 0);
const reins = await worker.c.from("reports").insert({ id: R1, device_id: worker.id, data: { id: R1 }, created_at: 1, updated_at: 1 });
check("Worker: cannot replace a deleted report by inserting it again", !!reins.error, reins.error?.code);

// ── 8. Owner: details, download, verify, restore, log integrity ────────
const { data: det } = await owner.c.rpc("archive_get_report", { p_id: R1 });
const actions = new Set((det?.events ?? []).map((e) => e.action));
check("Owner: the report's history is complete", ["report_created", "pdf_refused", "pdf_generated", "pdf_regenerated", "pdf_reissued", "report_deleted", "tamper_attempt"].every((a) => actions.has(a)), [...actions].join(","));
check("Owner: every version is listed", (det?.versions ?? []).length >= 5);
const dw = await ownerCall(owner, "download", { version_id: v1.version });
let dlOk = false;
if (dw.json?.url) { const f = new Uint8Array(await (await fetch(dw.json.url)).arrayBuffer()); dlOk = sha(f) === v1.sha; }
check("Owner: the stored original downloads intact (same sha256)", dlOk);
const vf = await ownerCall(owner, "verify", v1.file, false);
check("Owner: checking the original finds it exactly, with a valid signature", vf.json?.identical_to_original === true && vf.json?.signature_valid === true && vf.json?.codes?.every((c) => c.issued_by_this_system));
const resaved = await (await PDFDocument.load(v1.file)).save({ useObjectStreams: true });
const vf2 = await ownerCall(owner, "verify", resaved, false);
check("Owner: a re-saved copy is not identical but is still traced to its version", vf2.json?.identical_to_original === false && vf2.json?.versions?.some((v) => v.id === v1.version));
const fake = await ownerCall(owner, "verify", appPdf(1, "never-marked"), false);
check("Owner: a PDF this system never produced shows no code", (fake.json?.codes ?? []).length === 0);
const { data: found } = await owner.c.rpc("archive_find_watermark", { p_code: vf.json?.codes?.[0]?.code ?? "" });
check("Owner: search by reference code finds the version", (found ?? []).some((v) => v.id === v1.version));
const { data: restored } = await owner.c.rpc("archive_restore_report", { p_id: R1 });
const back = await read(worker, R1);
check("Owner: restore brings the report back to the worker", restored === true && !!back.data);
const { data: chain } = await owner.c.rpc("archive_audit_check");
check("The activity log's hash chain is intact", chain?.intact === true, `${chain?.events} events`);

const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
