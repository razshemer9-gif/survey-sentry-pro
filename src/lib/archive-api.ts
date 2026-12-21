// The owner's archive: every report ever written, deleted ones included,
// with its history and every final PDF made of it.
//
// All of it is answered by the database for the owner alone
// (supabase/report-protection, section 5): anyone else who calls these gets
// nothing back, and the refusal is written in the activity log. Hiding the
// screen from others is a courtesy, not the protection.
import { supabase } from "./supabase";
import { callReportPdf } from "./final-pdf";
import type { SurveyReport } from "./types";

export type ArchiveStatus = "all" | "active" | "deleted" | "produced" | "draft";

export interface ArchiveFilters {
  author?: string;
  client?: string;
  address?: string;
  type?: string;
  from?: string;   // yyyy-mm-dd
  to?: string;     // yyyy-mm-dd
  status?: ArchiveStatus;
  hasPdf?: boolean | null;
  reportId?: string;
  watermark?: string;
  /** A report number as typed: SH-2026-00042, 2026-42, 42. */
  number?: string;
}

export interface ArchiveRow {
  id: string;
  author_id: string;
  author_name: string;
  survey_type: string;
  place_name: string | null;
  client_name: string | null;
  address: string | null;
  survey_date: string | null;
  created_at: string;
  updated_at: string;
  last_pdf_at: string | null;
  deleted_at: string | null;
  deleted_by_name: string | null;
  pdf_count: number;
  status: "active" | "deleted" | "produced" | "draft";
  total_count: number;
  report_no: string | null;
}

export interface ArchiveEvent {
  id: number;
  occurred_at: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_role: string | null;
  action: string;
  report_id: string | null;
  report_type: string | null;
  pdf_version_id: string | null;
  details: Record<string, unknown> | null;
}

export interface PdfVersion {
  id: string;
  report_id: string;
  report_type: string;
  version_no: number;
  produced_by: string;
  produced_by_name: string | null;
  produced_at: string;
  watermark_id: string;
  /** The number printed in this file; empty in one made before reports were numbered. */
  report_no?: string | null;
  /** Empty while the producing phone has not sent the file yet (issued from a light copy). */
  file_sha256: string | null;
  size_bytes: number;
  page_count: number;
  /** Whether the file that arrived is the one the server marked (null: not checked that way). */
  upload_intact?: boolean | null;
  place_name?: string | null;
  client_name?: string | null;
  report_deleted?: boolean;
}

export interface ArchiveReport {
  report: {
    id: string;
    author_id: string;
    author_name: string;
    data: SurveyReport;
    created_at: string;
    updated_at: string;
    deleted_at: string | null;
    deleted_by: string | null;
    deleted_by_name: string | null;
    report_no: string | null;
  };
  events: ArchiveEvent[];
  versions: PdfVersion[];
  snapshots: { id: number; taken_at: string; reason: string; units_before: number; units_after: number }[];
}

export const ARCHIVE_PAGE = 50;

export async function archiveList(f: ArchiveFilters, offset = 0): Promise<ArchiveRow[]> {
  const blank = (v?: string) => (v && v.trim() ? v.trim() : null);
  const { data, error } = await supabase.rpc("archive_list_numbered", {
    p_number: blank(f.number),
    p_author: blank(f.author),
    p_client: blank(f.client),
    p_address: blank(f.address),
    p_type: blank(f.type),
    p_from: f.from ? new Date(`${f.from}T00:00:00`).toISOString() : null,
    p_to: f.to ? new Date(`${f.to}T23:59:59.999`).toISOString() : null,
    p_status: f.status ?? "all",
    p_has_pdf: f.hasPdf ?? null,
    p_report_id: blank(f.reportId),
    p_watermark: blank(f.watermark),
    p_limit: ARCHIVE_PAGE,
    p_offset: offset,
  });
  if (error) throw error;
  return (data ?? []) as ArchiveRow[];
}

export async function archiveGet(id: string): Promise<ArchiveReport | null> {
  const [{ data, error }, { data: row }] = await Promise.all([
    supabase.rpc("archive_get_report", { p_id: id }),
    supabase.from("reports").select("report_no").eq("id", id).maybeSingle(),
  ]);
  if (error) throw error;
  const found = (data ?? null) as ArchiveReport | null;
  if (found) found.report.report_no = (row as { report_no?: string | null } | null)?.report_no ?? null;
  return found;
}

export async function archiveSnapshot(snapshotId: number): Promise<SurveyReport | null> {
  const { data, error } = await supabase.rpc("archive_get_snapshot", { p_snapshot_id: snapshotId });
  if (error) throw error;
  return (data ?? null) as SurveyReport | null;
}

export async function archiveRestore(id: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("archive_restore_report", { p_id: id });
  if (error) throw error;
  return data === true;
}

export async function archiveFindWatermark(code: string): Promise<PdfVersion[]> {
  const { data, error } = await supabase.rpc("archive_find_watermark", { p_code: code });
  if (error) throw error;
  return (data ?? []) as PdfVersion[];
}

export async function archiveAuditCheck(): Promise<{ intact: boolean; bad_event_id: number | null; problem: string | null; events: number } | null> {
  const { data, error } = await supabase.rpc("archive_audit_check");
  if (error) throw error;
  return data as never;
}

/** A link to the stored original of one version, valid for a minute. */
export async function archiveVersionLink(versionId: string): Promise<string> {
  const res = await callReportPdf("download", JSON.stringify({ version_id: versionId }), { "Content-Type": "application/json" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.url) throw new Error(body.error || `download ${res.status}`);
  return body.url as string;
}

export interface PdfCheck {
  file_sha256: string;
  identical_to_original: boolean;
  exact_match: PdfVersion[];
  layers: { metadata: string | null; page_text: string[]; raw: string[]; readable_structure: boolean };
  codes: { code: string; issued_by_this_system: boolean }[];
  signature_valid: boolean | null;
  versions: PdfVersion[];
}

/** What this system knows of a PDF someone has: its code, its version, whether it is untouched. */
export async function archiveCheckPdf(file: File): Promise<PdfCheck> {
  const res = await callReportPdf("verify", file, { "Content-Type": "application/pdf" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `verify ${res.status}`);
  return body as PdfCheck;
}

/** Hebrew names for what the activity log records. */
export const EVENT_LABELS: Record<string, string> = {
  report_created: "הדוח נוצר",
  report_duplicated: "נוצר כשכפול",
  report_edited: "עריכה",
  client_name_changed: "שינוי שם לקוח",
  address_changed: "שינוי כתובת",
  site_name_changed: "שינוי שם הדוח / האתר",
  report_owner_changed: "שינוי בעלות",
  report_deleted: "נמחק",
  report_restored: "שוחזר",
  report_purged: "נמחק לצמיתות (מורשה)",
  report_purge_authorized: "אושרה מחיקה לצמיתות",
  content_wipe_snapshot: "תוכן רוקן — נשמר עותק",
  pdf_generated: "הופק PDF סופי",
  pdf_regenerated: "הופקה גרסת PDF נוספת",
  pdf_reissued: "הונפק שוב PDF קיים",
  pdf_stored: "קובץ ה-PDF הגיע לארכיון",
  pdf_upload_refused: "קובץ PDF שנשלח לארכיון נדחה",
  pdf_refused: "הפקת PDF נחסמה",
  number_reserved: "נשמר מספר דוח להפקה",
  number_assigned: "הוקצה מספר דוח",
  number_backfilled: "הוקצה מספר דוח לדוח קיים",
  number_voided: "מספר שמור בוטל",
  tamper_attempt: "ניסיון שינוי חסום",
  archive_access_denied: "ניסיון גישה לארכיון",
  archive_pdf_downloaded: "הורדת PDF מהארכיון",
  archive_pdf_checked: "בדיקת PDF בארכיון",
};

export const STATUS_LABELS: Record<ArchiveRow["status"], string> = {
  active: "פעיל",
  produced: "הופק PDF",
  draft: "טיוטה",
  deleted: "נמחק",
};

/** A time as the owner reads it; "—" when none was recorded. */
export function formatWhen(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  // No real report predates 2000: an epoch-zero value means "never recorded".
  if (Number.isNaN(d.getTime()) || d.getFullYear() < 2000) return "—";
  return d.toLocaleString("he-IL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
