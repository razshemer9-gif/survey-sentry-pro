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
import { createHash, randomFillSync, randomUUID } from "node:crypto";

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

// A heavy PDF (about 12 MB, as a report full of photographs): the server
// takes a few seconds between reading the report and recording the version,
// which is the window a change during production has to hit.
function heavyPdf(label) {
  const base = Buffer.from(JPEG.split(",")[1], "base64");
  const parts = [base.subarray(0, 2)];
  for (let i = 0; i < 64; i++) {
    const seg = Buffer.alloc(65535 + 2);
    seg[0] = 0xff; seg[1] = 0xfe; seg.writeUInt16BE(65535, 2);
    randomFillSync(seg, 4);
    parts.push(seg);
  }
  parts.push(base.subarray(2));
  const img = new Uint8Array(Buffer.concat(parts));
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: [210, 297] });
  for (let i = 0; i < 3; i++) {
    if (i > 0) pdf.addPage([210, 297], "portrait");
    img[100] = i; // a different image per page
    pdf.addImage(img.slice(), "JPEG", 0, 0, 210, 297, `heavy-${label}-${i}`, "NONE");
    pdf.text(`${label} ${i + 1}`, 105, 293, { align: "center" });
  }
  return new Uint8Array(pdf.output("arraybuffer"));
}

/**
 * A production with a change made by someone else `delayMs` after it was
 * sent. Too early, the server reads the changed report (not_synced); too
 * late, the version is already recorded (200). In between is the race.
 * Searches the delay on fresh reports until the change lands in the window.
 */
async function raceSearch(u, makeReport, change, pdf) {
  let lo = 0, hi = 20000, attempts = [];
  for (let i = 0; i < 10; i++) {
    const delay = Math.round((lo + hi) / 2);
    const { id, ts } = await makeReport(i);
    const prod = finalize(u, id, ts, pdf);
    await new Promise((r) => setTimeout(r, delay));
    await change(id);
    const r = await prod;
    attempts.push(`${delay}ms:${r.status}/${r.json?.error ?? "ok"}`);
    if (r.status === 409 && r.json?.error === "changed_during_production") return { r, id, delay, attempts };
    if (r.status === 409 && r.json?.error === "not_synced") lo = delay; else hi = delay;
  }
  return { r: null, attempts };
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
    p_watermark_id: "SB-AAAAA-BBBBB-CCCCCC", p_file_sha: "0", p_content_sha: "0", p_storage_path: "x", p_size: 1, p_pages: 1, p_report_updated_at: 1, p_identity_fp: "x" });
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

// ── 9. Bus stop report: additional stops locked for Workers ────────────
const stop = (id, address, n) => ({ id, address, busStopNumber: n, items: [] });
const RB = `${run}-bus`;
let tsB = await newReport(worker, RB, {
  surveyType: "bus_stop_accessibility", address: "שדרות הבדיקה 10", busStopNumber: "100", placeName: "תחנה 100",
  generalNotes: "נבדק בשטח", busStopsMore: [stop("s1", "רחוב א 1", "101"), stop("s2", "רחוב ב 2", "102")],
});
const busData = async (u = worker) => (await read(u, RB)).data;
const lockedOf = async (u, id) => (await u.c.from("reports").select("locked_identity").eq("id", id).maybeSingle()).data?.locked_identity?.busStops ?? null;
let b;
const vCount = async (id) => ((await owner.c.rpc("archive_get_report", { p_id: id })).data?.versions ?? []).length;

// 9a. Changes while the PDF is being produced (first PDF, report not yet locked).
const heavy = heavyPdf("race");
const busReport = (u, tag) => async (i) => {
  const id = `${run}-race-${tag}-${i}`;
  const ts = await newReport(u, id, { surveyType: "bus_stop_accessibility", address: "רחוב המרוץ 1", placeName: "מרוץ",
                                       generalNotes: "נבדק", busStopsMore: [stop("s1", "רחוב א 1", "101")] });
  return { id, ts };
};
const lockedNow = async (id) => (await read(worker, id)).data?.identity_locked_at ?? null;
let race = await raceSearch(worker, busReport(worker, "name"), (id) => update(worker, id, { placeName: "שם אחר באמצע" }), heavy);
check("Race: the site name changed during production - no PDF issued (409)", !!race.r, race.attempts.join(" "));
check("Race: after the refusal nothing is locked and no version is recorded", race.r && !(await lockedNow(race.id)) && (await vCount(race.id)) === 0);
const { data: raceDet } = await owner.c.rpc("archive_get_report", { p_id: race.id ?? "" });
check("Owner: the refused production is in the log, with its stored file", (raceDet?.events ?? []).some((e) => e.action === "pdf_refused" && e.details?.reason === "changed_during_production" && e.details?.file_sha256));
const raceDelay = race.delay;
race = await raceSearch(worker, busReport(worker, "stop"), async (id) => {
  const { data: x } = await read(worker, id); await update(worker, id, { busStopsMore: x.data.busStopsMore.map((s) => ({ ...s, address: "רחוב אחר" })) });
}, heavy);
check("Race: a stop address changed during production - no PDF issued (409)", !!race.r, race.attempts.join(" "));
race = await raceSearch(admin, busReport(admin, "admin"), (id) => update(admin, id, { address: "רחוב המנהל 9" }), heavy);
check("Race applies to Admin too: an identity change during production issues no PDF (409)", !!race.r, race.attempts.join(" "));
{
  const { id, ts } = await busReport(worker, "notes")(0);
  const prod = finalize(worker, id, ts, heavy);
  await new Promise((r) => setTimeout(r, raceDelay ?? 3000));
  await update(worker, id, { generalNotes: "הערה שנכתבה בזמן ההפקה" });
  const rn = await prod;
  check("Other work saved during production does not stop the PDF", rn.status === 200 && (await read(worker, id)).data.data.generalNotes === "הערה שנכתבה בזמן ההפקה", `${rn.status} ${rn.json?.error ?? ""}`);
}

r = await finalize(worker, RB, tsB, appPdf(2, "bus-v1"));
b = await busData();
check("Bus stop: the first final PDF locks the report and both stops", r.status === 200 && !!b.identity_locked_at, JSON.stringify(await lockedOf(worker, RB)));

// 9b. Worker after the lock.
let d = b.data;
({ res: { data: [{ data: d }] } } = await update(worker, RB, { busStopsMore: d.busStopsMore.map((s) => (s.id === "s1" ? { ...s, address: "כתובת מזויפת" } : s)) }));
check("Worker: cannot change a locked stop's address (restored)", d.busStopsMore.find((s) => s.id === "s1")?.address === "רחוב א 1");
({ res: { data: [{ data: d }] } } = await update(worker, RB, { busStopsMore: d.busStopsMore.filter((s) => s.id !== "s2") }));
check("Worker: cannot remove a locked stop (put back with its address)", d.busStopsMore.find((s) => s.id === "s2")?.address === "רחוב ב 2");
({ res: { data: [{ data: d }] } } = await update(worker, RB, { busStopsMore: [...d.busStopsMore, stop("s3", "רחוב ג 3", "103")] }));
({ res: { data: [{ data: d }] } } = await update(worker, RB, { busStopsMore: d.busStopsMore.map((s) => (s.id === "s3" ? { ...s, address: "רחוב ג 33" } : s)) }));
check("Worker: a stop added after the PDF can still be filled in and corrected", d.busStopsMore.find((s) => s.id === "s3")?.address === "רחוב ג 33");
({ res: { data: [{ data: d }] } } = await update(worker, RB, { busStopsMore: d.busStopsMore.map((s) => (s.id === "s1" ? { ...s, notes: "הערה לתחנה" } : s)) }));
check("Worker: the rest of a locked stop (its notes) stays editable", d.busStopsMore.find((s) => s.id === "s1")?.notes === "הערה לתחנה");
const forge = await worker.c.from("reports").update({ locked_identity: {} }).eq("id", RB).select("identity_locked_at");
check("Worker: cannot clear what is locked", !forge.error && Object.keys((await lockedOf(worker, RB)) ?? {}).length === 2);
const { data: busDet } = await owner.c.rpc("archive_get_report", { p_id: RB });
const stopTamper = (busDet?.events ?? []).filter((e) => e.action === "tamper_attempt" && JSON.stringify(e.details).includes("data.busStopsMore"));
check("Owner: each attempt on a locked stop is in the log", stopTamper.length >= 2, `${stopTamper.length} entries`);

// 9c. The next final PDF locks the stop added since.
tsB = (await busData()).updated_at;
r = await finalize(worker, RB, tsB, appPdf(3, "bus-v2"));
const locked2 = await lockedOf(worker, RB);
check("Bus stop: the next final PDF also locks the stop added since", r.status === 200 && locked2?.s3 === "רחוב ג 33", JSON.stringify(locked2));

// 9d. Parallel productions while the Worker tries to change the locked identity.
tsB = (await busData()).updated_at;
const parAll = await Promise.all([
  ...[1, 2, 3].map((n) => finalize(worker, RB, tsB, heavyPdf(`par${n}`))),
  (async () => { await new Promise((x) => setTimeout(x, raceDelay ?? 3000)); return update(worker, RB, { placeName: "ניסיון בזמן הפקות", address: "כתובת אחרת" }); })(),
]);
const parPdfs = parAll.slice(0, 3);
b = await busData();
const parOk = parPdfs.filter((x) => x.status === 200);
check("Parallel productions + an identity change by the Worker: the change is undone; every PDF issued has its own version",
      parOk.length >= 1 && parPdfs.every((x) => x.status === 200 || x.json?.error === "not_synced")
      && new Set(parOk.map((x) => x.versionNo)).size === parOk.length && b.data.placeName === "תחנה 100" && b.data.address === "שדרות הבדיקה 10",
      parPdfs.map((x) => `${x.status}/${x.versionNo || x.json?.error}`).join(","));

// 9e. Admin is not restricted.
const RBA = `${run}-bus-admin`;
const tsBA = await newReport(admin, RBA, { surveyType: "bus_stop_accessibility", address: "רחוב המנהל 1", busStopsMore: [stop("a1", "רחוב המנהל 2", "201")] });
r = await finalize(admin, RBA, tsBA, appPdf(1, "bus-admin"));
const { res: { data: [{ data: dA }] } } = await update(admin, RBA, { busStopsMore: [stop("a1", "כתובת שהמנהל תיקן", "201")] });
check("Admin: may still change a stop address after the PDF", r.status === 200 && dA.busStopsMore[0].address === "כתובת שהמנהל תיקן");

// ── 10. The report data each PDF was drawn from is kept ────────────────
const fakePhoto = (n) => `data:image/jpeg;base64,${Buffer.alloc(3000, n).toString("base64")}`;
const RD = `${run}-data`;
let tsD = await newReport(worker, RD, {
  surveyType: "general_safety", placeName: "אתר הנתונים", address: "רחוב הנתונים 1", generalNotes: "הערה בזמן ההפקה הראשונה",
  items: [{ id: "d1", title: "ממצא", fieldNotes: "מצב קיים", photo: fakePhoto(1) }, { id: "d2", title: "ממצא 2", photo: fakePhoto(2) }],
});
const drawnFrom = (await read(worker, RD)).data.data;
r = await finalize(worker, RD, tsD, appPdf(2, "data-v1"));
let det10 = (await owner.c.rpc("archive_get_report", { p_id: RD })).data;
const v1d = det10?.versions?.[0];
const { data: kept1 } = await owner.c.rpc("archive_get_version_data", { p_version_id: v1d?.id });
check("Each PDF version records the report data it was drawn from", r.status === 200 && /^[0-9a-f]{64}$/.test(v1d?.report_data_sha256 ?? ""));
check("Owner: the kept data is the report exactly as drawn, photographs included",
      JSON.stringify(kept1) === JSON.stringify(drawnFrom), `${JSON.stringify(kept1)?.length} vs ${JSON.stringify(drawnFrom).length} chars`);

// Saved during production: the PDF and its kept data are both of the copy it was drawn from.
({ now: tsD } = await update(worker, RD, { generalNotes: "לפני ההפקה השנייה" }));
const drawnFrom2 = (await read(worker, RD)).data.data;
{
  const prod = finalize(worker, RD, tsD, heavyPdf("data-v2"));
  await new Promise((x) => setTimeout(x, raceDelay ?? 3000));
  await update(worker, RD, { generalNotes: "נכתב בזמן ההפקה השנייה" });
  r = await prod;
}
det10 = (await owner.c.rpc("archive_get_report", { p_id: RD })).data;
const v2d = det10?.versions?.find((v) => v.version_no === 2);
const { data: kept2 } = await owner.c.rpc("archive_get_version_data", { p_version_id: v2d?.id });
check("A note saved while the PDF was produced: the kept data is the copy the PDF was drawn from",
      r.status === 200 && kept2?.generalNotes === "לפני ההפקה השנייה" && JSON.stringify(kept2) === JSON.stringify(drawnFrom2)
      && (await read(worker, RD)).data.data.generalNotes === "נכתב בזמן ההפקה השנייה", `${r.status} ${kept2?.generalNotes}`);
check("Each version keeps its own data", v1d?.report_data_sha256 !== v2d?.report_data_sha256 && kept1?.generalNotes === "הערה בזמן ההפקה הראשונה");

for (const [who, u] of [["Worker", worker], ["Admin", admin]]) {
  const g = await u.c.rpc("archive_get_version_data", { p_version_id: v1d?.id });
  check(`${who}: cannot read the data kept with a PDF`, !g.error && g.data === null);
  const cap = await u.c.rpc("pdf_capture_report", { p_report_id: RD, p_updated_at: tsD });
  check(`${who}: cannot keep report data directly`, !!cap.error, cap.error?.code);
}

// ── 11. Issued from a light copy, the file sent afterwards ─────────────
// The app sends the drawn file with each image replaced by its SHA-256
// (src/lib/pdf-light.ts) and gets back the marks; the whole file follows.
async function lightOf(original) {
  const tail = Buffer.from(original.subarray(original.length - 2048)).toString("latin1");
  const at = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail)[1]);
  const doc = await PDFDocument.load(original, { updateMetadata: false });
  const { PDFName, PDFRawStream } = await import("pdf-lib");
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream && obj.dict.get(PDFName.of("Subtype")) === PDFName.of("Image")) {
      doc.context.assign(ref, PDFRawStream.of(obj.dict.clone(doc.context), new TextEncoder().encode(sha(obj.contents))));
    }
  }
  const last = original[original.length - 1];
  return { light: await doc.save({ useObjectStreams: false, addDefaultPage: false }),
           shape: { length: original.length, prevXref: at, eol: last === 0x0a || last === 0x0d }, sha: sha(original) };
}
async function issueLight(u, reportId, updatedAt, original, { as = original } = {}) {
  const l = await lightOf(original);
  const declared = as === original ? l : await lightOf(as);
  const t = Date.now();
  const res = await fetch(`${FN}?action=issue`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${u.token}`, apikey: KEY, "Content-Type": "application/pdf",
      "x-report-id": reportId, "x-report-updated-at": String(updatedAt),
      "x-original-length": String(declared.shape.length), "x-original-xref": String(declared.shape.prevXref),
      "x-original-eol": declared.shape.eol ? "1" : "0", "x-original-sha256": declared.sha,
    },
    body: l.light,
  });
  const body = new Uint8Array(await res.arrayBuffer());
  const ms = Date.now() - t;
  if (!res.ok) return { status: res.status, json: JSON.parse(new TextDecoder().decode(body) || "{}"), ms };
  const ok = sha(body) === res.headers.get("x-pdf-tail-sha256");
  return { status: res.status, ok, ms, lightBytes: l.light.length, tail: body, version: res.headers.get("x-pdf-version"),
           versionNo: Number(res.headers.get("x-pdf-version-no")), file: Buffer.concat([Buffer.from(as), Buffer.from(body)]) };
}
async function uploadFile(u, versionId, bytes) {
  const res = await fetch(`${FN}?action=upload`, {
    method: "POST",
    headers: { Authorization: `Bearer ${u.token}`, apikey: KEY, "Content-Type": "application/pdf", "x-pdf-version": versionId },
    body: bytes,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const RL = `${run}-light`;
const tsL = await newReport(worker, RL, { surveyType: "general_safety", placeName: "אתר ההפקה המהירה", address: "רחוב הקליטה 3",
                                         items: [{ id: "l1", title: "ממצא", fieldNotes: "מצב קיים" }] });
const drawnL = heavyPdf("light");
const iss = await issueLight(worker, RL, tsL, drawnL);
check("Light copy: a final PDF is issued from kilobytes, not the whole file",
      iss.status === 200 && iss.ok && iss.lightBytes < drawnL.length / 50 && iss.tail.length < 20000,
      `${iss.status} light ${iss.lightBytes} B of ${drawnL.length} B, marks ${iss.tail?.length} B, ${iss.ms} ms`);
const marksL = await PDFDocument.load(iss.file ?? new Uint8Array());
check("Light copy: the drawn file + the marks is a whole PDF with the code", marksL.getPageCount() > 0
      && Buffer.from(iss.file).toString("latin1").includes("SBMark"));
check("Light copy: the report's identity is locked from the moment it is issued", !!(await lockedNow(RL)));

let detL = (await owner.c.rpc("archive_get_report", { p_id: RL })).data;
let vL = detL?.versions?.[0];
check("Archive: the version is listed, awaiting its file", vL?.version_no === 1 && vL?.file_sha256 === null && vL?.stored_at === null);
let dwL = await ownerCall(owner, "download", { version_id: iss.version });
check("Archive: no download before the file arrives", dwL.status === 409 && dwL.json?.error === "awaiting_upload", dwL.status);
let vfL = await ownerCall(owner, "verify", iss.file, false);
check("Owner check before the upload: the code is found, the file is not there to compare",
      vfL.json?.identical_to_original === false && vfL.json?.versions?.[0]?.id === iss.version && vfL.json?.versions?.[0]?.file_sha256 === null);

let up = await uploadFile(worker2, iss.version, drawnL);
check("Upload: another worker cannot send the file", up.status === 403 && up.json?.error === "not_the_producer", up.status);
up = await uploadFile(owner, iss.version, drawnL);
check("Upload: not even the owner (only the phone that produced it)", up.status === 403, up.status);
up = await uploadFile(worker, iss.version, appPdf(1, "not-the-drawn-file"));
check("Upload: a different file is refused", up.status === 422 && up.json?.error === "not_the_issued_file", up.status);
up = await uploadFile(worker, iss.version, drawnL);
check("Upload: the drawn file is stored; the archive holds exactly the file handed out",
      up.status === 200 && up.json?.file_sha256 === sha(iss.file) && up.json?.intact === true, JSON.stringify(up.json));
up = await uploadFile(worker, iss.version, drawnL);
check("Upload: sending it again changes nothing", up.status === 200 && up.json?.already === true);

detL = (await owner.c.rpc("archive_get_report", { p_id: RL })).data;
vL = detL?.versions?.[0];
dwL = await ownerCall(owner, "download", { version_id: iss.version });
const gotL = dwL.json?.url ? Buffer.from(await (await fetch(dwL.json.url)).arrayBuffer()) : Buffer.alloc(0);
check("Archive: after the upload, the stored file opens and is identical", vL?.file_sha256 === sha(iss.file) && vL?.upload_intact === true
      && sha(gotL) === sha(iss.file));
vfL = await ownerCall(owner, "verify", iss.file, false);
check("Owner check after the upload: identical to the original", vfL.json?.identical_to_original === true);
const actL = (detL?.events ?? []).map((e) => e.action);
check("Log: production and the file's arrival are both recorded", actL.includes("pdf_generated") && actL.includes("pdf_stored")
      && actL.includes("pdf_upload_refused"), actL.join(","));

// A light copy of one drawing, declared as another file: issued, but the
// file that arrives does not match what was marked - stored and flagged.
const { now: tsL2 } = await update(worker, RL, { generalNotes: "הפקה שנייה" });
const drawnA = heavyPdf("light-a"), drawnB = heavyPdf("light-b");
const bad = await issueLight(worker, RL, tsL2, drawnA, { as: drawnB });
up = bad.status === 200 ? await uploadFile(worker, bad.version, drawnB) : { status: 0, json: {} };
detL = (await owner.c.rpc("archive_get_report", { p_id: RL })).data;
const vBad = detL?.versions?.find((v) => v.id === bad.version);
check("A file that is not the one marked is stored and flagged, not hidden", up.status === 200 && up.json?.intact === false
      && vBad?.upload_intact === false, JSON.stringify(up.json));

const RL2 = `${run}-light-empty`;
const tsL3 = await newReport(worker, RL2, { surveyType: "general_safety", items: [] });
const inc = await issueLight(worker, RL2, tsL3, appPdf(1, "light-empty"));
check("Light copy: an incomplete report is still refused for a Worker", inc.status === 422 && inc.json?.error === "incomplete", inc.status);
const noShape = await fetch(`${FN}?action=issue`, { method: "POST", headers: { Authorization: `Bearer ${worker.token}`, apikey: KEY,
  "Content-Type": "application/pdf", "x-report-id": RL, "x-report-updated-at": String(tsL2) }, body: appPdf(1, "x") });
check("Light copy: without the file's shape nothing is issued", noShape.status === 400);

for (const [fn, args] of [
  ["pdf_store_version", { p_id: iss.version, p_actor: worker.id, p_file_sha: "0".repeat(64), p_storage_path: "x", p_intact: true }],
  ["pdf_pending_version", { p_id: iss.version }],
  ["pdf_record_version", { p_id: randomUUID(), p_report_id: RL, p_report_type: "general_safety", p_actor: worker.id,
    p_watermark_id: "SB-X", p_file_sha: null, p_content_sha: "x", p_storage_path: null, p_size: 1, p_pages: 1,
    p_report_updated_at: tsL2, p_identity_fp: "x", p_tail: "\\x00", p_original_sha: "x", p_original_size: 1,
    p_marked_at: new Date().toISOString() }],
]) {
  const res = await worker.c.rpc(fn, args);
  check(`Worker: cannot call ${fn}`, !!res.error, res.error?.code);
}
const { data: chainL } = await owner.c.rpc("archive_audit_check");
check("Log chain still intact", chainL?.intact === true, `${chainL?.events} events`);

const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
