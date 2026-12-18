/**
 * The event form as a wizard (owner, 7.12.2026): one category per screen,
 * split into sub-screens where a category would not fit a phone screen.
 *
 * The order follows what the person filling it knows first and what later
 * answers depend on: the event (name, place, time, audience), then what is
 * built on site, then activities, gates, power and surroundings; the
 * licensing items come after those because they are suggested from them; the
 * officials after that, because who is needed follows from the elements,
 * generators and activities; then the files, a free note and the summary.
 *
 * Only what applies is shown: binder-only and plan-only questions follow the
 * products ordered, one screen per facility type that was ticked, one screen
 * per official the event needs.
 */
import type { EventDetails, FacilityType, PartyRole, ProjectFile } from "./api";
import {
  asksCash, COUNTED, DIMENSIONED, FACILITIES, FACILITY_LABEL, MULTI_ROW, PARTY_LABEL, UNKNOWN, neededParties, wantsBinder, wantsPlan,
} from "./eventForm";

export type Category =
  | "general" | "time" | "crowd" | "elements" | "activities" | "gates" | "power" | "services" | "surroundings" | "licensing"
  | "officials" | "files" | "notes" | "summary"
  // the storage form
  | "site" | "client" | "system"
  // the business-licence form
  | "business" | "owner" | "areas";

export const CATEGORY_TITLE: Record<Category, string> = {
  general: "פרטים כלליים", time: "מועד ושעות", crowd: "קהל", elements: "מתקנים ואלמנטים", activities: "פעילויות ואלכוהול",
  gates: "כניסות, יציאות ומושבים", power: "חשמל ותאורה", services: "שירותים והגעה", surroundings: "השטח וסביבתו", licensing: "רישוי ותקנים",
  officials: "בעלי תפקידים", files: "קבצים והוראות", notes: "הערות", summary: "סיכום",
  site: "האתר", client: "הלקוח", system: "המערכת וברז הכיבוי",
  business: "פרטי העסק", owner: "בעל העסק", areas: "טבלת שטחים",
};

export type StepId =
  | "general" | "program" | "services" | "site_visit" | "dates" | "hours" | "audience" | "entry" | "facilities" | `el:${FacilityType}` | `el:${FacilityType}#${string}`
  | "activities" | "gates" | "power" | "surroundings" | "licensing" | "standards" | `party:${PartyRole}` | "party_other" | "base" | "instructions"
  | "placements" | "docs" | "notes" | "summary"
  | "st_site" | "st_client" | "st_system" | "st_hydrant"
  | "bl_business" | "bl_address" | "bl_data" | "bl_owner" | "bl_areas";

export interface Step { id: StepId; cat: Category; title: string }

const S = (id: StepId, cat: Category, title: string): Step => ({ id, cat, title });

/** The screens of this project, in order, from its current answers. */
export function wizardSteps(d: EventDetails, attendance: number | null): Step[] {
  if (d.form === "storage") return storageSteps();
  if (d.form === "business") return businessSteps();
  const plan = wantsPlan(d);
  const binder = wantsBinder(d);
  const s: Step[] = [
    S("general", "general", "שם ומיקום"),
    // The base plan right after the place (owner, 18.12.2026): every question after it can mark its element on it.
    S("base", "files", "תוכנית בסיס"),
    ...(binder ? [S("program", "general", "תוכנית האירוע")] : []),
    S("dates", "time", "מועד"),
    S("hours", "time", "שעות"),
    S("audience", "crowd", "כמות ואופי הקהל"),
    S("entry", "crowd", "כניסה וכרטיסים"),
    S("facilities", "elements", "מה יהיה באירוע"),
  ];
  const ticked = Array.isArray(d.facilities) ? d.facilities : [];
  for (const f of FACILITIES) {
    if (!ticked.includes(f)) continue;
    // Several of one type (two stages): one screen each, so no screen grows past the phone.
    const rows = (d.elements ?? []).filter((e) => e.type === f);
    if (MULTI_ROW.includes(f) && rows.length > 1) rows.forEach((r, i) => s.push(S(`el:${f}#${r.id}`, "elements", `${FACILITY_LABEL[f]} ${i + 1}`)));
    else s.push(S(`el:${f}`, "elements", FACILITY_LABEL[f]));
  }
  s.push(
    S("activities", "activities", "פעילויות מיוחדות ובר"),
    S("gates", "gates", "כניסות, יציאות ומושבים"),
    S("power", "power", "גנרטורים ותאורת חירום"),
    ...(binder ? [S("services", "services", "שירותים והגעה")] : []),
    S("surroundings", "surroundings", "גדר ומה יש ליד האירוע"),
    ...(binder ? [S("site_visit", "surroundings", "ביקור בשטח")] : []),
    S("licensing", "licensing", "פריטי רישוי"),
    S("standards", "licensing", "תקנים ובדיקת המשרד"),
  );
  for (const r of neededParties(d, attendance)) s.push(S(`party:${r}`, "officials", PARTY_LABEL[r]));
  s.push(S("party_other", "officials", "תפקידים נוספים"));
  if (plan) s.push(S("instructions", "files", "הוראות שרטוט"), S("placements", "files", "מיקומים בתוכנית"));
  if (binder) s.push(S("docs", "files", "מסמכים לאוגדן"));
  s.push(S("notes", "notes", "מלל חופשי"), S("summary", "summary", "סיכום לפני שליחה"));
  return s;
}

/**
 * The storage form (owner, 9.12.2026): the site, the client, the system and its hydrant, then
 * the base plan, the drawing instructions, a free note and the summary. Always the same screens.
 */
export function storageSteps(): Step[] {
  return [
    S("st_site", "site", "שם ומיקום"),
    S("base", "files", "תוכנית בסיס"),
    S("st_client", "client", "פרטי הלקוח"),
    S("st_system", "system", "המערכת"),
    S("st_hydrant", "system", "ברז כיבוי 3\""),
    S("instructions", "files", "הוראות שרטוט"),
    S("notes", "notes", "מלל חופשי"),
    S("summary", "summary", "סיכום לפני שליחה"),
  ];
}

/**
 * The business-licence form (owner, 15.12.2026): the site, the client, the business, its safety
 * systems, then the base plan, the drawing instructions, a free note and the summary.
 */
export function businessSteps(): Step[] {
  return [
    S("bl_business", "business", "פרטי העסק"),
    S("bl_address", "business", "כתובת העסק"),
    S("base", "files", "תוכנית בסיס"),
    S("bl_data", "business", "נתונים לרשיון"),
    S("bl_owner", "owner", "בעל העסק"),
    S("bl_areas", "areas", "טבלת שטחים"),
    S("instructions", "files", "הוראות שרטוט"),
    S("notes", "notes", "מלל חופשי"),
    S("summary", "summary", "סיכום לפני שליחה"),
  ];
}

/** The categories in order, each once, for the progress line. */
export function categoriesOf(steps: Step[]): Category[] {
  return steps.reduce<Category[]>((a, x) => (a.includes(x.cat) ? a : [...a, x.cat]), []);
}

/** Where to go when the step asked for is gone (a facility untick): the next one that still exists, by the old order. */
export function nearestStep(steps: Step[], oldSteps: Step[], id: string): StepId {
  if (steps.some((x) => x.id === id)) return id as StepId;
  // One element of a type became several (or the other way round): stay with that type.
  if (id.startsWith("el:")) {
    const type = id.slice(3).split("#")[0];
    const same = steps.filter((x) => x.id === `el:${type}` || x.id.startsWith(`el:${type}#`));
    if (same.length) return (id.includes("#") ? same[0] : same[same.length - 1]).id;
  }
  const i = oldSteps.findIndex((x) => x.id === id);
  for (const x of oldSteps.slice(Math.max(i, 0))) if (steps.some((y) => y.id === x.id)) return x.id;
  return steps[0].id;
}

// ── How complete a screen is ─────────────────────────────────

export type StepState = "done" | "partial" | "empty" | "optional";

export interface Status { state: StepState; unknown: number }

interface Base { title: string; site_address: string | null; event_date: string | null; expected_attendance: number | null; notes: string | null }

interface Extra {
  parties?: { role: PartyRole; name: string | null; name_unknown: boolean; same_as_producer: boolean }[];
  files?: Pick<ProjectFile, "role">[];
}

type Answer = "yes" | "unknown" | "no";

const ans = (v: unknown): Answer =>
  v === UNKNOWN ? "unknown" : v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0) ? "no" : "yes";

function fold(list: Answer[]): Status {
  const unknown = list.filter((x) => x === "unknown").length;
  if (list.length === 0) return { state: "done", unknown: 0 };
  if (list.every((x) => x !== "no")) return { state: "done", unknown };
  if (list.every((x) => x === "no")) return { state: "empty", unknown };
  return { state: "partial", unknown };
}

/** The answers a screen asks for (the required ones and those the office needs), and how many are given. */
export function stepStatus(id: StepId, d: EventDetails, b: Base, x: Extra = {}): Status {
  const binder = wantsBinder(d);
  const plan = wantsPlan(d);
  switch (id) {
    case "general": return fold([ans(b.title.trim()), ans(b.site_address)]);
    case "st_site": return fold([ans(b.title.trim()), ans(b.site_address), ans(d.gush), ans(d.helka)]);
    case "st_client": return fold([ans(d.client_name), ans(d.client_number), ans(d.client_address)]);
    case "st_system": return fold([ans(d.units), ans(d.kwh_per_unit), ans(d.location)]);
    case "st_hydrant": return fold([ans(d.hydrant)]);
    case "bl_business": return fold([ans(b.title.trim()), ans(d.business_kind), ans(d.licence_file_no), ans(d.gush), ans(d.helka)]);
    case "bl_address": return fold([ans(b.site_address), ans(d.floor_in_building), ans(d.building_floors)]);
    case "bl_data": return fold([ans(d.area_m2), ans(d.occupancy), ans(d.employees)]);
    case "bl_owner": return fold([ans(d.owner_name), ans(d.client_number), ans(d.owner_phone)]);
    case "bl_areas": return fold([ans(d.areas)]);
    case "dates": {
      const m = d.date_mode === "date" || !d.date_mode ? "single" : d.date_mode;
      if (m === "multi_year") return fold([]);
      if (m === "range") return fold([ans(b.event_date), ans(d.date_to)]);
      if (m === "multi") return fold([ans((d.dates ?? []).filter(Boolean))]);
      return fold([ans(b.event_date)]);
    }
    case "hours": {
      const h = d.hours === UNKNOWN ? "unknown" : d.hours?.from && d.hours?.to ? "yes" : "no";
      return fold([h as Answer, ans(d.day_night), ...(binder ? [ans(d.gate_open)] : [])]);
    }
    case "audience": return fold([ans(b.expected_attendance), ...(binder ? [ans(d.audience_profile)] : [])]);
    case "entry": return fold([
      ans(d.entry), ...(d.entry === "tickets" ? [ans(d.onsite_sales)] : []), ...(binder ? [ans(d.shows_per_day)] : []),
    ]);
    case "facilities": return fold([ans(d.facilities)]);
    case "activities": return fold([
      ans(d.activities), ans(d.bar), ...(d.bar === "yes" ? [ans(d.bars)] : []), ...(asksCash(d) ? [ans(d.cash_50k)] : []),
    ]);
    case "gates": return fold([
      ans(d.entrances), ans(d.exits), ans(d.seats),
      ...(d.seats === "yes" ? [ans(d.seats_count), ans(d.seat_type), ans(d.seat_fixed)] : []),
    ]);
    case "program": return d.program ? fold([]) : { state: "optional", unknown: 0 };
    case "services": {
      const t = d.toilets === UNKNOWN ? "unknown" : d.toilets?.count !== undefined ? ans(d.toilets.count) : "no";
      return fold([t as Answer, ans(d.transport)]);
    }
    case "site_visit": return fold([
      ans(d.site_visit?.visited), ...(d.site_visit?.visited === "yes" ? [ans(d.site_visit.date)] : []),
    ]);
    case "power": {
      const n = typeof d.generators === "number" ? d.generators : 0;
      const marked = plan ? Array.from({ length: n }, (_, i) => ans(d.generators_marked?.[i])) : [];
      return fold([ans(d.generators), ans(d.emergency_lighting), ...marked]);
    }
    case "surroundings": return fold([ans(d.fence), ans(d.surroundings)]);
    case "licensing": return fold([ans(d.licensing)]);
    case "standards": return fold([ans(d.standards)]);
    case "placements": return fold([
      ans(d.place_hapak), ans(d.place_aran), ans(d.place_ev_staging), ans(d.place_info_point), ans(d.place_crowd_buffer),
    ]);
    case "base": return x.files?.some((f) => f.role === "base" || f.role === "aerial") ? fold([]) : { state: "optional", unknown: 0 };
    case "instructions":
      return x.files?.some((f) => ["marking", "site_photo", "markup_png"].includes(f.role)) || d.instructions_text
        ? fold([]) : { state: "optional", unknown: 0 };
    case "docs": return x.files?.some((f) => f.role === "authority_doc" || f.role === "exhibit") ? fold([]) : { state: "optional", unknown: 0 };
    case "notes": return b.notes ? fold([]) : { state: "optional", unknown: 0 };
    case "party_other": return { state: "optional", unknown: 0 };
    case "summary": return fold([]);
    default: break;
  }
  if (id.startsWith("el:")) {
    const [t, rowId] = id.slice(3).split("#") as [FacilityType, string | undefined];
    const rows = (d.elements ?? []).filter((e) => e.type === t && (!rowId || e.id === rowId));
    const list: Answer[] = [];
    for (const r of rows) {
      if (DIMENSIONED.includes(t)) list.push(ans(r.length), ans(r.width), ans(r.height));
      if (COUNTED.includes(t) || t === "food" || t === "tribune") list.push(ans(r.qty));
      if (t === "tribune") list.push(ans(r.seats), ans(r.foreign));
      if (t === "food") list.push(ans(r.gas));
      if (t === "exhibit" || t === "other") list.push(ans(r.desc));
    }
    return fold(list);
  }
  if (id.startsWith("party:")) {
    const role = id.slice(6) as PartyRole;
    const p = x.parties?.find((y) => y.role === role);
    if (!p) return { state: "empty", unknown: 0 };
    if (p.same_as_producer || p.name) return fold([]);
    return p.name_unknown ? { state: "done", unknown: 1 } : { state: "empty", unknown: 0 };
  }
  return fold([]);
}

/** A category is done when all its screens are done or optional. */
export function categoryStatus(cat: Category, steps: Step[], d: EventDetails, b: Base, x: Extra = {}): Status {
  const list = steps.filter((s) => s.cat === cat && s.id !== "summary").map((s) => stepStatus(s.id, d, b, x));
  const real = list.filter((s) => s.state !== "optional");
  const unknown = list.reduce((n, s) => n + s.unknown, 0);
  if (real.length === 0) return { state: list.length ? "optional" : "done", unknown };
  if (real.every((s) => s.state === "done")) return { state: "done", unknown };
  if (real.every((s) => s.state === "empty")) return { state: "empty", unknown };
  return { state: "partial", unknown };
}

/** The first wizard screen of a category of the project page's summary. */
export const STEP_OF_SECTION: Record<string, StepId> = {
  products: "general", event: "general", licensing: "licensing", elements: "facilities", activities: "activities",
  crowd: "gates", power: "power", services: "services", site_visit: "site_visit", surroundings: "surroundings", plan: "placements", notes: "notes", officials: "party_other",
};

/** The elements a screen asks about, to mark on the base plan from that screen (owner, 18.12.2026). */
export function markKindsOf(id: StepId): string[] {
  if (id.startsWith("el:")) return [id.slice(3).split("#")[0]];
  const map: Partial<Record<StepId, string[]>> = {
    gates: ["entrance", "exit", "vehicle_gate"],
    power: ["generator"],
    surroundings: ["contour", "hydrant"],
    placements: ["hapak", "aran", "ev_staging", "info_point", "crowd_buffer"],
    st_system: ["unit", "fire_wall", "building"],
    st_hydrant: ["hydrant"],
    bl_data: ["building", "exit"],
    bl_areas: ["room"],
  };
  return map[id] ?? [];
}

export const wizardUrl = (projectId: string, step?: StepId, from?: "page" | "summary") =>
  `/projects/${projectId}/form${step ? `?step=${encodeURIComponent(step)}${from ? `&from=${from}` : ""}` : ""}`;

const stepKey = (projectId: string) => `shemer-event-wizard-${projectId}`;

/** The screen last seen on this phone, to return to it. */
export function savedStep(projectId: string): string | null {
  try { return localStorage.getItem(stepKey(projectId)); } catch { return null; }
}

export function saveStep(projectId: string, id: StepId): void {
  try { localStorage.setItem(stepKey(projectId), id); } catch { /* full: the wizard starts at the top */ }
}
