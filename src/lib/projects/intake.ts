/**
 * The chat's way into the form.
 *
 * A person writes what they know, in their own words and in any order. The understanding
 * service answers with field keys from the catalog below; this file checks every value and
 * writes only what passes. The form stays the one truth: the chat is another door to it,
 * so whatever is written here shows up in the wizard, in the summary and at the office.
 */
import type { EventDetails, EventElement, FacilityType, Project, ProjectDetails } from "./api";
import {
  ACTIVITY_LABEL, COUNTED, DIMENSIONED, FACILITIES, FACILITY_LABEL, FENCE_LABEL, MULTI_ROW, SURROUNDINGS_LABEL,
  dayNightOf, nextElementId, toggleFacility, withGenerators,
} from "./eventForm";
import { HYDRANT_LABEL, LOCATION_LABEL } from "./storageForm";

/** The form as the screens hold it (the same shape as FormValue in DetailsForm). */
export interface Sheet {
  base: ProjectDetails;
  event: EventDetails;
}

export type FormKind = "event" | "storage" | "business";

export const kindOf = (p: Pick<Project, "type_code">): FormKind =>
  p.type_code === "storage" ? "storage" : p.type_code === "business_license" ? "business" : "event";

type Kind = "text" | "int" | "num" | "date" | "hours" | "choice" | "multi" | "yesno";

export interface Field {
  key: string;
  label: string;
  group: string;
  kind: Kind;
  options?: Record<string, string>;
  unit?: string;
  max?: number;
  /**
   * Shown as missing while empty. For an event these are the facts the database asks for before the project
   * can be sent (essentials_missing_of); for the other forms, what a plan cannot be drawn without.
   */
  need?: boolean;
  /** How people say it: helps the service, never shown. */
  hint?: string;
  /** Answered another way in the form (several dates): the words to show. The chat then leaves the field alone. */
  off?: (s: Sheet) => string | null;
  get: (s: Sheet) => unknown;
  set: (s: Sheet, v: unknown) => Sheet;
}

const UNKNOWN = "unknown";
const YES_NO = { yes: "כן", no: "לא" } as const;
const ENTRY = { free: "חופשית", tickets: "בכרטיסים", registration: "בהרשמה" } as const;
const DAY_NIGHT = { day: "יום", night: "לילה", both: "יום ולילה" } as const;
const LIGHTING = { needed: "נדרשת", not_needed: "לא נדרשת" } as const;

type BaseKey = keyof ProjectDetails;
type EventKey = keyof EventDetails;

const onBase = (k: BaseKey) => ({
  get: (s: Sheet) => { const v = s.base[k]; return v === null || v === "" ? undefined : v; },
  set: (s: Sheet, v: unknown): Sheet => ({ ...s, base: { ...s.base, [k]: v === undefined ? (k === "title" ? "" : null) : v } }),
});

const onEvent = (k: EventKey) => ({
  get: (s: Sheet) => { const v = s.event[k]; return v === "" ? undefined : v; },
  set: (s: Sheet, v: unknown): Sheet => {
    const event = { ...s.event } as Record<string, unknown>;
    if (v === undefined) delete event[k]; else event[k] = v;
    return { ...s, event: event as EventDetails };
  },
});

const GENERATORS: Pick<Field, "get" | "set"> = {
  get: (s) => s.event.generators,
  set: (s, v) => ({ ...s, event: withGenerators(s.event, v as number | "unknown" | undefined) }),
};

/** One date is the chat's to write; several dates are set in the form's own step. */
function severalDates(s: Sheet): string | null {
  const m = s.event.date_mode;
  if (m === "multi_year") return "רב שנתית";
  if (m === "multi") return `${s.event.dates?.length ?? 0} תאריכים`;
  return null;
}

/** Older projects kept the lighting answer as yes / no. */
const LIGHT: Pick<Field, "get" | "set"> = {
  get: (s) => { const v = s.event.emergency_lighting; return v === "yes" ? "needed" : v === "no" ? "not_needed" : v; },
  set: onEvent("emergency_lighting").set,
};

const EVENT: Field[] = [
  { key: "title", label: "שם האירוע", group: "האירוע", kind: "text", max: 120, need: true, ...onBase("title") },
  { key: "site_address", label: "מקום", group: "האירוע", kind: "text", max: 200, need: true, hint: "כתובת או שם המקום", ...onBase("site_address") },
  { key: "event_date", label: "תאריך", group: "האירוע", kind: "date", need: true, off: severalDates, ...onBase("event_date") },
  { key: "hours", label: "שעות", group: "האירוע", kind: "hours", ...onEvent("hours") },
  { key: "day_night", label: "יום או לילה", group: "האירוע", kind: "choice", options: DAY_NIGHT, need: true, ...onEvent("day_night") },
  { key: "expected_attendance", label: "קהל צפוי", group: "האירוע", kind: "int", unit: "איש", max: 2_000_000, need: true, hint: "כמה אנשים בשיא", ...onBase("expected_attendance") },
  { key: "entry", label: "כניסה", group: "האירוע", kind: "choice", options: ENTRY, ...onEvent("entry") },
  { key: "entrances", label: "כניסות", group: "קהל ותנועה", kind: "int", max: 200, ...onEvent("entrances") },
  { key: "exits", label: "יציאות", group: "קהל ותנועה", kind: "int", max: 200, hint: "יציאות חירום, שערי מילוט", ...onEvent("exits") },
  { key: "seats", label: "מושבים", group: "קהל ותנועה", kind: "yesno", options: YES_NO, need: true, ...onEvent("seats") },
  { key: "seats_count", label: "כמה מושבים", group: "קהל ותנועה", kind: "int", max: 2_000_000, ...onEvent("seats_count") },
  { key: "fence", label: "גדר המתחם", group: "קהל ותנועה", kind: "choice", options: FENCE_LABEL, ...onEvent("fence") },
  { key: "generators", label: "גנרטורים", group: "בשטח", kind: "int", max: 100, need: true, ...GENERATORS },
  { key: "bar", label: "בר", group: "בשטח", kind: "yesno", options: YES_NO, need: true, hint: "אלכוהול", ...onEvent("bar") },
  { key: "emergency_lighting", label: "תאורת חירום", group: "בשטח", kind: "choice", options: LIGHTING, need: true, ...LIGHT },
  { key: "activities", label: "פעילויות מיוחדות", group: "בשטח", kind: "multi", options: ACTIVITY_LABEL, ...onEvent("activities") },
  { key: "surroundings", label: "ליד האירוע", group: "בשטח", kind: "multi", options: SURROUNDINGS_LABEL, ...onEvent("surroundings") },
];

const STORAGE: Field[] = [
  { key: "title", label: "שם האתר", group: "האתר", kind: "text", max: 120, need: true, ...onBase("title") },
  { key: "site_address", label: "כתובת", group: "האתר", kind: "text", max: 200, need: true, hint: "רחוב, מספר, עיר", ...onBase("site_address") },
  { key: "gush", label: "גוש", group: "האתר", kind: "text", max: 30, ...onEvent("gush") },
  { key: "helka", label: "חלקה", group: "האתר", kind: "text", max: 30, ...onEvent("helka") },
  { key: "client_name", label: "שם הלקוח", group: "הלקוח", kind: "text", max: 120, hint: "מי שמזמין את התוכנית", ...onEvent("client_name") },
  { key: "client_number", label: "ח.פ / ע.מ", group: "הלקוח", kind: "text", max: 20, hint: "ספרות בלבד", ...onEvent("client_number") },
  { key: "client_address", label: "כתובת הלקוח", group: "הלקוח", kind: "text", max: 200, ...onEvent("client_address") },
  { key: "units", label: "מספר יחידות", group: "המערכת", kind: "int", max: 10_000, need: true, hint: "כמה מכולות או ארונות אגירה", ...onEvent("units") },
  { key: "kwh_per_unit", label: "הספק ליחידה", group: "המערכת", kind: "num", unit: 'קוט"ש', max: 1_000_000, need: true, ...onEvent("kwh_per_unit") },
  { key: "maker", label: "יצרן ודגם", group: "המערכת", kind: "text", max: 120, ...onEvent("maker") },
  { key: "location", label: "מיקום המערכת", group: "המערכת", kind: "choice", options: LOCATION_LABEL, need: true, ...onEvent("location") },
  { key: "hydrant", label: 'ברז כיבוי 3"', group: "המערכת", kind: "choice", options: HYDRANT_LABEL, ...onEvent("hydrant") },
];

const BUSINESS: Field[] = [
  { key: "title", label: "שם מסחרי", group: "העסק", kind: "text", max: 120, need: true, ...onBase("title") },
  { key: "business_kind", label: "מהות העסק", group: "העסק", kind: "text", max: 120, need: true, hint: "מסעדה, אולם אירועים, מספרה", ...onEvent("business_kind") },
  { key: "site_address", label: "כתובת", group: "העסק", kind: "text", max: 200, need: true, hint: "רחוב ומספר, עיר", ...onBase("site_address") },
  { key: "floor_in_building", label: "קומה", group: "העסק", kind: "text", max: 50, ...onEvent("floor_in_building") },
  { key: "building_floors", label: "קומות בבניין", group: "העסק", kind: "int", max: 200, ...onEvent("building_floors") },
  { key: "licence_file_no", label: "מס' תיק רישוי", group: "העסק", kind: "text", max: 40, ...onEvent("licence_file_no") },
  { key: "gush", label: "גוש", group: "העסק", kind: "text", max: 30, ...onEvent("gush") },
  { key: "helka", label: "חלקה", group: "העסק", kind: "text", max: 30, ...onEvent("helka") },
  { key: "area_m2", label: "שטח מבוקש", group: "נתונים", kind: "num", unit: 'מ"ר', max: 1_000_000, need: true, ...onEvent("area_m2") },
  { key: "occupancy", label: "תפוסת קהל", group: "נתונים", kind: "int", unit: "איש", max: 1_000_000, ...onEvent("occupancy") },
  { key: "employees", label: "עובדים", group: "נתונים", kind: "int", max: 100_000, ...onEvent("employees") },
  { key: "owner_name", label: "בעל העסק", group: "בעל העסק", kind: "text", max: 120, ...onEvent("owner_name") },
  { key: "owner_phone", label: "טלפון", group: "בעל העסק", kind: "text", max: 20, ...onEvent("owner_phone") },
];

const CATALOG: Record<FormKind, Field[]> = { event: EVENT, storage: STORAGE, business: BUSINESS };

export const fieldsOf = (kind: FormKind): Field[] => CATALOG[kind];

// ── Checking a value ────────────────────────────────────────────────────

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function isDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function number(raw: unknown, max: number, whole: boolean): number | undefined {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw.replace(/,/g, "")) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > max) return undefined;
  if (whole && !Number.isInteger(n)) return undefined;
  return n;
}

/** The value as the form keeps it, or undefined when it does not pass. */
export function check(f: Field, raw: unknown): unknown {
  if (raw === null || raw === undefined) return undefined;
  if (raw === UNKNOWN) return f.kind === "text" || f.kind === "date" || f.kind === "num" ? undefined : UNKNOWN;
  switch (f.kind) {
    case "text": {
      if (typeof raw !== "string" && typeof raw !== "number") return undefined;
      const t = String(raw).replace(/\s+/g, " ").trim().slice(0, f.max ?? 200);
      return t || undefined;
    }
    case "int": return number(raw, f.max ?? 1_000_000, true);
    case "num": return number(raw, f.max ?? 1_000_000, false);
    case "date": return typeof raw === "string" && isDate(raw) ? raw : undefined;
    case "hours": {
      if (typeof raw !== "object") return undefined;
      const { from, to } = raw as { from?: unknown; to?: unknown };
      const h: { from?: string; to?: string } = {};
      if (typeof from === "string" && TIME.test(from)) h.from = from;
      if (typeof to === "string" && TIME.test(to)) h.to = to;
      return h.from || h.to ? h : undefined;
    }
    case "choice":
    case "yesno":
      return typeof raw === "string" && f.options && raw in f.options ? raw : undefined;
    case "multi": {
      if (!Array.isArray(raw) || !f.options) return undefined;
      const picked = [...new Set(raw.filter((x): x is string => typeof x === "string" && x in f.options!))];
      if (picked.length === 0) return undefined;
      // "אין" stands alone.
      if (picked.includes("none")) return picked.length === 1 ? picked : picked.filter((x) => x !== "none");
      return Object.keys(f.options).filter((k) => picked.includes(k));
    }
  }
}

// ── Showing a value ─────────────────────────────────────────────────────

const NUM = new Intl.NumberFormat("he-IL", { maximumFractionDigits: 2 });

function dateText(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${Number(d)}.${Number(m)}.${y}`;
}

/** The value in words, or null when there is nothing to show. */
export function show(f: Field, v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (v === UNKNOWN) return "לא ידוע";
  switch (f.kind) {
    case "text": return String(v);
    case "int":
    case "num": return typeof v === "number" ? `${NUM.format(v)}${f.unit ? ` ${f.unit}` : ""}` : null;
    case "date": return typeof v === "string" && isDate(v) ? dateText(v) : null;
    case "hours": {
      const h = v as { from?: string; to?: string };
      const from = h.from && h.from !== UNKNOWN ? h.from : null;
      const to = h.to && h.to !== UNKNOWN ? h.to : null;
      if (from && to) return `${from} עד ${to}`;
      return from ? `מ-${from}` : to ? `עד ${to}` : null;
    }
    case "choice":
    case "yesno": return f.options?.[v as string] ?? null;
    case "multi": {
      if (!Array.isArray(v) || v.length === 0) return null;
      return v.map((x) => f.options?.[x as string]).filter(Boolean).join(", ") || null;
    }
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// ── Elements (event only) ───────────────────────────────────────────────

export interface IntakeElement {
  type: string;
  qty?: unknown;
  length?: unknown;
  width?: unknown;
  height?: unknown;
}

const isFacility = (t: unknown): t is FacilityType => typeof t === "string" && (FACILITIES as string[]).includes(t);
const blank = (e: EventElement) => e.qty === undefined && e.length === undefined && e.width === undefined && e.height === undefined;

/** An element in words: "12 × 8 מ', גובה 1.5 מ'", "6", or "יש". */
export function elementText(e: EventElement): string {
  const n = (x: unknown) => (typeof x === "number" ? NUM.format(x) : null);
  const parts: string[] = [];
  const l = n(e.length), w = n(e.width), h = n(e.height), q = n(e.qty);
  if (l && w) parts.push(`${l} × ${w} מ'`);
  else if (l) parts.push(`אורך ${l} מ'`);
  else if (w) parts.push(`רוחב ${w} מ'`);
  if (h) parts.push(`גובה ${h} מ'`);
  if (q) parts.push(parts.length ? `כמות ${q}` : q);
  return parts.join(", ") || "יש";
}

function size(raw: unknown): number | undefined {
  const n = number(raw, 500, false);
  return n !== undefined && n > 0 ? n : undefined;
}

// ── Applying what was understood ────────────────────────────────────────

export interface Intake {
  fields?: Record<string, unknown>;
  elements?: IntakeElement[];
  /** Questions back to the person, when something was said but could not be placed. */
  ask?: string[];
}

export interface Change {
  key: string;
  label: string;
  value: string;
  /** What stood there before, when this replaced an answer. */
  was?: string;
}

export interface Undo {
  fields: { key: string; value: unknown }[];
  elements?: { facilities: EventDetails["facilities"]; elements: EventDetails["elements"] };
}

export interface Applied {
  sheet: Sheet;
  changes: Change[];
  undo: Undo;
  ask: string[];
}

/** Writes what passes the checks into the form, and says what changed. Nothing here is saved yet. */
export function applyIntake(kind: FormKind, sheet: Sheet, intake: Intake | null | undefined): Applied {
  let next = sheet;
  const changes: Change[] = [];
  const undo: Undo = { fields: [] };
  const given = intake?.fields && typeof intake.fields === "object" ? intake.fields : {};

  for (const f of fieldsOf(kind)) {
    if (!(f.key in given) || f.off?.(next)) continue;
    const v = check(f, given[f.key]);
    if (v === undefined) continue;
    const before = f.get(next);
    // Half an answer about the hours keeps the other half.
    const value = f.kind === "hours" && v !== UNKNOWN && before && before !== UNKNOWN ? { ...(before as object), ...(v as object) } : v;
    if (same(before, value)) continue;
    const text = show(f, value);
    if (!text) continue;
    undo.fields.push({ key: f.key, value: before });
    next = f.set(next, value);
    const was = show(f, before);
    changes.push({ key: f.key, label: f.label, value: text, ...(was ? { was } : {}) });
  }
  if (kind === "event") {
    // A number of seats means there are seats.
    if (typeof next.event.seats_count === "number" && next.event.seats === undefined) {
      undo.fields.push({ key: "seats", value: undefined });
      next = { ...next, event: { ...next.event, seats: "yes" } };
    }
    // The hours say whether it is day or night (the form suggests the same); shown, so it can be taken back.
    const h = next.event.hours;
    const dn = h && h !== UNKNOWN && next.event.day_night === undefined ? dayNightOf(h.from, h.to) : null;
    if (dn && changes.some((c) => c.key === "hours")) {
      const f = EVENT.find((x) => x.key === "day_night")!;
      undo.fields.push({ key: "day_night", value: undefined });
      next = f.set(next, dn);
      changes.push({ key: "day_night", label: f.label, value: DAY_NIGHT[dn] });
    }
  }

  if (kind === "event" && Array.isArray(intake?.elements)) {
    const before = { facilities: sheet.event.facilities, elements: sheet.event.elements };
    let event = next.event;
    for (const raw of intake.elements.slice(0, 20)) {
      if (!raw || !isFacility(raw.type)) continue;
      const type = raw.type;
      const dims = DIMENSIONED.includes(type);
      const wanted: Partial<EventElement> = {};
      if (dims) {
        const l = size(raw.length), w = size(raw.width), h = size(raw.height);
        if (l !== undefined) wanted.length = l;
        if (w !== undefined) wanted.width = w;
        if (h !== undefined) wanted.height = h;
      }
      if (COUNTED.includes(type) || !dims) {
        const q = number(raw.qty, 1000, true);
        if (q !== undefined && q > 0) wanted.qty = q;
      }
      const rows = (event.elements ?? []).filter((e) => e.type === type);
      const has = Object.keys(wanted).length > 0;
      const matches = (e: EventElement) => (Object.keys(wanted) as (keyof EventElement)[]).every((k) => e[k] === wanted[k]);
      if (rows.length > 0 && (!has || rows.some(matches))) continue; // already there
      let id: string;
      if (rows.length === 0) {
        event = toggleFacility(event, type, true);
        id = (event.elements ?? []).find((e) => e.type === type)!.id;
      } else {
        const empty = rows.find(blank);
        if (empty) id = empty.id;
        else if (MULTI_ROW.includes(type)) {
          id = nextElementId(event.elements ?? [], type);
          event = { ...event, elements: [...(event.elements ?? []), { id, type }] };
        } else id = rows[0].id;
      }
      event = { ...event, elements: (event.elements ?? []).map((e) => (e.id === id ? { ...e, ...wanted } : e)) };
      const row = (event.elements ?? []).find((e) => e.id === id)!;
      changes.push({ key: `el:${id}`, label: FACILITY_LABEL[type], value: elementText(row) });
    }
    if (event !== next.event) {
      undo.elements = before;
      next = { ...next, event };
    }
  }

  const ask = (Array.isArray(intake?.ask) ? intake.ask : [])
    .filter((q): q is string => typeof q === "string" && q.trim().length > 0)
    .map((q) => q.trim().slice(0, 200))
    .slice(0, 3);
  return { sheet: next, changes, undo, ask };
}

/** Puts back what one message changed, and leaves everything written since. */
export function undoIntake(kind: FormKind, sheet: Sheet, undo: Undo): Sheet {
  let next = sheet;
  const byKey = new Map(fieldsOf(kind).map((f) => [f.key, f]));
  for (const { key, value } of [...undo.fields].reverse()) {
    const f = byKey.get(key);
    if (f) next = f.set(next, value);
    else if (key === "seats") {
      const event = { ...next.event };
      if (value === undefined) delete event.seats; else event.seats = value as EventDetails["seats"];
      next = { ...next, event };
    }
  }
  if (undo.elements) {
    const event = { ...next.event };
    if (undo.elements.facilities === undefined) delete event.facilities; else event.facilities = undo.elements.facilities;
    if (undo.elements.elements === undefined) delete event.elements; else event.elements = undo.elements.elements;
    next = { ...next, event };
  }
  return next;
}

// ── The project sheet ───────────────────────────────────────────────────

export interface Cell {
  key: string;
  label: string;
  /** null = not entered yet. */
  value: string | null;
  /** Empty, and the plan cannot go without it. */
  missing: boolean;
}

export interface CellGroup {
  title: string;
  cells: Cell[];
}

/** The whole form as ruled cells, in the order a drawing's title block would list them. */
export function sheetCells(kind: FormKind, sheet: Sheet): CellGroup[] {
  const groups: CellGroup[] = [];
  for (const f of fieldsOf(kind)) {
    // The number of seats matters only when there are seats.
    if (f.key === "seats_count" && sheet.event.seats !== "yes") continue;
    const value = f.off?.(sheet) ?? show(f, f.get(sheet));
    let g = groups.find((x) => x.title === f.group);
    if (!g) { g = { title: f.group, cells: [] }; groups.push(g); }
    g.cells.push({ key: f.key, label: f.label, value, missing: !value && !!f.need });
  }
  if (kind === "event") {
    // What stands on site heads its group: the elements by name, or one empty cell while none was said.
    const g = groups.find((x) => x.title === "בשטח")!;
    const rows = sheet.event.elements ?? [];
    const facilities = sheet.event.facilities;
    const cells: Cell[] = rows.map((e) => ({ key: `el:${e.id}`, label: FACILITY_LABEL[e.type], value: elementText(e), missing: false }));
    if (cells.length === 0) {
      const none = Array.isArray(facilities) && facilities.includes("none");
      cells.push({ key: "facilities", label: "מה יהיה באירוע", value: facilities === UNKNOWN ? "לא ידוע" : none ? "אין מתקנים" : null, missing: false });
    }
    g.cells.unshift(...cells);
  }
  return groups;
}

/** What the plan cannot go without and is still empty, by its name on the sheet. */
export function missingOf(kind: FormKind, sheet: Sheet): Cell[] {
  return sheetCells(kind, sheet).flatMap((g) => g.cells).filter((c) => c.missing);
}

// ── What the understanding service is told ──────────────────────────────

export interface SpecField {
  key: string;
  label: string;
  kind: Kind;
  options?: Record<string, string>;
  unit?: string;
  hint?: string;
  /** What stands there now, in words. */
  now?: string;
}

export interface IntakeSpec {
  kind: FormKind;
  fields: SpecField[];
  /** Event only: what can stand on site. `size` = takes length, width and height in metres. */
  elements?: { type: string; label: string; size: boolean }[];
  today: string;
}

export function specOf(kind: FormKind, sheet: Sheet, today: string): IntakeSpec {
  const fields = fieldsOf(kind).filter((f) => !f.off?.(sheet)).map((f): SpecField => {
    const now = show(f, f.get(sheet));
    return {
      key: f.key, label: f.label, kind: f.kind,
      ...(f.options ? { options: f.options } : {}),
      ...(f.unit ? { unit: f.unit } : {}),
      ...(f.hint ? { hint: f.hint } : {}),
      ...(now ? { now } : {}),
    };
  });
  const spec: IntakeSpec = { kind, fields, today };
  if (kind === "event") {
    spec.elements = FACILITIES.map((t) => ({ type: t, label: FACILITY_LABEL[t], size: DIMENSIONED.includes(t) }));
  }
  return spec;
}
