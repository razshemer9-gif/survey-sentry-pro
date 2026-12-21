// The rules of report protection that both the app and the server need.
//
// One file, imported by the app (src/lib/report-rules.ts re-exports it) and
// by the report-pdf edge function. The app uses it only to explain things
// early (which fields are missing, which fields are locked); the edge
// function is what enforces them, on the server's own copy of the report.
//
// Self-contained on purpose: no imports, so Deno and Vite both read it as is.
// A report type added later needs nothing here to be protected: it falls to
// the generic rule at the bottom of each table.

/** Roles as public.profiles stores them. "employee" is the Worker. */
export type AppRole = "owner" | "admin" | "employee";

/**
 * Restrictions that make the work harder (the identity lock, the refusal of
 * an incomplete PDF, the draft mark on the preview) apply to Workers only.
 * Anything that is not plainly owner or admin is treated as a Worker, so an
 * unknown or missing role never escapes them.
 */
export function isRestrictedRole(role: string | null | undefined): boolean {
  return role !== "owner" && role !== "admin";
}

/**
 * The fields that say what a report is about: its name, its site and its
 * client (and its type). Once a final PDF exists a Worker can no longer
 * change them. Keep in step with archive.identity_keys() in
 * supabase/report-protection/01_report_protection.sql (a test checks it).
 */
export const IDENTITY_KEYS = [
  "placeName", "form8BusinessName", "form8EventName",
  "address", "city", "form8BusinessAddress", "form8EventAddress",
  "clientName", "form8BusinessOwnerName",
  "surveyType",
] as const;
export type IdentityKey = (typeof IDENTITY_KEYS)[number];

export function isIdentityKey(key: string): key is IdentityKey {
  return (IDENTITY_KEYS as readonly string[]).includes(key);
}

/**
 * The report types that carry no report number (SH-2026-00001): the
 * institutional ones. Every other type is numbered, those added later
 * included. Keep in step with numbering.institutional_types() in
 * supabase/report-numbers/01_report_numbers.sql and with the app's
 * "institutional" category (a test checks both).
 */
export const NOT_NUMBERED_TYPES: readonly string[] = ["education_safety", "welfare_inspection"];

/** Whether a report of this type gets a number. No type: an accessibility survey. */
export function isNumberedType(surveyType: string | null | undefined): boolean {
  return !NOT_NUMBERED_TYPES.includes(surveyType || "accessibility");
}

// ── Readiness for a final PDF ───────────────────────────────────────────

type Data = Record<string, unknown>;
type Item = Record<string, unknown>;

/** Text a person actually wrote: not empty, not spaces, not invisible marks. */
export function hasText(v: unknown): boolean {
  if (typeof v !== "string") return false;
  return v.replace(/[\s\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u00a0]/g, "").length > 0;
}

function anyText(d: Data, keys: string[]): boolean {
  return keys.some((k) => hasText(d[k]));
}

function nonEmptyArray(v: unknown): boolean {
  return Array.isArray(v) && v.some((x) => (typeof x === "string" ? hasText(x) : x !== null && x !== undefined));
}

/** Rows somebody filled in: with words or a photograph, not a blank line added and left. */
function filledRows(v: unknown): boolean {
  return Array.isArray(v) && v.some((row) => {
    if (!row || typeof row !== "object") return false;
    const r = row as Item;
    return anyText(r, ["text", "details", "description"]) || hasPhoto(r);
  });
}

function hasPhoto(it: Item): boolean {
  return hasText(it.photo) || (Array.isArray(it.photos) && it.photos.some(hasText));
}

/** The status a row starts with in each type, so choosing one is real work. */
function defaultStatus(type: string): string {
  return type === "bus_stop_accessibility" || type === "safety_controller" ? "pending" : "non_compliant";
}

/** Types whose findings are written on site from nothing: a title or a note is work. */
const WRITTEN_FINDINGS = new Set([
  "general_safety", "education_safety", "welfare_inspection", "element_stability", "risk_survey",
]);

/** Types that walk a fixed checklist: choosing a status on a row is work. */
const CHECKLIST = new Set(["accessibility", "bus_stop_accessibility", "safety_controller"]);

/**
 * A finding somebody worked on. Text that came from a template or a saved
 * list (a checklist title, a requirement, a proposed correction) is not
 * work; what was seen on site is: a description of the existing state, a
 * photograph, a status chosen, and for the types written from scratch, the
 * finding's own words.
 */
export function itemWorked(it: Item, type: string): boolean {
  if (!it || typeof it !== "object") return false;
  if (hasText(it.fieldNotes) || hasPhoto(it)) return true;
  // A standing list opens with every finding switched off (lib/finding-selection):
  // switching one on is a choice, and one still off says nothing by its title.
  if (it.included === true) return true;
  if (it.included === false && WRITTEN_FINDINGS.has(type)) return false;
  if (WRITTEN_FINDINGS.has(type) && (hasText(it.title) || hasText(it.notes))) return true;
  if (CHECKLIST.has(type) && typeof it.status === "string" && it.status !== defaultStatus(type)) return true;
  if (!WRITTEN_FINDINGS.has(type) && !CHECKLIST.has(type) && (hasText(it.title) || hasText(it.notes))) return true;
  return false;
}

interface IdentityRule { label: string; keys: string[] }

/** What identifies a report of each type, as its own editor asks for it. */
const IDENTITY_RULES: Record<string, IdentityRule[]> = {
  safety_controller: [{ label: "שם האתר", keys: ["placeName"] }],
  bus_stop_accessibility: [{ label: "כתובת התחנה או מספרה", keys: ["address", "busStopNumber"] }],
  accessibility_form_8: [
    { label: "שם העסק", keys: ["form8BusinessName", "placeName"] },
    { label: "כתובת העסק", keys: ["form8BusinessAddress", "address"] },
  ],
  accessibility_form_8b: [
    { label: "שם העסק", keys: ["form8BusinessName", "placeName"] },
    { label: "כתובת העסק", keys: ["form8BusinessAddress", "address"] },
  ],
  // The venue is printed by the form itself; the name tells the reports apart.
  construction_ronit_farm: [{ label: "שם הדוח", keys: ["placeName"] }],
  playground_1498: [{ label: "מקום המתקנים", keys: ["placeName"] }],
  police_annex_a: [
    { label: "שם העסק", keys: ["placeName"] },
    { label: "כתובת", keys: ["address"] },
  ],
  accessibility_form_8_event: [
    { label: "שם האירוע", keys: ["form8EventName", "placeName"] },
    { label: "כתובת האירוע", keys: ["form8EventAddress", "address"] },
  ],
  education_safety: [
    { label: "שם המוסד", keys: ["placeName"] },
    { label: "כתובת או יישוב", keys: ["address", "city"] },
  ],
  welfare_inspection: [
    { label: "שם המסגרת", keys: ["placeName"] },
    { label: "כתובת", keys: ["address"] },
  ],
  // accessibility, general_safety, element_stability, risk_survey - and any
  // type added later.
  default: [
    { label: "שם המקום / האתר", keys: ["placeName"] },
    { label: "כתובת", keys: ["address", "city"] },
  ],
};

/** Fields, beyond the findings, that hold the professional content of a type. */
const CONTENT_FIELDS: Record<string, string[]> = {
  accessibility: ["generalNotes", "accessibilityComplianceStatus"],
  general_safety: ["generalNotes", "safetyValidUntil"],
  education_safety: ["generalNotes", "eduNotes", "eduApprovalStatus"],
  welfare_inspection: ["generalNotes", "welfareDefectsStatus", "welfareSummaryStatus", "welfareSummaryUsage"],
  element_stability: ["generalNotes", "elementNotes", "elementStabilityStatus", "elementIntroText"],
  risk_survey: ["generalNotes"],
  accessibility_form_8: ["form8InspectionDataDate", "form8OpinionDate", "form8FileNumber", "form8LicenseItemNumber",
                         "form8LocalAuthority", "form8OwnerSignature"],
  accessibility_form_8_event: ["form8InspectionDataDate", "form8OpinionDate", "form8LocalAuthority", "form8Attendance",
                               "form8EventManagerName", "form8EventDate", "elementIntroText", "generalNotes"],
  accessibility_form_8b: ["form8InspectionDataDate", "form8OpinionDate", "form8FileNumber", "form8LicenseItemNumber",
                          "form8LocalAuthority", "form8OwnerSignature"],
  construction_ronit_farm: ["ronitPoliceTermsDate", "ronitCapacity", "ronitStageCapacity", "ronitValidDates",
                            "ronitElectricianApproval", "ronitGasApproval", "generalNotes"],
  playground_1498: ["playManufacturer", "playSurfaceSupplier", "playCompliance", "generalNotes"],
  police_annex_a: ["policePlanNumber", "policeCapacity", "policeValidity", "generalNotes"],
  bus_stop_accessibility: ["generalNotes"],
  safety_controller: ["generalNotes"],
  default: ["generalNotes"],
};

/** Array fields whose entries are content (approvals chosen, table rows ticked, repairs listed). */
const CONTENT_LISTS: Record<string, string[]> = {
  general_safety: ["requiredApprovals"],
  education_safety: ["eduInspectionRows"],
  welfare_inspection: ["welfareRepairList"],
};

/** The same, for lists whose rows are added empty and then filled in. */
const CONTENT_ROWS: Record<string, string[]> = {
  accessibility_form_8b: ["form8bAdjustments"],
  construction_ronit_farm: ["ronitElements"],
  playground_1498: ["playFacilities", "playDefects"],
};

/** Types that hold a form's details rather than findings, and what those are called. */
const FORM_CONTENT_LABEL: Record<string, string> = {
  accessibility_form_8: "פרטי הבדיקה (תאריך הכרת הנתונים, תאריך חוות הדעת או פרטי התיק)",
  accessibility_form_8b: "פרטי הבדיקה (תאריך הכרת הנתונים, תאריך חוות הדעת או פרטי התיק)",
  accessibility_form_8_event: "פרטי הבדיקה (תאריך הכרת הנתונים, תאריך חוות הדעת או פרטי התיק)",
  construction_ronit_farm: "פרטי הבדיקה (תפוסת קהל, תוקף או אלמנט שנבדק)",
  playground_1498: "פרטי הבדיקה (יצרן, מתקן או ליקוי)",
  police_annex_a: "פרטי האישור (מספר תוכנית, תפוסת קהל או תוקף)",
};

export interface Readiness {
  ready: boolean;
  /** Hebrew, for the person: what still has to be filled in. */
  missing: string[];
}

export function surveyTypeOf(d: Data): string {
  return typeof d.surveyType === "string" && d.surveyType ? d.surveyType : "accessibility";
}

/**
 * Whether a report may be produced as a final PDF by a Worker: it says what
 * site it is about, and it holds real professional content. Defaults,
 * spaces, the date, the consultant's own details and the stored signature
 * count for nothing.
 */
export function reportReadiness(report: unknown): Readiness {
  const d = (report && typeof report === "object" ? report : {}) as Data;
  const type = surveyTypeOf(d);
  const missing: string[] = [];

  for (const rule of IDENTITY_RULES[type] ?? IDENTITY_RULES.default) {
    if (!anyText(d, rule.keys)) missing.push(rule.label);
  }

  const items = Array.isArray(d.items) ? (d.items as Item[]) : [];
  const worked = items.some((it) => itemWorked(it, type));
  const fields = anyText(d, CONTENT_FIELDS[type] ?? CONTENT_FIELDS.default);
  const lists = (CONTENT_LISTS[type] ?? []).some((k) => nonEmptyArray(d[k]))
    || (CONTENT_ROWS[type] ?? []).some((k) => filledRows(d[k]));
  // טופס 8's requirement rows start filled from the form itself, so they
  // prove nothing; its case details (CONTENT_FIELDS) do.

  if (!worked && !fields && !lists) {
    missing.push(FORM_CONTENT_LABEL[type] ?? "תוכן מקצועי: לפחות ממצא אחד עם תיאור, תמונה או סטטוס שנבחר");
  }
  return { ready: missing.length === 0, missing };
}

/** The message shown when a Worker's PDF is refused. */
export function readinessMessage(r: Readiness): string {
  return r.ready ? "" : `לא ניתן להפיק PDF סופי לפני שממלאים: ${r.missing.join(", ")}`;
}
