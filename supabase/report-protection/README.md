# Report protection: database layer

| File | What it is |
|---|---|
| `01_report_protection.sql` | Soft delete, the append-only activity log, the PDF version archive, the identity lock and the owner's archive functions. Safe to re-run. |
| `02_report_protection_ROLLBACK.sql` | Returns `public.reports` to its earlier behaviour and keeps everything that was preserved. |

The edge function `supabase/functions/report-pdf` and the secret `WATERMARK_SECRET` belong with this layer.

## Status

- Applied to the TEST project only (`lbyunqijwtwviothfwnh`).
- Not applied to LIVE. LIVE needs the owner's explicit approval.

## Applying to LIVE (only after approval)

1. Take a full backup of the database (dashboard → Database → Backups) and note its time.
2. Set `WATERMARK_SECRET` on the LIVE project:
   - At least 32 random characters.
   - Use a different value from TEST.
   - Keep a copy offline: without it, codes cannot be verified as genuine.
3. Set `ALLOWED_ORIGINS` on the function to the production app address.
4. Run `01_report_protection.sql` in the SQL editor.
5. Deploy `report-pdf` (with `_shared/report-rules.ts`).
6. Publish the app version that uses it.

To back out, follow the order written at the top of the rollback file.

## Retention

- **Reports:** a report is never removed by the app. Deleting one only hides it, and the owner can restore it from the archive.
- **Final PDFs:** every final PDF is kept as its own file in the private bucket `report-pdfs`, with its row in `archive.pdf_versions`. Nobody can overwrite or remove one, the service role included.
- **Final PDFs issued before their file arrives:** to make a final PDF fast on a weak connection, the phone sends only a light copy of the drawn file (each picture replaced by its SHA-256, a few kilobytes). The server checks everything as before, records the version and sends back the few bytes it adds to make the file final; the phone joins them to its file and hands it out at once. The whole drawn file follows in the background (kept on the phone in IndexedDB until it gets through), and the server stores exactly the file that was handed out (`archive.pdf_tails` keeps those bytes; the version's `file_sha256`/`storage_path` fill in once, when it arrives). Only the phone's own account can send it, and only the very file the light copy was made from (its SHA-256). Whether it is the file the server finalized is checked and recorded (`upload_intact`, the `pdf_stored` log entry). Until the file arrives the archive shows the version as awaiting its file; if the phone is wiped first, the version and its code exist on the server but the file does not.
- **Report data of each PDF:** with every final PDF, the server keeps the report data the PDF was drawn from (`archive.pdf_report_data`, photographs once per report in `archive.pdf_images`; both cannot be changed or removed). The PDF is drawn on the phone and the server does not read what is drawn on its pages, so this is how a PDF that does not match its report is found afterwards: the owner-only function `archive_get_version_data(version id)` returns the report as it was (the archive screen has no button for it for now). It reveals a mismatch; it does not prevent one.
- **Activity log:** `audit.events` is append-only and hash-chained. The archive screen's integrity check, `audit.verify_chain()`, reports any gap or alteration.
- **Retention period:** long term, subject to the company's data-retention policy. Nothing is deleted automatically:
  - no scheduled job;
  - no storage lifecycle rule;
  - no clean-up in the app, which never removes a server copy (the phone's own offline cache may be cleared; the server copy stays).

  A removal, when the policy requires one, is the authorized removal below.
- **Storage:** the existing Supabase storage of the project, with no change of plan or provider. Watch the project's storage use in the dashboard (Settings → Usage): PDFs of a report are kept once per distinct version, so a re-issued identical PDF takes no extra space.

## Backup

- The database backups of the Supabase plan cover the reports, the activity log and the archive tables.
- They do NOT cover the files in Storage. Copy the `report-pdfs` bucket separately, for example monthly, to storage the owner controls.

## Authorized removal

A report and its archive can be removed for good only from the SQL editor. The removal itself is recorded in the activity log.

```sql
select archive.purge_report('<report id>', '<reason, e.g. client request of dd.mm.yyyy>');
```

The stored PDF files are removed through Storage, which the protection trigger blocks. Removing them takes a deliberate, visible step in the SQL editor:

1. Disable the trigger:
   ```sql
   alter table storage.objects disable trigger protect_report_pdfs;
   ```
2. Delete the folder `report-pdfs/<report id>/` in the dashboard.
3. Enable the trigger again at once:
   ```sql
   alter table storage.objects enable trigger protect_report_pdfs;
   ```

The app, Workers, Admins and the API cannot reach any of this.
