// How long finding and numbering take with 100,000 reports in the database.
import { randomUUID } from "node:crypto";
import { freshDatabase, pool } from "./local-db.mjs";
const DB = "numbers_speed", N = 100_000;
await freshDatabase(DB);
const db = pool(DB, 1);
const owner = randomUUID(), dana = randomUUID();
for (const [id, role] of [[owner, "owner"], [dana, "employee"]]) {
  await db.query("insert into auth.users (id,email) values ($1::uuid,$1::uuid::text||'@test.invalid')", [id]);
  await db.query("update public.profiles set role=$2 where user_id=$1", [id, role]);
}
// Rows written straight in, as numbered reports of five years: the triggers are measured apart.
await db.query("set session_replication_role = replica");
await db.query(`insert into public.report_summaries (id, device_id, updated_at, report_no, report_year, report_seq, search_text, summary)
  select 'r'||g, case when g%20=0 then $1::text else $2::text end, 1700000000000+g, numbering.format_no('SH',2026+g%5,1+g/5), 2026+g%5, 1+g/5,
         t, jsonb_build_object('id','r'||g,'placeName',t,'items','[]'::jsonb)
  from generate_series(1,${N}) g, lateral (select (array['בית ספר','מרכז מסחרי','גן ילדים','אולם אירועים','מפעל'])[1+g%5]||' '||
    (array['הרצל','ויצמן','גדרה','אשדוד','רחובות','יבנה','חולון'])[1+g%7]||' '||g as t) x`, [dana, owner]);
await db.query("set session_replication_role = origin");
await db.query("analyze public.report_summaries");
const time = async (who, q) => {
  const ms = [];
  let n = 0;
  for (let i = 0; i < 5; i++) {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ role: "authenticated", sub: who })]);
    await db.query("set local role authenticated");
    const t = performance.now();
    n = (await db.query("select * from public.search_reports($1)", [q])).rows.length;
    ms.push(performance.now() - t);
    await db.query("commit");
  }
  return `${ms.sort((a, b) => a - b)[2].toFixed(1)} ms, ${n} found`;
};
for (const [name, who] of [["owner", owner], ["employee", dana]])
  for (const q of ["SH-2026-00042", "42", "SH-2027-0", "בית ספר", "גדרה 7777", "אין כזה דבר", "אש"]) console.log(name.padEnd(9), q.padEnd(16), await time(who, q));
const list = performance.now();
await db.query("select * from public.list_report_summaries(300)");
console.log("list of 300:", (performance.now() - list).toFixed(1), "ms");
await db.end();
