# Report numbers: database layer

Every final report of שמר בטיחות יועצים בע"מ gets a permanent number, `SH-2026-00001`. Institutional reports (`education_safety`, `welfare_inspection`) get none; any type added later is numbered by itself.

| File | What it is |
|---|---|
| `01_report_numbers.sql` | The registry, the allocation, the search and the retroactive numbering. Safe to re-run. Needs `../report-protection/01_report_protection.sql` first. |
| `02_report_numbers_ROLLBACK.sql` | Returns lists and functions to what they were. Every number already given stays in the registry. |

The edge function `supabase/functions/report-pdf` (with `_shared/report-rules.ts`) and the app version belong with this layer.

## Status

- Tested on a local PostgreSQL 17 with a stand-in for the Supabase services (`scripts/report-numbers`).
- Applied to TEST (`lbyunqijwtwviothfwnh`) on 22.12.2026, with the retroactive numbering (102 reports, SH-2026-00001 to SH-2026-00102) and `report-pdf` deployed. A report produced there afterwards printed its number.
- **Not applied to LIVE.** LIVE needs the owner's explicit approval.

## Speed

Measured on TEST, 22.12.2026, iPhone-shaped headless Edge, CPU 4x slower, against today's app (no server step): the server step adds about 1 s to a small report and about 2 s to a 20-photo report. Before `forceFunctionRegion` it added about 3 s: the function ran in Europe, next to the phone, and each of its database steps went to Sydney.

## How a number is given

1. The app asks `report-pdf` to **reserve** a number. The counter row of the company and year is locked, so two employees never get one number.
2. The PDF is drawn with the number in it.
3. The final PDF is recorded and the number is **issued** in the same transaction. Only then is it shown.

A failure after step 1 leaves the number reserved for the same report, and the retry uses it. A number reserved in one year and never used is set aside (`void`) if the report is first produced in the next year; that number is not given to another report. This, and a reserved report that is never produced, are the only ways a year can have a gap.

The year is the year in Israel. Nobody can edit or remove a number: not the owner, not the service key.

## Applying (TEST first, then LIVE after approval)

The order matters: database, then function, then app. The new app needs the new function, and the new function needs the new database.

1. Full backup of the database (dashboard → Database → Backups). Note its time.
2. LIVE only, not there yet: everything in `../report-protection/README.md`, steps 2 to 4 (`WATERMARK_SECRET`, `ALLOWED_ORIGINS`, `01_report_protection.sql`).
3. Run `01_report_numbers.sql` in the SQL editor.
4. Retroactive numbering, **before** the app is published (see below). Afterwards it stops, because older reports would get higher numbers than new ones.
5. Deploy `report-pdf`.
6. Publish the app (merge to `main`).
7. Check: one final PDF, its number in the PDF, the list and the archive.

To back out: publish the previous app, deploy the previous function, then run `02_report_numbers_ROLLBACK.sql`.

## Reports finished before there were numbers

```sql
select * from numbering.backfill_plan();   -- changes nothing
```

- `number`: the archive holds its first final PDF; it will be numbered by that date.
- `review`: no final PDF on record, or no known author. It is **not** numbered until someone decides:

```sql
insert into numbering.backfill_decisions (report_id, decision, final_at, note)
values ('<report id>', 'number', '2026-09-14 10:00+03', 'approved by the owner on …');  -- or 'skip'
```

- `institutional`, `skip`: never numbered.

Then:

```sql
select * from numbering.backfill_apply('approved by the owner on …');
```

Running it again numbers nothing twice. Old PDFs, their fingerprints and the reports' content and dates stay as they are.

## Tests

`PG_HOME` points to a PostgreSQL 17 folder, `PG_MODULES` to a `node_modules` with `pg`.

```
node scripts/report-numbers/local-db.mjs start <data folder>
node scripts/report-numbers/db-test.mjs
node scripts/report-numbers/db-speed.mjs
node scripts/report-numbers/local-db.mjs stop <data folder>
```
