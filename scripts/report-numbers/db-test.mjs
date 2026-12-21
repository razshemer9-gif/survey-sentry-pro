// Tests of supabase/report-numbers on a local database (see local-db.mjs):
// allocation, concurrency, the turn of the year, permissions, search,
// retroactive numbering, re-running and rolling back.
import { randomUUID } from "node:crypto";
import { freshDatabase, pool, sqlOf } from "./local-db.mjs";

const DB = "numbers_test";
let failed = 0, passed = 0;
const ok = (cond, what, extra = "") => {
  if (cond) { passed++; console.log("  ok  ", what); } else { failed++; console.log("  FAIL", what, extra); }
};
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what, `got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);

await freshDatabase(DB);
const db = pool(DB, 60);

/** Runs as the server (no claims), the service role, or a signed-in user. */
async function as(who, sql, args = []) {
  const c = await db.connect();
  try {
    await c.query("begin");
    if (who) {
      const role = who === "service" ? "service_role" : "authenticated";
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(who === "service" ? { role } : { role, sub: who })]);
      await c.query(`set local role ${role}`);
    }
    const r = await c.query(sql, args);
    await c.query("commit");
    return r.rows;
  } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}
const refused = async (p, what, code) => {
  try { await p; ok(false, what, "was allowed"); } catch (e) { ok(!code || e.code === code, what, `${e.code} ${e.message}`); }
};

const people = {};
for (const [k, role] of [["owner", "owner"], ["admin", "admin"], ["dana", "employee"], ["avi", "employee"]]) {
  people[k] = randomUUID();
  await db.query("insert into auth.users (id, email) values ($1, $2)", [people[k], `${k}@test.invalid`]);
  await db.query("update public.profiles set role = $2, full_name = $3 where user_id = $1", [people[k], role, k]);
}
const NOW = Date.now();
async function report(owner, type, fields = {}, at = NOW) {
  const id = randomUUID();
  await as(people[owner], "insert into public.reports (id, device_id, data, created_at, updated_at) values ($1,$2,$3,$4,$4)",
           [id, people[owner], JSON.stringify({ id, surveyType: type, placeName: "אתר", items: [], ...fields }), at]);
  return id;
}
const reserve = async (id, who = "dana") => (await as("service", "select public.pdf_reserve_number($1,$2) n", [id, people[who]]))[0].n;
async function record(id, no, who = "dana") {
  const [r] = await as("service", "select data->>'surveyType' t, updated_at u, public.identity_fingerprint(r) f from public.reports r where id=$1", [id]);
  const v = randomUUID();
  const [out] = await as("service", `select public.pdf_record_numbered(p_report_no=>$1,p_id=>$2,p_report_id=>$3,p_report_type=>$4,p_actor=>$5,
     p_watermark_id=>$6,p_file_sha=>$7,p_content_sha=>$8,p_storage_path=>$9,p_size=>1,p_pages=>1,p_report_updated_at=>$10,p_identity_fp=>$11) j`,
     [no, v, id, r.t, people[who], `SB-${v.slice(0, 8)}`, v, v, `${id}/${v}.pdf`, r.u, r.f]);
  return out.j;
}
const produce = async (id, who) => { const n = await reserve(id, who); await record(id, n, who); return n; };
const shown = async (id) => (await db.query("select report_no from public.reports where id=$1", [id])).rows[0].report_no;
const search = (who, q) => as(people[who], "select id, summary->>'reportNo' no, matched from public.search_reports($1)", [q]);
const year = (await db.query("select numbering.israel_year(now()) y")).rows[0].y;
const no = (n, y = year) => `SH-${y}-${String(n).padStart(5, "0")}`;

console.log("first production");
const a = await report("dana", "general_safety", { placeName: "בית אבות אורנים", clientName: "עיריית גדרה", address: "הרצל 5", reportNo: "SH-1999-00001" });
eq((await db.query("select data ? 'reportNo' h from public.reports where id=$1", [a])).rows[0].h, false, "a number sent inside the report's data is dropped");
eq(await reserve(a), no(1), "the first report of the year is 00001");
eq(await shown(a), null, "a reserved number is not shown");
eq(await reserve(a), no(1), "a retry after a failed production gets the same number");
await refused(record(a, null), "a PDF of a numbered type without its number is refused", "RP422");
await refused(record(a, no(7)), "a PDF with a number that is not the report's is refused", "RP409");
await record(a, no(1));
eq(await shown(a), no(1), "after the final PDF the report shows its number");
eq((await db.query("select summary->>'reportNo' n from public.report_summaries where id=$1", [a])).rows[0].n, no(1), "and so does its list row");
eq((await db.query("select report_no n from archive.pdf_versions where report_id=$1", [a])).rows[0].n, no(1), "and the stored version");
await as(people.dana, "update public.reports set data = data || '{\"generalNotes\":\"עוד\"}', updated_at = updated_at + 1 where id=$1", [a]);
eq(await produce(a), no(1), "an edited report produced again keeps its number");
eq((await db.query("select count(*)::int c from archive.pdf_versions where report_id=$1 and report_no=$2", [a, no(1)])).rows[0].c, 2, "both versions carry it");

console.log("institutional and future types");
for (const t of ["education_safety", "welfare_inspection"]) {
  const i = await report("dana", t);
  eq(await reserve(i), null, `${t}: no number`);
  await record(i, null);
  eq(await shown(i), null, `${t}: produced without one`);
}
eq((await db.query("select last_no from numbering.counters where year=$1", [year])).rows[0].last_no, 1, "and the counter did not move");
const f = await report("dana", "some_type_of_2031");
eq(await produce(f), no(2), "a type added later is numbered by itself");

console.log("parallel production");
const many = await Promise.all(Array.from({ length: 40 }, (_, i) => report(i % 2 ? "dana" : "avi", "accessibility")));
const got = await Promise.all(many.map((id, i) => reserve(id, i % 2 ? "dana" : "avi")));
eq([...got].sort(), Array.from({ length: 40 }, (_, i) => no(i + 3)), "40 at once: 40 different numbers, no gap");
const one = await report("dana", "accessibility");
const same = await Promise.all(Array.from({ length: 25 }, () => reserve(one)));
eq([...new Set(same)], [no(43)], "25 taps on one report: one number");
await Promise.all(many.map((id, i) => record(id, got[i], i % 2 ? "dana" : "avi")));
eq((await Promise.all(many.map(shown))), got, "each report ends with the number it reserved");
const lost = await report("dana", "accessibility");
{ // the connection drops before the reservation is committed
  const c = await db.connect();
  await c.query("begin"); await c.query("select numbering.reserve($1,$2,now())", [lost, people.dana]); await c.query("rollback"); c.release();
}
eq(await reserve(lost), no(44), "a reservation that was rolled back took no number");

console.log("copies, deletion, restore");
const copy = await report("dana", "general_safety", { duplicatedFrom: a, copiedFromId: a, reportNo: no(1) });
eq(await shown(copy), null, "a copy has no number");
eq(await produce(copy), no(45), "its final PDF gives it a new one");
await as(people.dana, "delete from public.reports where id=$1", [a]);
eq(await shown(a), no(1), "a deleted report keeps its number");
await refused(reserve(a), "a deleted report is not produced", "RP409");
await as(people.owner, "select public.archive_restore_report($1)", [a]);
eq(await produce(a), no(1), "restored, it is produced with the same number");
const gone = await report("dana", "risk_survey");
eq(await produce(gone), no(46), "a report about to be purged has 46");
await db.query("select archive.purge_report($1, 'test')", [gone]);
eq(await produce(await report("dana", "risk_survey")), no(47), "a purged report's number is not given again");

console.log("the turn of the year, in Israel");
const at = (id, t) => db.query("select numbering.reserve($1,$2,$3) n", [id, people.dana, t]).then((r) => r.rows[0].n);
const y1 = await report("dana", "accessibility"), y2 = await report("dana", "accessibility"), y3 = await report("dana", "accessibility");
eq(await at(y1, "2030-12-31T21:59:59Z"), no(1, 2030), "31.12 at 23:59:59 in Israel is still the old year");
eq(await at(y2, "2030-12-31T22:00:00Z"), no(1, 2031), "a second later the count starts again");
eq(await at(y1, "2030-12-31T22:00:05Z"), no(2, 2031), "a number reserved and not used last year is replaced");
eq((await db.query("select status from numbering.report_numbers where report_no=$1", [no(1, 2030)])).rows[0].status, "void", "and set aside");
eq(await at(y3, "2030-12-31T21:00:00Z"), no(2, 2030), "never to be given to another report");
await record(y3, no(2, 2030));
eq(await at(y3, "2031-06-01T00:00:00Z"), no(2, 2030), "a report produced in one year keeps that number in the next");
eq((await db.query("select numbering.format_no('SH',2026,123456) n")).rows[0].n, "SH-2026-123456", "the hundred-thousandth report has six digits");

console.log("nobody changes a number");
await as(people.dana, "update public.reports set report_no='SH-2026-99999' where id=$1", [copy]);
eq(await shown(copy), no(45), "an employee cannot");
await as(people.owner, "update public.reports set report_no='SH-2026-99999' where id=$1", [copy]);
eq(await shown(copy), no(45), "the owner cannot");
await as("service", "update public.reports set report_no='SH-2026-99999' where id=$1", [copy]);
eq(await shown(copy), no(45), "the server key cannot");
eq((await db.query("select count(*)::int c from audit.events where action='tamper_attempt' and report_id=$1", [copy])).rows[0].c, 2, "the attempts are in the log");
await refused(db.query("update numbering.report_numbers set seq=900 where report_no=$1", [no(45)]), "the registry refuses an edit", "42501");
await refused(db.query("delete from numbering.report_numbers where report_no=$1", [no(45)]), "and a removal", "42501");
await refused(db.query("truncate numbering.report_numbers"), "and being emptied", "42501");
await refused(db.query("update numbering.counters set last_no=1 where year=$1", [year]), "a counter does not go back", "42501");
for (const who of ["dana", "admin", "owner"]) {
  await refused(as(people[who], "select public.pdf_reserve_number($1,$2)", [copy, people[who]]), `${who} cannot call the allocation`, "42501");
  await refused(as(people[who], "select * from numbering.report_numbers"), `${who} cannot read the registry`, "42501");
}

console.log("search");
for (const q of [no(1), no(1).toLowerCase(), `SH${year}00001`, `${year}-00001`, `${year}-1`, "00001", "1", ` sh ${year} 00001 `, `SH–${year}–00001`, `\u2066${no(1)}\u2069`]) {
  const r = await search("owner", q);
  ok(r[0]?.id === a && r[0]?.matched === "number", `"${q}" finds it first`, JSON.stringify(r[0]));
}
eq((await search("owner", "2")).filter((r) => r.matched === "number").map((r) => r.no), [no(2, 2030), no(2)], "one number in two years: both, newest year first");
eq((await search("owner", `${year}-2`)).map((r) => r.no), [no(2)], "with the year: that one only");
eq((await search("dana", got[0])).length, 0, "an employee who guesses another's number finds nothing");
eq((await search("avi", got[0])).map((r) => r.no), [got[0]], "its author finds it");
eq((await search("admin", got[0])).length, 0, "an admin sees no more than before");
eq((await search("dana", "אורנים")).map((r) => r.id), [a], "by name");
eq((await search("dana", "גדרה")).map((r) => r.id), [a], "by client");
eq((await search("dana", "הרצל 5")).map((r) => r.id), [a], "by address");
eq((await search("dana", "50%")).length + (await search("dana", "_")).length, 0, "wildcards are plain characters");
const b8 = await report("dana", "accessibility_form_8", { placeName: "", form8BusinessName: "קפה נמרוד" });
eq((await search("dana", "נמרוד")).map((r) => r.id), [b8], "a form 8 by its business");
await as(people.dana, "delete from public.reports where id=$1", [a]);
eq((await search("dana", no(1))).length + (await search("owner", no(1))).length, 0, "a deleted report is not in the lists");
const arch = (who, n) => as(people[who], "select id, report_no, status, total_count::int from public.archive_list_numbered($1)", [n]);
eq(await arch("owner", "1"), [{ id: a, report_no: no(1), status: "deleted", total_count: 1 }], "the owner finds it in the archive by its number");
eq((await arch("dana", "1")).length + (await arch("admin", "1")).length, 0, "nobody else does");
ok((await arch("owner", null)).some((r) => r.report_no === no(2)), "the archive list shows the numbers");
await as(people.owner, "select public.archive_restore_report($1)", [a]);
for (const who of ["owner", "admin", "dana", "avi"]) {
  const [d] = await as(people[who], `select (select array_agg(id order by id) from public.search_reports('אתר', 200)) a,
     (select array_agg(id order by id) from public.report_summaries where search_text ilike '%אתר%' and deleted_at is null) b`);
  eq(d.a, d.b, `${who}: search finds exactly what row security shows (${d.b?.length ?? 0})`);
}
eq(await as(null, "select * from public.search_reports('1')"), [], "nobody signed in: nothing");

console.log("the activity log");
eq((await db.query("select action, count(*)::int c from audit.events where action like 'number_%' group by 1 order by 1")).rows.map((r) => r.action),
   ["number_assigned", "number_reserved", "number_voided"], "reservation, assignment and setting aside are logged");
eq((await db.query("select * from audit.verify_chain()")).rows, [], "the log's chain is whole");

console.log("retroactive numbering");
const OLD = "numbers_backfill";
await freshDatabase(OLD, 5); // the protection layer only: finished reports, no numbers
{
  const o = pool(OLD, 5);
  const uid = randomUUID();
  await o.query("insert into auth.users (id,email) values ($1,'x@test.invalid')", [uid]);
  const add = async (key, type, versions, extra = {}) => {
    const id = `${key}-${randomUUID().slice(0, 8)}`;
    await o.query("insert into public.reports (id,device_id,data,created_at,updated_at) values ($1,$2,$3,$4,$4)",
                  [id, extra.author ?? uid, JSON.stringify({ id, surveyType: type, placeName: key, items: [] }), Date.parse(extra.created ?? "2025-01-01")]);
    let n = 0;
    for (const v of versions) await o.query(`insert into archive.pdf_versions (id,report_id,report_type,version_no,produced_by,produced_at,watermark_id,file_sha256,content_sha256,storage_path,size_bytes)
      values ($1::uuid,$2,$3,$4,$5,$6,$7,$1::text,$1::text,$1::text,1)`, [randomUUID(), id, type, ++n, uid, v, `W${id}${n}`]);
    if (extra.deleted) await o.query("update public.reports set deleted_at=now() where id=$1", [id]);
    return id;
  };
  const late = await add("late", "general_safety", ["2026-05-01"], { created: "2025-02-01" });
  const first = await add("first", "accessibility", ["2026-02-01", "2026-09-01", "2026-10-01"]);
  const del = await add("deleted", "risk_survey", ["2026-03-01"], { deleted: true });
  const eve = await add("eve", "bus_stop_accessibility", ["2025-12-31T21:30:00Z"]);
  const morn = await add("morning", "bus_stop_accessibility", ["2025-12-31T22:30:00Z"]);
  const draft = await add("draft", "general_safety", []);
  const known = await add("known", "general_safety", []);
  const edu = await add("edu", "education_safety", ["2026-03-01"]);
  const orphan = await add("orphan", "general_safety", ["2026-03-01"], { author: randomUUID() });
  const before = (await o.query("select md5(string_agg(v::text, '|' order by v.id)) h from archive.pdf_versions v")).rows[0].h;
  const reportsBefore = (await o.query("select id, md5(data::text) h, updated_at from public.reports order by id")).rows;
  await o.query(sqlOf("supabase/report-numbers/01_report_numbers.sql"));
  const plan = async () => (await o.query("select * from numbering.backfill_plan()")).rows;
  const p1 = await plan();
  eq(p1.filter((r) => r.outcome === "number").map((r) => [r.report_id, r.proposed_no]),
     [[eve, no(1, 2025)], [morn, no(1, 2026)], [first, no(2, 2026)], [del, no(3, 2026)], [late, no(4, 2026)]],
     "by first final PDF, oldest first, per Israeli year, deleted ones included");
  eq(p1.filter((r) => r.outcome === "review").map((r) => r.report_id).sort(), [draft, known, orphan].sort(), "no PDF on record or no known author: for review");
  eq(p1.filter((r) => r.outcome === "institutional").map((r) => r.report_id), [edu], "institutional: not numbered");
  eq((await o.query("select count(*)::int c from numbering.report_numbers")).rows[0].c, 0, "the plan changes nothing");
  await o.query("insert into numbering.backfill_decisions (report_id, decision, final_at) values ($1,'number','2026-02-15'), ($2,'skip',null)", [known, draft]);
  const r1 = (await o.query("select * from numbering.backfill_apply('test')")).rows;
  eq(r1.length, 6, "six numbered, the reviewed one among them");
  eq(r1.find((r) => r.report_id === known).report_no, no(3, 2026), "in its place by the date decided");
  eq((await o.query("select * from numbering.backfill_apply('again')")).rows.length, 0, "run again: nothing, no duplicates");
  eq((await o.query("select md5(string_agg((to_jsonb(v) - 'report_no')::text, '|' order by v.id)) = md5(string_agg((to_jsonb(v) - 'report_no')::text, '|' order by v.id)) k, bool_and(report_no is null) n from archive.pdf_versions v")).rows[0].n, true, "no historical PDF record was given a number");
  await o.query("alter table archive.pdf_versions drop column report_no cascade");
  eq((await o.query("select md5(string_agg(v::text, '|' order by v.id)) h from archive.pdf_versions v")).rows[0].h, before, "historical PDF records are byte for byte the same");
  await o.query("alter table archive.pdf_versions add column report_no text");
  eq((await o.query("select id, md5(data::text) h, updated_at from public.reports order by id")).rows, reportsBefore, "reports' content and dates are the same");
  const next = await add("new", "general_safety", []);
  eq((await o.query("select numbering.reserve($1,$2,'2026-12-01') n", [next, uid])).rows[0].n, no(6, 2026), "new reports go on after the last");
  await o.query("insert into numbering.backfill_decisions (report_id, decision, final_at) values ($1,'number','2026-01-15')", [orphan]);
  await refused(o.query("select * from numbering.backfill_apply('late')"), "older reports are not slipped in after the count has started");
  eq((await o.query("select report_no from numbering.backfill_apply('late, understood', true)")).rows.map((r) => r.report_no), [no(7, 2026)], "unless that is said to be understood");
  eq((await o.query("select * from audit.verify_chain()")).rows, [], "the log's chain is whole");
  await o.end();
}

console.log("re-running and rolling back");
const registry = async () => (await db.query("select report_no, report_id, status from numbering.report_numbers order by 1")).rows;
const before = await registry();
await db.query(sqlOf("supabase/report-numbers/01_report_numbers.sql"));
await db.query(sqlOf("supabase/report-protection/01_report_protection.sql"));
await db.query(sqlOf("supabase/report-numbers/01_report_numbers.sql"));
eq(await registry(), before, "both files run again change no number");
const last = await produce(await report("dana", "accessibility"));
ok(Number(last.slice(-5)) > 47, "and numbering goes on", last);
await db.query(sqlOf("supabase/report-numbers/02_report_numbers_ROLLBACK.sql"));
await report("dana", "accessibility");
eq((await as(people.dana, "select * from public.list_report_summaries(5)")).length, 5, "rolled back: saving and listing work");
eq((await registry()).length, before.length + 1, "and every number given is kept");
await db.query(sqlOf("supabase/report-numbers/01_report_numbers.sql"));
eq(await shown(a), no(1), "applied again: every report shows its number again");
await db.end();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
