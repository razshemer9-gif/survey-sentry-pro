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
  getAllCachedReports,
  getCachedReport,
  getDirtyRows,
  isDirty,
  markDeletedLocally,
  putCachedReport,
} from "./offline-db";
import { remoteGetProfileName, remoteGetReport, remoteListReports, remoteListReportAuthors, remoteListReportSummaries } from "./reports-remote";
import { startSyncEngine, syncPendingReports } from "./sync-engine";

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

// A report row carries its photos inline, so listing every user's reports can
// mean tens of megabytes. The old 6s budget was tuned for "my reports only"
// and is far too tight for that on a mobile connection.
const LIST_TIMEOUT_MS = 30_000;

/**
 * Everything this device already holds, with no network at all.
 *
 * This is what the screen should draw first. listReports() below waits on two
 * remote calls before it returns anything — the list of names, then every
 * recent report in full, megabytes of photographs — so on a slow connection
 * the consultant watched a spinner for up to a minute with a cache sitting
 * on the device that could have answered at once.
 *
 * The sync engine is started here too, so work queued offline goes up whether
 * or not anybody waits for the refresh.
 */
export async function cachedReports(): Promise<SurveyReport[]> {
  startSyncEngine();
  const userId = await currentUserId();
  const cached = await getAllCachedReports(userId);
  return cached.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

/**
 * The same refresh listReports() does, but in two steps, each handed to the
 * caller as soon as it is ready.
 *
 * The names arrive first and complete the list; the full reports follow and
 * only add offline reach. Nothing here is awaited by the screen — it draws
 * from the cache and takes these as they come.
 */
export async function refreshReports(
  onReady?: (reports: SurveyReport[]) => void,
): Promise<SurveyReport[]> {
  lastRefreshError = null;
  const userId = await currentUserId();

  const merge = async (summaries: SurveyReport[]) => {
    const cached = await getAllCachedReports(userId);
    const byId = new Set(cached.map((r) => r.id));
    return [...cached, ...summaries.filter((r) => !byId.has(r.id))]
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  };

  let summaries: SurveyReport[] = [];
  try {
    summaries = await withTimeout(remoteListReportSummaries(), LIST_TIMEOUT_MS, [] as SurveyReport[]);
    onReady?.(await merge(summaries));
  } catch (err) {
    const detail = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
    lastRefreshError = `שגיאה בטעינת רשימת הדוחות: ${detail}`;
    console.error("[refreshReports] summary fetch failed:", err);
  }

  // Best-effort, and deliberately second: this is the heavy one. Failing here
  // costs offline access to the newest reports, nothing more.
  try {
    const TIMED_OUT = Symbol("timeout");
    const remote = await withTimeout<SurveyReport[] | typeof TIMED_OUT>(
      remoteListReports(),
      LIST_TIMEOUT_MS,
      TIMED_OUT,
    );
    if (remote !== TIMED_OUT) {
      const dirty = await getDirtyRows(userId);
      const dirtyIds = new Set(dirty.map((r) => r.id));
      for (const r of remote) {
        if (!dirtyIds.has(r.id)) await putCachedReport(r, false, userId);
      }
    }
  } catch (err) {
    console.warn("[refreshReports] offline prefetch failed:", err);
  }

  const final = await merge(summaries);
  onReady?.(final);
  return final;
}

export async function listReports(): Promise<SurveyReport[]> {
  startSyncEngine();
  lastRefreshError = null;
  const userId = await currentUserId();
  let summaries: SurveyReport[] = [];

  // The list itself. This is the whole list — every report the account may
  // see, names and dates only — and it is fetched FIRST and on its own.
  //
  // It used to be nested inside the full-report prefetch below, so when that
  // threw, this never ran at all: the screen fell back to whatever the device
  // had cached. On a new phone, which has cached nothing, that meant a list of
  // two reports standing in for two hundred and seventy-seven.
  try {
    summaries = await withTimeout(remoteListReportSummaries(), LIST_TIMEOUT_MS, [] as SurveyReport[]);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
    lastRefreshError = `שגיאה בטעינת רשימת הדוחות: ${detail}`;
    console.error("[listReports] summary fetch failed:", err);
  }

  // Separately, and best-effort: pull the most recent reports down in full so
  // they can be opened with no signal. Failing here costs offline access to
  // them, nothing more — the list above is already complete.
  try {
    const TIMED_OUT = Symbol("timeout");
    const remote = await withTimeout<SurveyReport[] | typeof TIMED_OUT>(
      remoteListReports(),
      LIST_TIMEOUT_MS,
      TIMED_OUT,
    );
    if (remote !== TIMED_OUT) {
      const dirty = await getDirtyRows(userId);
      const dirtyIds = new Set(dirty.map((r) => r.id));
      for (const r of remote) {
        if (!dirtyIds.has(r.id)) await putCachedReport(r, false, userId);
      }
    }
  } catch (err) {
    console.warn("[listReports] offline prefetch failed:", err);
  }

  const cached = await getAllCachedReports(userId);
  // The cache wins for any report it holds in full; summaries only fill in
  // rows the device has never had (i.e. other users').
  const byId = new Set(cached.map((r) => r.id));
  const merged = [...cached, ...summaries.filter((r) => !byId.has(r.id))];
  return merged.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

/**
 * Account id -> display name, for labelling reports written by someone else.
 * Returns {} when offline or when the profiles table is unreachable; callers
 * treat a missing name as "no badge" rather than an error.
 */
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

export async function listReportAuthors(): Promise<Record<string, string>> {
  try {
    return await withTimeout(remoteListReportAuthors(), 6000, {} as Record<string, string>);
  } catch {
    return {};
  }
}

export async function getReport(id: string): Promise<SurveyReport | undefined> {
  startSyncEngine();
  const userId = await currentUserId();
  const cached = await getCachedReport(id, userId);
  try {
    const dirty = await isDirty(id);
    if (!dirty) {
      const remote = await withTimeout(remoteGetReport(id), 6000, undefined);
      if (remote) {
        await putCachedReport(remote, false, userId);
        return remote;
      }
    }
  } catch {
    // offline or request failed — fall back to local cache
  }
  return cached;
}

export async function saveReport(report: SurveyReport): Promise<SurveyReport> {
  const updated = { ...report, updatedAt: Date.now() };
  await putCachedReport(updated, true, await currentUserId());
  void syncPendingReports();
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
  await markDeletedLocally(id);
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
