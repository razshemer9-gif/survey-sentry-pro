import { v4 as uuid } from "uuid";
import { BusStopEntry, ChecklistItem, ConsultantSettings, SurveyReport, SurveyReportFormat } from "./types";

/**
 * סקר נגישות תחנות אוטובוס — one report, one stop or several.
 *
 * Taken from the office's own Word template of this survey. What it fixes
 * and what it leaves to each stop:
 *
 *   fixed (הגדרות)  — the regulations it is written under, the inspector's
 *                     details and stamp, and the seven requirements it checks
 *                     every stop against;
 *   per stop        — the stop's number, type and address, who came along,
 *                     and against each requirement a finding, a photograph
 *                     and a proposed solution.
 *
 * The requirements are copied into the report when it is created, as its
 * items, rather than read from הגדרות when it prints. A report already handed
 * to a municipality must not change because the wording in הגדרות was
 * improved afterwards.
 */

/** One row of "חוות הדעת של מורשה הנגישות", as הגדרות keeps it. */
export interface BusStopRequirement {
  /** נושא — what the row is about, e.g. "דרך נגישה". */
  title: string;
  /** אופן הבדיקה — what the inspector does on site. */
  check: string;
  /** הדרישה — what the regulations require. */
  requirement: string;
}

/**
 * The lines under the title, naming the regulations the survey is made under,
 * broken where the template breaks them. Two typing slips of the template
 * are corrected: "שיויון" is spelt שוויון, and "תשס"ג -2003" loses its space.
 */
export const BUS_STOP_DEFAULT_REGULATION =
  'בהתאם לתקנות שוויון זכויות לאנשים עם מוגבלות\n(הסדרת נגישות לתחבורה ציבורית) תשס"ג-2003';

/**
 * The seven rows of the office's template, in its order and its words —
 * copied letter for letter from the Word file, where the cells are pictures
 * of text. The one liberty taken: a space after the "1." that opens the
 * first requirement, which the template runs into the word.
 */
export const BUS_STOP_DEFAULT_REQUIREMENTS: readonly BusStopRequirement[] = [
  {
    title: "דרך נגישה",
    check: "נגישות הדרך מהמדרכה הסמוכה לתחנה. במידה וקיים צומת סמוך יש לבחון הנמכת מדרכות. עד 4 הנמכות (שתי חציות).",
    requirement: '1. הדרך בקטע שבין המדרכה הסמוכה לסככת ההמתנה לתוך הסככה, וממנה לבין רחבת ההיערכות, תעמוד בדרישות ת"י 1918 חלק 1 סעיף 2.7.',
  },
  {
    title: "מידות התחנה והסככה",
    check: "בדיקת הצבת התחנה בהתאם לסעיף הדן במכשולים",
    requirement: 'א. תחנה וסככת המתנה יתאימו לדרישות ת"י 1918 חלק 1 סעיף 2.9.',
  },
  {
    title: "שטח מקום המתנה בסככה",
    check: "מדידת שטח ההמתנה בפועל ובדיקת ההתאמה לנדרש בתקנות",
    requirement: 'ב. שטח מקום ההמתנה בסככה לאדם הנע בכיסא גלגלים, בסככת המתנה, לא יפחת מ-120 ס"מ על 80 ס"מ.',
  },
  {
    title: "רוחב מעבר פנוי",
    check: "מדידת רוחב המעבר הפנוי בחזית הסככה/עמוד",
    requirement: 'ג. רוחב המעבר הפנוי בחזית הסככה ועד לשפת המדרכה, לא יפחת מ-110 ס"מ.',
  },
  {
    title: "מידות רחבת היערכות",
    check: "מדידת רחבת היערכות בפועל",
    requirement: 'ד. 1. מידות רחבת ההיערכות לא יפחתו מ-250 ס"מ לאורך המדרכה ומ-200 ס"מ לרוחבה.',
  },
  {
    title: "סימון רחבת היערכות",
    check: "בדיקת סימון רחבת היערכות בסככה",
    requirement: '2. מסגרת הרחבה תסומן בפס בצבע כחול ברוחב של 8 ס"מ לפחות צמוד לדופן סככת ההמתנה שבצד הפונה לכיוון שממנו מגיע האוטובוס.',
  },
  {
    title: "תחנת עמוד",
    check: "בדיקת סימון רחבת היערכות בתחנת עמוד",
    requirement: "הוצב בתחנה עמוד בלבד, תסומן המסגרת של רחבת ההיערכות במרחק של 5.5 מטרים מהכיוון שממנו מגיע האוטובוס.",
  },
];

/** The kinds of stop the template distinguishes; row 7 applies to a pole only. */
export const BUS_STOP_TYPES = {
  shelter: "תחנה עם סככה",
  pole: "תחנת עמוד",
  other: "אחר",
} as const;

export type BusStopKind = keyof typeof BUS_STOP_TYPES;

/** The stop's type as the report prints it. */
export function busStopTypeLabel(report: Pick<SurveyReport, "busStopType" | "busStopTypeOther">): string {
  if (report.busStopType === "other") return report.busStopTypeOther?.trim() || BUS_STOP_TYPES.other;
  return report.busStopType ? BUS_STOP_TYPES[report.busStopType] : "";
}

// ── Several stops in one report ─────────────────────────────────────────────
//
// A tour of a town checks many stops in a morning, with the same escorts, on
// the same date, for the same client, signed by the same inspector — so one
// report can hold them all, each stop with its own number, type, address and
// table.
//
// The first stop stays where a report has always kept it: busStopNumber,
// busStopType, address, and the rows with no busStopId. So every report
// written before this opens and prints exactly as it did, and nothing that
// reads a report's address or rows needs to know there can be more. The
// stops after it are busStopsMore, and their rows carry the stop's id.
//
// The rows stay one list, report.items, in the order they print: each
// stop's rows together, the stops in order. Everything that works on a row —
// photos, the camera, duplicating, saving — works on it unchanged.

/** One stop and its rows, as the editor and the PDF walk them. */
export interface BusStopView {
  /** undefined for the first stop; otherwise its id in busStopsMore. */
  id: string | undefined;
  number?: string;
  type?: BusStopKind;
  typeOther?: string;
  address?: string;
  items: ChecklistItem[];
}

/** Every stop of the report, the first one first, each with its rows. */
export function busStops(report: Pick<SurveyReport, "busStopNumber" | "busStopType" | "busStopTypeOther" | "address" | "items" | "busStopsMore">): BusStopView[] {
  const more = report.busStopsMore ?? [];
  const known = new Set(more.map((s) => s.id));
  // A row naming a stop that is not there — which only a hand-edited or
  // half-synced report could hold — is shown with the first stop rather than
  // lost from the screen and the PDF.
  const stopOf = (it: ChecklistItem) => (it.busStopId && known.has(it.busStopId) ? it.busStopId : undefined);
  return [
    {
      id: undefined,
      number: report.busStopNumber,
      type: report.busStopType,
      typeOther: report.busStopTypeOther,
      address: report.address,
      items: report.items.filter((it) => stopOf(it) === undefined),
    },
    ...more.map((s) => ({ ...s, items: report.items.filter((it) => stopOf(it) === s.id) })),
  ];
}

/** The type of one stop as the report prints it. */
export function busStopViewTypeLabel(stop: Pick<BusStopView, "type" | "typeOther">): string {
  return busStopTypeLabel({ busStopType: stop.type, busStopTypeOther: stop.typeOther });
}

/**
 * The rows a stop added to the report starts with.
 *
 * Taken from the report's own first stop — its template rows, in their order
 * and words — so every stop of one report is checked against the same
 * requirements, even if הגדרות were reworded since the report was started,
 * or the report is opened by somebody whose הגדרות say something else. Only
 * if the first stop has none left does it fall back to הגדרות.
 */
export function busStopRowsForNewStop(
  report: Pick<SurveyReport, "items" | "busStopsMore">,
  settings: ConsultantSettings | null | undefined,
  stopId: string,
): ChecklistItem[] {
  const firstRows = busStops({ ...report, address: "" })[0].items.filter(isBusStopTemplateRow);
  const reqs: BusStopRequirement[] = firstRows.length
    ? firstRows.map((it) => ({ title: it.title, check: it.checkMethod ?? "", requirement: it.notes }))
    : busStopRequirements(settings?.reportFormats?.bus_stop_accessibility);
  return reqs.map((r) => ({ ...busStopItem(r), busStopId: stopId }));
}

/** The report with one more stop at the end, blank, with its rows. */
export function addBusStop(report: SurveyReport, settings: ConsultantSettings | null | undefined): SurveyReport {
  const stop: BusStopEntry = { id: uuid() };
  return {
    ...report,
    busStopsMore: [...(report.busStopsMore ?? []), stop],
    items: [...report.items, ...busStopRowsForNewStop(report, settings, stop.id)],
  };
}

/** The report without one of the added stops, and without its rows. */
export function removeBusStop(report: SurveyReport, stopId: string): SurveyReport {
  const busStopsMore = (report.busStopsMore ?? []).filter((s) => s.id !== stopId);
  return {
    ...report,
    busStopsMore: busStopsMore.length ? busStopsMore : undefined,
    items: report.items.filter((it) => it.busStopId !== stopId),
  };
}

/** The fields of one stop that the editor changes. */
export type BusStopPatch = Partial<Pick<BusStopEntry, "number" | "type" | "typeOther" | "address">>;

/**
 * The report with one stop's details changed — the first stop's in the
 * report's own fields, any other's in busStopsMore — and its name in the
 * lists kept in step.
 */
export function updateBusStop(report: SurveyReport, stopId: string | undefined, patch: BusStopPatch): SurveyReport {
  let next: SurveyReport;
  if (stopId === undefined) {
    next = { ...report };
    if ("number" in patch) next.busStopNumber = patch.number;
    if ("type" in patch) next.busStopType = patch.type;
    if ("typeOther" in patch) next.busStopTypeOther = patch.typeOther;
    if ("address" in patch) next.address = patch.address ?? "";
  } else {
    next = { ...report, busStopsMore: (report.busStopsMore ?? []).map((s) => (s.id === stopId ? { ...s, ...patch } : s)) };
  }
  return { ...next, placeName: busStopReportName(next) };
}

/** A row the inspector adds to one stop, placed after that stop's last row. */
export function addBusStopRow(report: SurveyReport, stopId: string | undefined): SurveyReport {
  const row: ChecklistItem = { ...busStopExtraItem(), ...(stopId && { busStopId: stopId }) };
  const stops = busStops(report);
  const stop = stops.find((s) => s.id === stopId) ?? stops[0];
  const last = stop.items[stop.items.length - 1];
  const at = last ? report.items.indexOf(last) + 1 : report.items.length;
  return { ...report, items: [...report.items.slice(0, at), row, ...report.items.slice(at)] };
}

/**
 * The name the report goes by in the lists: the first stop's, and how many
 * more there are — "תחנה 12 — הרצל 5, גבעת שמואל (ועוד 2 תחנות)".
 */
export function busStopReportName(report: Pick<SurveyReport, "busStopNumber" | "address" | "busStopsMore">): string {
  const first = busStopPlaceName(report.busStopNumber, report.address);
  const more = report.busStopsMore?.length ?? 0;
  if (!more) return first;
  const tail = more === 1 ? "ועוד תחנה אחת" : `ועוד ${more} תחנות`;
  return first ? `${first} (${tail})` : `${more + 1} תחנות`;
}

/** The requirements new reports start with: הגדרות' own list, or the template's. */
export function busStopRequirements(fmt: SurveyReportFormat | undefined): BusStopRequirement[] {
  const own = fmt?.busStopRequirementsDefault?.filter((r) => r.title.trim() || r.requirement.trim());
  return own?.length ? own : BUS_STOP_DEFAULT_REQUIREMENTS.map((r) => ({ ...r }));
}

/** The regulations line, as הגדרות words it. */
export function busStopRegulation(fmt: SurveyReportFormat | undefined): string {
  return fmt?.busStopRegulation?.trim() || BUS_STOP_DEFAULT_REGULATION;
}

/**
 * A requirement as a row of the report.
 *
 * The row is an ordinary item, so photographs, ordering and saving work the
 * way they do in every other report: title is the subject, checkMethod what
 * was checked, notes what the regulations require. What the inspector found
 * goes in fieldNotes and the photographs, and the proposed solution in
 * suggestedCorrection. Status starts as "pending": nothing is printed as
 * תקין or לא תקין until somebody has looked.
 *
 * checkMethod is set (if only to "") on these rows and on no other, and is
 * what tells the editor the subject and requirement are the template's and
 * not for retyping — see isBusStopTemplateRow.
 */
export function busStopItem(req: BusStopRequirement): ChecklistItem {
  return {
    id: uuid(),
    title: req.title,
    checkMethod: req.check,
    notes: req.requirement,
    status: "pending",
    estimatedCost: 0,
  };
}

export function isBusStopTemplateRow(item: ChecklistItem): boolean {
  return item.checkMethod !== undefined;
}

/** A row the inspector adds for something the seven do not cover. */
export function busStopExtraItem(): ChecklistItem {
  return { id: uuid(), title: "", notes: "", status: "pending", estimatedCost: 0 };
}

/** The report's starting rows, from the settings of whoever creates it. */
export function busStopStartingItems(settings: ConsultantSettings | null | undefined): ChecklistItem[] {
  return busStopRequirements(settings?.reportFormats?.bus_stop_accessibility).map(busStopItem);
}

/**
 * The name the report goes by in the lists: the stop's number and address.
 * Kept in placeName, which is what every list reads.
 */
export function busStopPlaceName(number: string | undefined, address: string | undefined): string {
  const n = number?.trim();
  return [n && `תחנה ${n}`, address?.trim()].filter(Boolean).join(" — ");
}

/** The status words a row can carry, in the order they are offered. */
export const BUS_STOP_STATUS = {
  compliant: "תקין",
  non_compliant: "לא תקין",
  not_applicable: "לא רלוונטי",
} as const;

/**
 * The inspector's details this report carries, copied from הגדרות.
 *
 * Copied, not read live, for the reason lib/report-identity gives: an owner
 * opening somebody else's report must not print their own name on it.
 *
 * No identity number, registration number or register name: this survey is
 * the company's own template, and on those the stamp is enough (owner
 * decision 13.12.2026). A report written before that still holds the values
 * it was given; the printed report no longer shows them.
 */
export function busStopIdentity(settings: ConsultantSettings): Partial<SurveyReport> {
  const pick = (v: string | undefined) => v?.trim() || undefined;
  const fields: Partial<SurveyReport> = {
    busStopExpertName: pick(settings.consultantName),
    busStopExpertAddress: pick(settings.address),
    busStopExpertPhone: pick(settings.phone),
    busStopExpertEmail: pick(settings.email),
  };
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<SurveyReport>;
}
