// Raw Supabase calls for the `reports` table — no local cache, no offline
// logic. Used by both `storage.ts` (local-first orchestration) and
// `sync-engine.ts` (pushing queued changes), kept here to avoid a circular
// import between those two modules.
//
// Access control lives in the database (RLS), not here. An employee's policy
// matches only rows where device_id = their uid; owners/admins additionally
// match every row (see admin-reports-access.sql). That means these queries
// deliberately do NOT filter by device_id themselves — doing so would re-apply
// the employee rule to admins and hide the very rows they are allowed to see.
// If the admin migration has not been run, admins simply get their own reports
// back and the feature stays dormant.
import { SurveyReport } from "./types";
import { requireUserId as getUserId } from "./current-user";
import { supabase } from "./supabase";



/** Stamp the owning account onto the report payload — see SurveyReport.ownerId. */
function withOwner(data: SurveyReport, deviceId: string): SurveyReport {
  return { ...data, ownerId: deviceId };
}

/**
 * Which account a report must be stored under.
 *
 * Always the original author when known, never simply "whoever is saving".
 * An admin may edit a colleague's report; writing their own id here would
 * hand them the report and remove it from the author's list. A report with
 * no recorded owner is new, so the saver owns it.
 */
export function resolveOwnerId(report: Pick<SurveyReport, "ownerId">, currentUserId: string): string {
  return report.ownerId || currentUserId;
}

/**
 * How many of the caller's own reports are pulled down in full so that they
 * can be opened with no signal. A report carries its photos inline and
 * averages well over a megabyte, so "all of them" was never a real option:
 * for an account with 146 reports that was a quarter of a gigabyte, which
 * failed every time and took the whole list down with it. The rest of the
 * list arrives as summaries, and opening any report fetches it in full.
 */
export const OFFLINE_PREFETCH = 10;

/** Which copy of a report the server holds: its id and when it was last saved. */
export interface ReportStamp {
  id: string;
  updatedAt: number;
}

/**
 * The caller's most recent reports — which they are, not what is in them.
 *
 * These are the reports kept on the device for working with no signal. They
 * used to be asked for in full, all ten, every time the home screen opened:
 * thirty megabytes of photographs for the busiest account, nearly always the
 * same thirty as the time before. This answer is a few hundred bytes, and
 * says which of the ten the device does not already hold — see
 * storage.prefetchRecent, which then fetches only those, one at a time.
 *
 * Deliberately scoped to one account even though RLS would allow an owner to
 * read every row: own reports are a bounded set. Other people's arrive as
 * summaries instead — see below.
 */
export async function remoteRecentOwnStamps(limit = OFFLINE_PREFETCH): Promise<ReportStamp[]> {
  const userId = await getUserId();
  const { data, error } = await supabase
    .from("reports")
    .select("id, updated_at")
    .eq("device_id", userId)
    // A deleted report is kept on the server (see
    // supabase/report-protection) but is no longer anyone's working copy.
    // An employee's own rules hide it already; the owner's do not.
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return ((data ?? []) as { id: string; updated_at: number | string }[])
    .map((row) => ({ id: row.id, updatedAt: Number(row.updated_at) || 0 }));
}

/**
 * When the server's copy of one report was last saved.
 *
 * null: the server has no such report (or will not show it to this account).
 * undefined: it could not be asked.
 */
export async function remoteReportStamp(id: string): Promise<number | null | undefined> {
  const { data, error } = await supabase
    .from("reports")
    .select("updated_at")
    .eq("id", id)
    .maybeSingle();
  if (error) return undefined;
  if (!data) return null;
  return Number((data as { updated_at: number | string }).updated_at) || 0;
}

/**
 * Every report the caller may see, stripped to what the list renders: no
 * photos, notes or costs. `items` keeps only {id, status} so status counts
 * still work.
 *
 * These are NOT complete reports and must never be written to the offline
 * cache — the editor would then be able to save a stripped summary over the
 * real row. Opening a report always fetches the full row via remoteGetReport.
 *
 * Requires report-summaries.sql. Without it the RPC is missing and the caller
 * falls back to own-reports-only, which is the pre-existing behaviour.
 *
 * The limit is the ceiling on what can be found at all: the rows come back
 * newest-first, so anything past it is not merely further down the screen,
 * it is absent, and a search for an older site returns nothing. We therefore
 * ask for the most the function will give. Its own `least(p_limit, 1000)`
 * still clamps us, so past a thousand reports the list needs searching on
 * the server rather than in the browser. Until then the warning below is
 * what tells us the day has come.
 */
export const SUMMARY_LIMIT = 1000;

/** True when the server had at least as many rows as we asked for, i.e. the
 *  list may be cut short and older reports are missing from it. */
export function summariesWereTruncated(rows: unknown[]): boolean {
  return rows.length >= SUMMARY_LIMIT;
}

export async function remoteListReportSummaries(): Promise<SurveyReport[]> {
  const { data, error } = await supabase.rpc("list_report_summaries", { p_limit: SUMMARY_LIMIT });
  if (error) throw error;
  if (summariesWereTruncated((data ?? []) as unknown[])) {
    console.warn(`[reports] the list stops at ${SUMMARY_LIMIT} reports; older ones are not searchable`);
  }
  return ((data ?? []) as { id: string; device_id: string; summary: SurveyReport }[])
    // Marked, so that a row of the list can never be saved as the report it
    // names — see storage.saveReport.
    .map((row) => ({ ...withOwner(row.summary, row.device_id), summaryOnly: true as const }))
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

/**
 * Reports found by the server among all those the account may see - not only
 * the ones this screen has loaded: by number, name, client or address
 * (supabase/report-numbers, section 6). Numbers come first.
 *
 * Empty where the database has no such function yet; the search over the
 * loaded list goes on as before.
 */
export async function remoteSearchReports(query: string): Promise<SurveyReport[]> {
  const { data, error } = await supabase.rpc("search_reports", { p_query: query, p_limit: 100 });
  if (error) {
    if (error.code === "PGRST202") return [];
    throw error;
  }
  return ((data ?? []) as { id: string; device_id: string; summary: SurveyReport }[])
    .map((row) => ({ ...withOwner(row.summary, row.device_id), summaryOnly: true as const }));
}

/**
 * The caller's own reports, oldest first, as just enough to choose one to
 * remove when the database has no room left — see ./storage-pressure. Never
 * anyone else's: an owner can read the whole company's reports, and making
 * room for their own work must not cost an employee theirs.
 */
export async function remoteOldestOwnReports(
  limit = 20,
): Promise<{ id: string; updatedAt: number; name: string | null }[]> {
  const userId = await getUserId();
  const { data, error } = await supabase
    .from("reports")
    .select("id, updated_at, name:data->>placeName")
    .eq("device_id", userId)
    .is("deleted_at", null)
    .order("updated_at", { ascending: true })
    .limit(limit);
  if (error) throw error;
  return ((data ?? []) as { id: string; updated_at: number; name: string | null }[])
    .map((row) => ({ id: row.id, updatedAt: Number(row.updated_at) || 0, name: row.name }));
}

export async function remoteGetReport(id: string): Promise<SurveyReport | undefined> {
  const { data, error } = await supabase
    .from("reports")
    .select("device_id, data")
    .eq("id", id)
    .single();
  if (error) return undefined;
  if (!data) return undefined;
  return withOwner(data.data as SurveyReport, data.device_id as string);
}

/**
 * What happened to a report that was sent to the server.
 *
 * "stale" means somebody else saved that report after the copy on this
 * device was last in step with the server — a colleague editing from the
 * office while this phone was out of signal. `report` is then the server's
 * copy, not the one that was sent.
 */
export type SaveOutcome =
  | { status: "saved"; report: SurveyReport }
  | { status: "stale"; report: SurveyReport }
  | { status: "gone" };

/** Postgres: a row with this id already exists. */
const UNIQUE_VIOLATION = "23505";

/**
 * Sends a report, unless the server holds a newer one.
 *
 * This used to be a plain upsert, which meant the last device to reach the
 * server won, whatever it was carrying. A phone that had been out of signal
 * since the morning would quietly overwrite an afternoon's work from the
 * office, with nobody told. Worse, it stamped the moment of *sending* onto
 * the report, so a stale copy always looked like the freshest one there was.
 *
 * Now the report carries the moment it was actually edited, and the write
 * only lands if the server has nothing newer. If it does, nothing is
 * overwritten and the caller is handed the server's copy to keep instead.
 */
export async function remoteSaveReport(report: SurveyReport): Promise<SaveOutcome> {
  const userId = await getUserId();
  // The time of the edit, set when it was saved on the device — never the
  // time this happens to reach the server.
  const updated = { ...report, updatedAt: report.updatedAt || Date.now() };

  const { data: written, error } = await supabase
    .from("reports")
    .update({ data: updated, updated_at: updated.updatedAt })
    .eq("id", report.id)
    .lte("updated_at", updated.updatedAt)
    .select("id");
  if (error) throw error;
  if (written && written.length > 0) return { status: "saved", report: updated };

  // Nothing was written: either the report is not on the server yet, or what
  // is there is newer than this.
  const { data: existing, error: readError } = await supabase
    .from("reports")
    .select("device_id, data, updated_at")
    .eq("id", report.id)
    .maybeSingle();
  if (readError) throw readError;

  if (!existing) {
    const { error: insertError } = await supabase.from("reports").insert({
      id: report.id,
      // Preserve the original author. Without this, an admin editing someone
      // else's report would rewrite device_id to their own id and quietly take
      // the report away from whoever wrote it.
      device_id: resolveOwnerId(report, userId),
      data: updated,
      created_at: updated.createdAt,
      updated_at: updated.updatedAt,
    });
    if (insertError) {
      // The id is taken, yet the row could not be read: the report was
      // deleted (from another device, or by the owner) while this copy
      // waited to be sent. A deleted report stays on the server as it was;
      // this copy has nowhere to go.
      if ((insertError as { code?: string }).code === UNIQUE_VIOLATION) return { status: "gone" };
      throw insertError;
    }
    return { status: "saved", report: updated };
  }

  return {
    status: "stale",
    report: withOwner(existing.data as SurveyReport, existing.device_id as string),
  };
}

/**
 * Deletes a report - as far as anyone using the app can tell. The database
 * keeps the row, marks who deleted it and when, and hides it from every
 * list (supabase/report-protection: the delete is turned into exactly that
 * on the server, whoever sends it).
 */
export async function remoteDeleteReport(id: string): Promise<void> {
  const { error } = await supabase.from("reports").delete().eq("id", id);
  if (error) throw error;
}

/**
 * Display name per account id, for showing who wrote a report.
 * Only owners/admins can read other people's profiles (RLS), so for an
 * employee this resolves to just themselves — which is all they ever need.
 * In order: the name the person saved for themselves, the name the owner
 * recorded for that account, and only then the address — which identifies an
 * account nobody has named yet, on screens where that matters more than
 * politeness. Without the middle step every one of these lists showed raw
 * e-mail addresses, because profiles.full_name starts empty on every
 * account.
 */
/**
 * The name recorded on this account's profile, or "" when there is none.
 *
 * The owner types it when the account is opened, so a new consultant is
 * greeted by name on their very first launch without having been to הגדרות
 * at all. Everyone may read their own row, so this needs no privilege.
 */
export async function remoteGetProfileName(userId: string): Promise<string> {
  const { data, error } = await supabase
    .from("profiles").select("full_name").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return ((data as { full_name?: string | null } | null)?.full_name ?? "").trim();
}

export async function remoteListReportAuthors(): Promise<Record<string, string>> {
  const { data, error } = await supabase.from("profiles").select("user_id, full_name, email");
  if (error) return {};
  const map: Record<string, string> = {};
  for (const row of (data ?? []) as { user_id: string; full_name: string | null; email: string | null }[]) {
    // The name the owner recorded, and otherwise the address — which is
    // not a name, but is better than an unlabelled row, and now only
    // happens for an account nobody has named yet.
    const name = (row.full_name || "").trim() || (row.email || "").trim();
    if (name) map[row.user_id] = name;
  }
  return map;
}
