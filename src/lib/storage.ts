import { RONIT_VENUE } from "./ronit-farm";
import { v4 as uuid } from "uuid";
import {
  ChecklistTemplate,
  ConsultantSettings,
  DEFAULT_CHECKLIST,
  DEFAULT_SETTINGS,
  SURVEY_TYPES,
  SurveyReport,
  SurveyType,
} from "./types";
import { startUnselected, usesFindingSelection } from "./finding-selection";
import { eduFindingItems } from "./edu-findings";
import { pickSavedList, SavedListRow, savedListToItems, TYPES_WITH_SAVED_START } from "./starting-items";
import { AccessibilityRequirement } from "./standards-types";
import { supabase } from "./supabase";

/**
 * The account signed in right now, read from the session already on the
 * device — never a network call, because every cache read waits on it.
 * Null when nobody is signed in, which shows nothing rather than everything.
 */
import { RISK_SURVEY_DEFAULT_FENCING_NOTE } from "./risk-survey";
import { FORM8_REQUIREMENTS } from "./form8-data";
import { BUS_STOP_DEFAULT_REQUIREMENTS, busStopItem } from "./bus-stop";
import { safetyControllerItems } from "./safety-controller";
import { withDeadline, withTimeout } from "./async";
import { currentUserId, requireUserId as getUserId } from "./current-user";
import { copyOfReport } from "./duplicate-report";
import { SAFETY_CLAUSES_KEY, startingSafetyClauses } from "./clause-lock";
import { cacheSettings, cachedSettings, resolveSettings } from "./settings-cache";
import {
  getCachedReport,
  getCachedStamp,
  getCachedSummaries,
  getDirtyEntries,
  isDirty,
  markDeletedLocally,
  putCachedReport,
  putServerCopy,
  rememberReportNos,
} from "./offline-db";
import { ReportListItem } from "./report-summary";
import {
  remoteGetProfileName, remoteGetReport, remoteListReportAuthors, remoteListReportSummaries,
  remoteRecentOwnStamps, remoteReportStamp,
} from "./reports-remote";
import { startSyncEngine, syncPendingReports, syncSoon } from "./sync-engine";

const K_TEMPLATES = "ans.templates.v1";


function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
function write<T>(key: string, value: T) {
  localStorage.setItem(key, JSON.stringify(value));
}

// ---------- Reports (local-first: IndexedDB cache + background sync) ----------
/**
 * Why the last listReports() call could not refresh from the server, or null
 * if it did. Falling back to the local cache is normal offline behaviour, but
 * it also silently hides reports the cache has never seen — anything written
 * by another user, for instance. Callers surface this so a failed refresh
 * looks like a failure rather than like an empty result.
 */
let lastRefreshError: string | null = null;
export function getLastRefreshError(): string | null {
  return lastRefreshError;
}

// The list of every report the account may see is one call, and on a mobile
// connection to a distant server it is not a quick one.
const LIST_TIMEOUT_MS = 30_000;
/** "Which copy do you have?" — a few bytes; a server that is there answers at once. */
const STAMP_TIMEOUT_MS = 2_500;
/** One report in full: megabytes of photographs over a phone's connection. */
const REPORT_TIMEOUT_MS = 30_000;

const byNewest = <T extends { updatedAt?: number }>(rows: T[]): T[] =>
  rows.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));

/**
 * Everything this device already holds, with no network at all.
 *
 * This is what the screen should draw first, and it reads no photographs:
 * these are list rows (see ./report-summary), a few hundred bytes each,
 * where it used to be every report in full.
 *
 * The sync engine is started here too, so work queued offline goes up whether
 * or not anybody waits for the refresh.
 */
export async function cachedReports(): Promise<SurveyReport[]> {
  startSyncEngine();
  const userId = await currentUserId();
  return byNewest(await getCachedSummaries(userId));
}

/** The ids of this account's reports that are still waiting to be sent. */
export async function pendingReportIds(): Promise<Set<string>> {
  const userId = await currentUserId();
  return new Set((await getDirtyEntries(userId)).map((entry) => entry.id));
}

/**
 * One list out of two: what the device holds and what the server listed.
 *
 * A report with unsent work is shown as the device has it — that copy is
 * the report, whatever the server says. A report deleted here and not yet
 * deleted there stays gone. Otherwise the newer of the two names it; when
 * that is the server's, the device's row still supplies what the server's
 * short list leaves out (the cover, the name of a טופס 8).
 */
async function mergeWithDevice(userId: string | null, listed: SurveyReport[]): Promise<SurveyReport[]> {
  const [held, waiting] = await Promise.all([getCachedSummaries(userId), getDirtyEntries(userId)]);
  const unsent = new Set(waiting.map((w) => w.id));
  const deleted = new Set(waiting.filter((w) => w.deleted).map((w) => w.id));
  const onDevice = new Map(held.map((r) => [r.id, r]));
  const seen = new Set<string>();
  const out: SurveyReport[] = [];
  for (const remote of listed) {
    if (deleted.has(remote.id) || seen.has(remote.id)) continue;
    seen.add(remote.id);
    const local = onDevice.get(remote.id);
    if (!local) out.push(remote);
    else if (unsent.has(remote.id) || (local.updatedAt ?? 0) >= (remote.updatedAt ?? 0)) {
      // The number is the server's to say, whichever copy is the newer.
      const reportNo = (remote as ReportListItem).reportNo ?? local.reportNo;
      out.push(reportNo ? { ...local, reportNo } as ReportListItem : local);
    }
    else out.push({ ...local, ...remote });
  }
  for (const local of held) if (!seen.has(local.id)) out.push(local);
  return byNewest(out);
}

/**
 * Every report the account may see: the server's list, completed by the
 * device. Names and dates only — nothing here downloads a report.
 */
export async function listReports(): Promise<SurveyReport[]> {
  startSyncEngine();
  lastRefreshError = null;
  const userId = await currentUserId();
  let listed: SurveyReport[] = [];
  try {
    listed = await withTimeout(remoteListReportSummaries(), LIST_TIMEOUT_MS, [] as SurveyReport[]);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
    lastRefreshError = `שגיאה בטעינת רשימת הדוחות: ${detail}`;
    console.error("[listReports] summary fetch failed:", err);
  }
  await rememberReportNos(listed.flatMap((r) => {
    const { reportNo } = r as ReportListItem;
    return reportNo ? [[r.id, reportNo] as [string, string]] : [];
  })).catch((err) => console.warn("[listReports] numbers not kept on the device", err));
  return mergeWithDevice(userId, listed);
}

let prefetching: Promise<void> | null = null;

/**
 * Keeps the account's most recent reports on the device, in full, so they
 * open with no signal.
 *
 * It asks the server which they are and which copy it holds of each — a few
 * hundred bytes — and downloads only what the device lacks, one report at a
 * time. Opened a second time with nothing changed, it downloads nothing.
 * It used to fetch all ten in full on every visit to the home screen: thirty
 * megabytes for the busiest account, held in memory at once.
 *
 * Best-effort throughout. Failing here costs offline access to a recent
 * report, nothing more, and it never touches a report with unsent work.
 */
export function prefetchRecentReports(): Promise<void> {
  if (prefetching) return prefetching;
  const job = (async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      const userId = await currentUserId();
      if (!userId) return;
      const stamps = await withTimeout(remoteRecentOwnStamps(), LIST_TIMEOUT_MS, []);
      for (const stamp of stamps) {
        const held = await getCachedStamp(stamp.id);
        // Unsent work and pending deletions are left alone, whoever's they are.
        if (held && (held.dirty || held.deleted)) continue;
        if (held && held.belongsTo(userId) && held.updatedAt >= stamp.updatedAt) continue;
        const report = await withTimeout(remoteGetReport(stamp.id), REPORT_TIMEOUT_MS, undefined);
        if (report) await putServerCopy(report, userId);
      }
    } catch (err) {
      console.warn("[prefetch] recent reports were not all brought down:", err);
    }
  })();
  prefetching = job;
  void job.finally(() => { if (prefetching === job) prefetching = null; });
  return job;
}

/**
 * The list, then the recent reports for offline use — each handed to the
 * caller as soon as it is ready.
 *
 * Nothing here is awaited by the screen: it draws from the device and takes
 * these as they come.
 */
export async function refreshReports(
  onReady?: (reports: SurveyReport[]) => void,
): Promise<SurveyReport[]> {
  const listed = await listReports();
  onReady?.(listed);
  await prefetchRecentReports();
  // Again, because the reports just brought down are now rows of the device's
  // own, with what the server's short list does not carry.
  const userId = await currentUserId();
  const final = await mergeWithDevice(userId, listed);
  onReady?.(final);
  return final;
}

/**
 * The name the owner recorded for this account, for the greeting.
 *
 * Bounded and never thrown: a greeting is the last thing that should keep a
 * consultant waiting, and the screen already knows how to say plain "שלום"
 * when there is no name to use.
 */
export async function loadPublishedDisplayName(userId: string): Promise<string> {
  try {
    return await withTimeout(remoteGetProfileName(userId), 6000, "");
  } catch {
    return "";
  }
}

/**
 * Account id -> display name, for labelling reports written by someone else.
 * Returns {} when offline or when the profiles table is unreachable; callers
 * treat a missing name as "no badge" rather than an error.
 */
export async function listReportAuthors(): Promise<Record<string, string>> {
  try {
    return await withTimeout(remoteListReportAuthors(), 6000, {} as Record<string, string>);
  } catch {
    return {};
  }
}

/**
 * One report in full, to open or to print.
 *
 * The device's copy is used whenever it is the current one, which the
 * server is asked in a few bytes — the report itself is downloaded only when
 * the device has none, or the server's is newer. It used to be downloaded on
 * every opening, photographs and all, and given six seconds to arrive.
 *
 * A copy with unsent work is always the one returned: it is ahead of the
 * server, not behind it.
 */
export async function getReport(id: string): Promise<SurveyReport | undefined> {
  startSyncEngine();
  const userId = await currentUserId();
  const cached = () => getCachedReport(id, userId);
  try {
    // Asked of the row whoever it was cached for: unsent work is never
    // fetched over, not even another account's.
    if (await isDirty(id)) return await cached();
    if (typeof navigator !== "undefined" && navigator.onLine === false) return await cached();

    const held = await getCachedStamp(id);
    if (held && !held.deleted && held.belongsTo(userId)) {
      const serverAt = await withTimeout(remoteReportStamp(id), STAMP_TIMEOUT_MS, undefined);
      // Could not be asked, or the server has no such report: what is here
      // is all there is.
      if (serverAt === undefined || serverAt === null) return await cached();
      if (serverAt <= held.updatedAt) {
        const report = await cached();
        if (report) return report;
      }
    }

    const remote = await withTimeout(remoteGetReport(id), REPORT_TIMEOUT_MS, undefined);
    if (remote) {
      // Not written over work saved here while it was on its way.
      const stored = await putServerCopy(remote, userId);
      if (stored) return remote;
    }
  } catch {
    // offline or request failed — fall back to local cache
  }
  return cached();
}

/**
 * Save a report. It is on the device when this resolves.
 *
 * `upload: "soon"` is for the editor's own saves while a report is being
 * written: the copy for the server goes when the writing pauses, instead of
 * the whole report being uploaded after every few words (see
 * sync-engine.syncSoon). Everything else sends at once.
 */
export async function saveReport(
  report: SurveyReport,
  options: { upload?: "now" | "soon" } = {},
): Promise<SurveyReport> {
  // A list row has the report's name and none of its contents. Saved as the
  // report, it would replace the findings and photographs with nothing.
  if ((report as ReportListItem).summaryOnly) {
    throw new Error("שורה מרשימת הדוחות אינה הדוח עצמו ואי אפשר לשמור אותה");
  }
  const updated = { ...report, updatedAt: Date.now() };
  await putCachedReport(updated, true, await currentUserId());
  if (options.upload === "soon") syncSoon();
  else void syncPendingReports();
  return updated;
}

/**
 * A second report that begins where this one ended — a full copy, down to
 * the photographs and the signature, and independent of the original from
 * the moment it is made. See ./duplicate-report for what "independent"
 * costs and why.
 *
 * The original is fetched in full first: a list screen may be holding only
 * a summary of it, with the photographs stripped out, and copying that
 * would produce a report whose pictures had quietly vanished.
 */
export async function duplicateReport(id: string): Promise<SurveyReport> {
  const original = await getReport(id);
  if (!original) throw new Error("הדוח לא נמצא");
  const copy = copyOfReport(original, {
    id: uuid(),
    itemId: uuid,
    ownerId: (await currentUserId()) ?? undefined,
    now: Date.now(),
  });
  return saveReport(copy);
}

export async function deleteReport(id: string): Promise<void> {
  await markDeletedLocally(id, await currentUserId());
  void syncPendingReports();
}

export async function addRequirementToReport(
  reportId: string,
  req: AccessibilityRequirement
): Promise<void> {
  const report = await getReport(reportId);
  if (!report) throw new Error("דוח לא נמצא");
  const newItem = {
    id: uuid(),
    title: req.requirementTitle,
    status: "non_compliant" as const,
    notes: req.defectText,
    estimatedCost: 0,
    suggestedCorrection: req.correctionText,
    matchedRequirementId: req.id,
    ...(req.standardPart && { standardPart: req.standardPart }),
    ...(req.clause && { clause: req.clause }),
    ...(req.referencePhotos?.length && { referencePhotos: req.referencePhotos }),
    ...(req.referencePhoto && { referencePhoto: req.referencePhoto }),
  };
  await saveReport({ ...report, items: [...report.items, newItem] });
}

/**
 * A new, empty report of this type.
 *
 * `savedItems` is the consultant's own starting list for this type, when
 * there is one — see ./starting-items and loadStartingItems below. Without
 * it each type falls back to what it can supply on its own, so a report can
 * always be started, on any account, with nothing set up first.
 */
export function newReport(
  surveyType: SurveyType = "accessibility",
  savedItems?: SurveyReport["items"],
  /** general_safety: the company's clauses, when they could be read. */
  companyClauses?: string[],
): SurveyReport {
  const startingItems =
    savedItems?.length
    ? savedItems
    // Safety surveys are written from what the inspector finds on site, so
    // they open on one empty finding rather than a list to work through.
    // The education survey opens on its standing list (lib/edu-findings).
    : surveyType === "education_safety"
    ? eduFindingItems()
    : surveyType === "general_safety"
    || surveyType === "welfare_inspection" || surveyType === "element_stability"
    ? [{
        id: uuid(),
        title: "",
        // Most elements inspected are sound, so an element starts as תקין and
        // the inspector marks only the faulty ones (owner, 14.12.2026).
        status: surveyType === "element_stability" ? "compliant" as const : "non_compliant" as const,
        notes: "",
        estimatedCost: 0,
      }]
    // A bus stop is checked against a fixed list of requirements. The list
    // in the consultant's הגדרות arrives as savedItems; this is the
    // template's own, for when there is none.
    : surveyType === "bus_stop_accessibility"
    ? BUS_STOP_DEFAULT_REQUIREMENTS.map(busStopItem)
    // בקר בטיחות: the form's table of topics.
    : surveyType === "safety_controller"
    ? safetyControllerItems()
    : surveyType === "risk_survey" || surveyType === "accessibility_form_8" || surveyType === "accessibility_form_8_event"
      || surveyType === "accessibility_form_8b" || surveyType === "construction_ronit_farm"
      || surveyType === "playground_1498" || surveyType === "police_annex_a"
    // risk_survey: findings are created from uploaded photos (bulk picker).
    // the form 8 types, חוות רונית's form and מתקן משחקים: content lives in their own
    // fields, not in items.
    ? []
    : DEFAULT_CHECKLIST.map((i) => ({
        id: uuid(),
        title: i.title,
        status: "non_compliant" as const,
        notes: "",
        estimatedCost: 0,
      }));
  // An accessibility survey opens with every finding of the list switched
  // off; the consultant switches on the ones that apply to the place.
  const items = usesFindingSelection(surveyType) ? startUnselected(startingItems) : startingItems;

  return {
    id: uuid(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    surveyType,
    placeName: "",
    clientName: "",
    address: "",
    surveyDate: new Date().toISOString().slice(0, 10),
    items,
    generalNotes: "",
    ...(surveyType === "risk_survey" && {
      riskFencingNote: RISK_SURVEY_DEFAULT_FENCING_NOTE,
      riskFencingNoteEnabled: true,
    }),
    // A general-safety report carries its clauses from its first moment, so
    // that what it says is fixed when it is written and a later change to
    // the company's list never rewrites it. The fencing instruction starts
    // switched off: whoever needs it ticks the box.
    ...(surveyType === "general_safety" && {
      safetyClauses: startingSafetyClauses(companyClauses),
      riskFencingNoteEnabled: false,
    }),
    // חוות רונית's form is always about the one venue: the report is named
    // for it and the stability report's "מיקום" starts as it. Both can be
    // typed over.
    ...(surveyType === "construction_ronit_farm" && { placeName: RONIT_VENUE, address: RONIT_VENUE }),
    // A playground certificate describes at least one facility.
    ...(surveyType === "playground_1498" && { playFacilities: [{ id: uuid(), text: "" }] }),
    ...(surveyType === "accessibility_form_8" && {
      form8Requirements: FORM8_REQUIREMENTS.map((r) => ({ id: r.id, response: r.defaultResponse ?? "" })),
    }),
  };
}

/**
 * The consultant's own starting list for this report type, or null when the
 * account has none and the built-in list should be used instead.
 *
 * Never throws and never blocks: a list that cannot be read is simply a
 * report that opens on the built-in checklist. See ./starting-items for what
 * the list is and why it has no page of its own.
 */
export async function loadStartingItems(surveyType: SurveyType): Promise<SurveyReport["items"] | null> {
  if (!TYPES_WITH_SAVED_START.includes(surveyType)) return null;
  try {
    const userId = await getUserId();
    const label = SURVEY_TYPES.find((t) => t.id === surveyType)?.label ?? "";

    // Two reads rather than one: the lists carry reference photographs and
    // run to megabytes, so the names come over first and only the matching
    // list is fetched whole.
    //
    // No user filter: the database hands back this account's own lists and
    // the company list the owner publishes, and pickSavedList prefers the
    // account's own. The narrow read is the fallback for a database that
    // does not have the shared column yet, so the order in which the
    // migration and this code land cannot leave anybody without a list.
    let rows: SavedListRow[] | null = null;
    const wide = await supabase
      .from("user_templates")
      .select("id, name, survey_type, user_id, shared")
      .order("updated_at", { ascending: false });
    if (wide.error) {
      console.warn("[starting-items] shared lists unavailable, reading own only", wide.error);
      const narrow = await supabase
        .from("user_templates")
        .select("id, name, survey_type")
        .eq("user_id", userId)
        .order("updated_at", { ascending: false });
      if (narrow.error) throw narrow.error;
      rows = narrow.data as SavedListRow[] | null;
    } else {
      rows = wide.data as SavedListRow[] | null;
    }

    const match = pickSavedList(rows ?? [], surveyType, label, userId);
    if (!match) return null;

    const { data: row, error: itemsError } = await supabase
      .from("user_templates")
      .select("items")
      .eq("id", match.id)
      .maybeSingle();
    if (itemsError) throw itemsError;

    const items = row?.items;
    if (!Array.isArray(items) || items.length === 0) return null;
    return savedListToItems(items as ChecklistTemplate["items"]);
  } catch (err) {
    console.error("[starting-items] could not read the saved list", err);
    return null;
  }
}

/**
 * The company's general-safety clauses, or null when they could not be read.
 *
 * Never throws and never keeps a report waiting: without an answer in four
 * seconds the last list this device read is used, and without that the list
 * built into the app. The database has the last word in any case — a report
 * saved by anyone but the owner with clauses that are not the company's has
 * them put right there.
 */
const COMPANY_CLAUSES_CACHE = "shemer.companySafetyClauses";

export async function loadCompanySafetyClauses(): Promise<string[] | null> {
  const cached = (): string[] | null => {
    try {
      const raw = localStorage.getItem(COMPANY_CLAUSES_CACHE);
      const list = raw ? JSON.parse(raw) : null;
      return Array.isArray(list) && list.length > 0 ? list : null;
    } catch {
      return null;
    }
  };
  try {
    const list = await withTimeout<string[] | null>(
      (async () => {
        const { data, error } = await supabase
          .from("company_report_defaults").select("value").eq("key", SAFETY_CLAUSES_KEY).maybeSingle();
        if (error) throw error;
        const value = (data as { value?: unknown } | null)?.value;
        return Array.isArray(value) && value.length > 0 ? (value as string[]) : null;
      })(),
      4000,
      null,
    );
    if (list) {
      try { localStorage.setItem(COMPANY_CLAUSES_CACHE, JSON.stringify(list)); } catch { /* a full device keeps working */ }
      return list;
    }
  } catch (err) {
    console.warn("[clauses] the company list could not be read", err);
  }
  return cached();
}

/**
 * Makes this list what every new general-safety report starts with.
 *
 * The owner's alone, and the database refuses anyone else whatever the
 * screen showed them.
 */
export async function saveCompanySafetyClauses(clauses: string[]): Promise<void> {
  const list = clauses.map((c) => c.trim()).filter(Boolean);
  if (list.length === 0) throw new Error("רשימת הסייגים ריקה");
  const { data, error } = await supabase
    .from("company_report_defaults")
    .upsert({ key: SAFETY_CLAUSES_KEY, value: list, updated_at: new Date().toISOString() })
    .select("key");
  if (error) throw error;
  if (!data || data.length === 0) throw new Error("אין הרשאה לעדכן את ברירת המחדל");
  try { localStorage.setItem(COMPANY_CLAUSES_CACHE, JSON.stringify(list)); } catch { /* as above */ }
}

// ---------- Settings (localStorage) ----------
// ---------- User settings (Supabase, with a local copy) ----------
/**
 * The settings a report is drawn from. Read from Supabase, and kept locally
 * so that a read which does not answer — offline, or a request that fails —
 * no longer silently hands the report blank defaults, printing it without the
 * consultant's stamp or company name. See ./settings-cache.
 */
/**
 * The settings, and where they came from: the server, the copy kept on this
 * device, or neither. "none" means the server did not answer and nothing is
 * kept here — the bare defaults, with no name and no stamp. A report must not
 * be issued from those as though they were the consultant's (owner,
 * 14.12.2026: a stability report went out with neither). An account that has
 * no settings row at all is a real answer and counts as "server".
 */
export type SettingsSource = "server" | "cache" | "none";

export async function loadUserSettingsResult(
  userId: string,
  timeoutMs = 6000,
): Promise<{ settings: ConsultantSettings; source: SettingsSource }> {
  try {
    // A timeout, because a phone with one bar should fall back to the local
    // copy rather than keep the report waiting for its stamp.
    const answer = await withTimeout<{ settings?: ConsultantSettings } | null | "no-answer">(
      (async () => {
        const { data, error } = await supabase
          .from("user_settings").select("settings").eq("user_id", userId).maybeSingle();
        if (error) return "no-answer" as const;
        return data as { settings?: ConsultantSettings } | null;
      })(),
      timeoutMs,
      "no-answer",
    );
    if (answer !== "no-answer") {
      const remote = answer?.settings;
      if (remote) {
        cacheSettings(userId, remote);
        return { settings: resolveSettings(remote, null), source: "server" };
      }
      const kept = cachedSettings(userId);
      return { settings: resolveSettings(null, kept), source: kept ? "cache" : "server" };
    }
  } catch {
    // Offline or slow — fall back to the copy we kept.
  }
  const kept = cachedSettings(userId);
  return { settings: resolveSettings(null, kept), source: kept ? "cache" : "none" };
}

export async function loadUserSettings(userId: string): Promise<ConsultantSettings> {
  return (await loadUserSettingsResult(userId)).settings;
}

/**
 * Another account's settings, for the owner to edit — or a thrown error.
 *
 * Unlike loadUserSettings there is no falling back to a local copy or to
 * blank defaults: what is loaded here is edited and saved back over the
 * employee's row, so a read that did not answer must stop the screen rather
 * than hand it an empty form to save. No row at all is a real answer (the
 * employee has nothing set yet) and gives the defaults.
 */
export async function loadUserSettingsForEdit(userId: string): Promise<ConsultantSettings> {
  const { data, error } = await withDeadline(
    Promise.resolve(
      supabase.from("user_settings").select("settings").eq("user_id", userId).maybeSingle(),
    ),
    SETTINGS_SAVE_DEADLINE_MS,
    "השרת לא השיב",
  );
  if (error) throw error;
  return resolveSettings((data as { settings?: ConsultantSettings } | null)?.settings ?? null, null);
}

/**
 * Thirty seconds to store the settings, then it has failed.
 *
 * Generous, because the settings carry a stamp and a signature and the phone
 * is often on mobile data at a site. But bounded, because the alternative is
 * what it was: a request that never settles, and a button that says
 * "שומר..." until the screen is closed — neither done nor failed, with
 * nothing the person can do about it. A save has to end in an answer.
 */
const SETTINGS_SAVE_DEADLINE_MS = 30_000;

export async function saveUserSettings(userId: string, s: ConsultantSettings): Promise<void> {
  // Promise.resolve, because a Supabase query builder is a thenable rather
  // than a real promise and cannot be raced against a timer as it stands.
  const { error } = await withDeadline(
    Promise.resolve(
      supabase.from("user_settings").upsert({ user_id: userId, settings: s, updated_at: Date.now() }),
    ),
    SETTINGS_SAVE_DEADLINE_MS,
    "השרת לא השיב",
  );
  if (error) throw error;
  // Only once the server has it, so the local copy never gets ahead of it.
  cacheSettings(userId, s);
}

/**
 * Saves the signed-in user's own library of reference photos.
 *
 * The rest of the settings row — details, stamps — is the owner's to write
 * (the database refuses anyone else), so the library goes through a server
 * function that touches that one key. A database that does not have the
 * function yet (the app can be released before the SQL) is written the way
 * it always was.
 */
export async function saveReferencePhotos(userId: string, s: ConsultantSettings): Promise<void> {
  const { error } = await withDeadline(
    Promise.resolve(supabase.rpc("set_my_reference_photos", { p_photos: s.referencePhotos ?? [] })),
    SETTINGS_SAVE_DEADLINE_MS,
    "השרת לא השיב",
  );
  if (error) {
    if (error.code !== "PGRST202") throw error;
    await saveUserSettings(userId, s);
    return;
  }
  cacheSettings(userId, s);
}
