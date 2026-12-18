/**
 * The event opening form (form 2, owner 7.12.2026): what each field offers, when it shows,
 * and the few things the form derives. Pure functions, so they are tested on their own.
 *
 * Three states for every answer: absent = "not entered yet", "unknown" = an explicit "לא ידוע",
 * and the answer itself. Nothing is assumed: no default "no", no default 0, no licensing item
 * or standard applied before the owner checks it (owner, round 3).
 */
import type { EventDetails, EventElement, FacilityType, PartyRole } from "./api";

export const UNKNOWN = "unknown" as const;

export const ELEMENT_PREFIX: Record<FacilityType, string> = {
  stage: "ST", layer: "LY", podium: "PD", led: "LED", tribune: "TR", booths: "BT", food: "FD",
  game_booths: "GB", rides: "RD", luna: "LP", inflatables: "INF", exhibit: "EXH", sound: "SND", artists: "ART", other: "OTH",
};

export const FACILITY_LABEL: Record<FacilityType, string> = {
  stage: "במה", layer: "בינוי לייר", podium: "פודיום", led: "מסך LED", tribune: "טריבונה",
  booths: "דוכנים", food: "דוכני מזון", game_booths: "דוכני משחק", rides: "מתקני משחק", luna: "לונה פארק",
  inflatables: "מתנפחים", exhibit: "מיצגים", sound: "עמדת סאונד והפקה", artists: "מתחם אמנים / VIP", other: "אחר",
};

/** The order the facilities are offered in. */
export const FACILITIES: FacilityType[] = [
  "stage", "layer", "podium", "led", "tribune", "booths", "food", "game_booths", "rides", "luna", "inflatables",
  "exhibit", "sound", "artists", "other",
];

/** Elements with dimensions (rows of length, width, height). */
export const DIMENSIONED: FacilityType[] = ["stage", "layer", "podium", "led"];
/** Elements counted only. */
export const COUNTED: FacilityType[] = ["booths", "game_booths", "rides", "luna", "inflatables"];
/** Engineering elements: a structural engineer is needed (binder). */
export const ENGINEERING: FacilityType[] = ["stage", "layer", "podium", "led", "tribune"];
/** Facilities with several rows of the same type ("+ הוסף עוד"). */
export const MULTI_ROW: FacilityType[] = ["stage", "layer", "podium", "led", "exhibit"];

export const ACTIVITY_LABEL = {
  fireworks: "זיקוקים", laser: "לייזר", open_fire: "אש גלויה", smoke: "עשן", drones: "רחפנים", none: "אין",
} as const;

export const SURROUNDINGS_LABEL = {
  water: "מים / בריכה", hazmat: "חומרים מסוכנים עד 50 מ'", emergency_station: "תחנת חירום שאסור לחסום",
  heritage: "עתיקות / גן לאומי / שמורה", none: "אין",
} as const;

export const AUDIENCE_LABEL = { families: "משפחות וילדים", youth: "נוער", adults: "מבוגרים", mixed: "מעורב" } as const;

/** Licensing items offered (the documents in the topic's _LIBRARY\regulations). Never pre-selected. */
export const LICENSING: { code: string; label: string }[] = [
  { code: "7.7ה", label: "7.7ה אירוע תחת כיפת השמיים" },
  { code: "7.7ז", label: "7.7ז יריד או תערוכה בשטח פתוח" },
  { code: "7.7י", label: "7.7י יריד מזון" },
  { code: "4.8", label: "4.8 משקאות משכרים" },
  { code: "7.10א", label: "7.10א מתקני שעשועים בשטח פתוח" },
  { code: "7.10ב", label: "7.10ב לונה פארק" },
  { code: "7.7ט", label: "7.7ט מופע עם בעלי חיים" },
  { code: "7.7ג", label: "7.7ג קרקס" },
  { code: "other", label: "אחר" },
];
export const STANDARDS: { code: string; label: string }[] = [{ code: "5688", label: 'ת"י 5688' }];

export const PARTY_LABEL: Record<PartyRole, string> = {
  producer: "מפיק", licensee: "מבקש הרישיון", event_manager: "מנהל האירוע", security_manager: 'מנהל אבטחה (מנב"ט)',
  structural_engineer: "מהנדס קונסטרוקציה", electrical_inspector: "בודק חשמל", generator_operator: "מפעיל גנרטור",
  gas_technician: "טכנאי גז", pyro_laser: "אחראי זיקוקים / לייזר", medical: "גורם רפואי (מד\"א / חברה)", consultant: "בעל המקצוע (יועץ הבטיחות)", other: "תפקיד נוסף",
};

export const isV2 = (d: EventDetails | null | undefined): boolean => d?.form === 2;
export const wantsPlan = (d: EventDetails): boolean => !!d.products?.plan;
export const wantsBinder = (d: EventDetails): boolean => !!d.products?.binder;

const arr = <T,>(v: T[] | "unknown" | undefined): T[] => (Array.isArray(v) ? v : []);
export const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The next free id of a type: ST-1, ST-2… An id once given is never reused while it is in the list. */
export function nextElementId(elements: EventElement[], type: FacilityType): string {
  const prefix = ELEMENT_PREFIX[type];
  const used = new Set(elements.filter((e) => e.type === type).map((e) => Number(e.id.split("-")[1])));
  let n = 1;
  while (used.has(n)) n += 1;
  return `${prefix}-${n}`;
}

/** Turning a facility on adds its first row; turning it off removes its rows. "none" stands alone. */
export function toggleFacility(d: EventDetails, f: FacilityType | "none", on: boolean): EventDetails {
  const elements = [...(d.elements ?? [])];
  if (f === "none") {
    return on ? { ...d, facilities: ["none"], elements: [] } : { ...d, facilities: undefined };
  }
  const list = arr(d.facilities).filter((x) => x !== "none" && x !== f);
  if (on) {
    list.push(f);
    if (!elements.some((e) => e.type === f)) elements.push({ id: nextElementId(elements, f), type: f });
  }
  const kept = on ? elements : elements.filter((e) => e.type !== f);
  const order = (x: FacilityType | "none") => FACILITIES.indexOf(x as FacilityType);
  return { ...d, facilities: list.length ? list.sort((a, b) => order(a) - order(b)) : undefined, elements: kept.length ? kept : undefined };
}

/** Day / night from the hours: suggested, the worker may change it. Null when the hours are not both known. */
export function dayNightOf(from?: string, to?: string): "day" | "night" | "both" | null {
  const m = (s?: string) => (s && /^\d{2}:\d{2}$/.test(s) ? Number(s.slice(0, 2)) * 60 + Number(s.slice(3)) : null);
  const a = m(from);
  const b = m(to);
  if (a === null || b === null) return null;
  const DUSK = 18 * 60;
  const DAWN = 6 * 60;
  const isNight = (t: number) => t >= DUSK || t < DAWN;
  const crosses = b <= a; // over midnight
  if (!crosses && !isNight(a) && !isNight(b) && b <= DUSK) return "day";
  if (isNight(a) && (isNight(b) || crosses)) return "night";
  return "both";
}

/**
 * Licensing items the facilities point to: SUGGESTED only, never applied.
 * The owner confirms the list (licensing_confirmed); 7.7ה is suggested from 500 people.
 */
export function suggestedLicensing(d: EventDetails, attendance: number | null): string[] {
  const f = arr(d.facilities);
  const s: string[] = [];
  if ((attendance ?? 0) >= 500) s.push("7.7ה");
  if (f.includes("food")) s.push("7.7י");
  if (d.bar === "yes") s.push("4.8");
  if (f.includes("rides") || f.includes("inflatables")) s.push("7.10א");
  if (f.includes("luna")) s.push("7.10ב");
  return s;
}

/** Required exits: one mandatory rule, no second formula and no choice (owner, 18.12.2026). 2 up to 1,000 people,
 *  then one more for each further 1,000 or part of it: 3,000 people = at least 4 exits. */
export function exitsRequired(attendance: number | null | undefined): number | null {
  if (!attendance || attendance <= 0) return null;
  if (attendance <= 1000) return 2;
  return Math.ceil(attendance / 1000) + 1;
}

/** Planned exits fewer than the mandatory number, or null when that cannot be told yet. */
export function exitsShort(attendance: number | null | undefined, planned: unknown): { planned: number; required: number } | null {
  const required = exitsRequired(attendance);
  if (required === null || typeof planned !== "number" || planned >= required) return null;
  return { planned, required };
}

/** The officials a binder needs for this event (the database checks the same at the final approval). */
export function neededParties(d: EventDetails, attendance: number | null): PartyRole[] {
  const roles: PartyRole[] = ["producer"];
  if (!wantsBinder(d)) return roles;
  roles.push("licensee", "event_manager");
  if ((attendance ?? 0) >= 1000) roles.push("security_manager");
  const els = d.elements ?? [];
  if (els.some((e) => ENGINEERING.includes(e.type))) roles.push("structural_engineer");
  roles.push("electrical_inspector");
  if ((num(d.generators) ?? 0) > 0) roles.push("generator_operator");
  const acts = arr(d.activities);
  if (els.some((e) => e.type === "food" && e.gas === "yes") || acts.includes("open_fire")) roles.push("gas_technician");
  if (acts.includes("fireworks") || acts.includes("laser")) roles.push("pyro_laser");
  roles.push("medical");
  return roles;
}

/** Keeps generators_marked as long as the number of generators (plan only). */
export function withGenerators(d: EventDetails, n: number | "unknown" | undefined): EventDetails {
  const out: EventDetails = { ...d, generators: n };
  const k = typeof n === "number" ? n : 0;
  if (k > 0 && wantsPlan(d)) {
    const marked = [...(d.generators_marked ?? [])].slice(0, k);
    out.generators_marked = marked;
  } else {
    delete out.generators_marked;
  }
  return out;
}

/**
 * What is sent: only what was answered, in the shape the database accepts. Fields of a
 * product that is not chosen are dropped, so a stale answer never travels.
 */
/** Cash takings are asked (binder) only when something is sold on site: a bar, tickets at the gate, stalls. */
export function asksCash(d: EventDetails): boolean {
  const f = Array.isArray(d.facilities) ? d.facilities : [];
  return wantsBinder(d) && (d.bar === "yes" || d.onsite_sales === "yes" || f.includes("food") || f.includes("booths"));
}

export const TRANSPORT_LABEL = { parking: "חניון", public: "תחבורה ציבורית", shuttles: "הסעות", none: "אין הסדר" } as const;
export const FENCE_LABEL = { fixed: "גדר קבועה של המקום", temporary: "גדר ניידת", both: "קבועה וניידת", none: "אין גדר" } as const;

export function cleanV2(d: EventDetails): EventDetails {
  const out: EventDetails = { ...d, form: 2 };
  const binder = wantsBinder(d);
  if (!binder) {
    delete out.gate_open; delete out.audience_profile; delete out.shows_per_day;
    delete out.venue_desc; delete out.program; delete out.toilets; delete out.transport; delete out.site_visit;
  }
  if (!asksCash(out)) delete out.cash_50k;
  if (out.bar !== "yes") delete out.bars;
  if (out.seats !== "yes") delete out.seat_fixed;
  if (out.site_visit) {
    const v = { ...out.site_visit };
    if (v.visited !== "yes") delete v.date;
    if (!v.date) delete v.date;
    if (!v.notes?.trim()) delete v.notes;
    if (!v.visited && !v.notes) delete out.site_visit; else out.site_visit = v;
  }
  if (out.toilets && out.toilets !== "unknown" && out.toilets.count === undefined && out.toilets.accessible === undefined) delete out.toilets;
  if (out.entry !== "tickets") delete out.onsite_sales;
  if (out.seats !== "yes") { delete out.seats_count; delete out.seat_type; }
  if (!wantsPlan(d) || !(typeof out.generators === "number" && out.generators > 0)) delete out.generators_marked;
  // generators_marked may hold empty slots while the worker answers. Only the answered run from the
  // first generator is sent, so an answer never moves to another generator.
  if (out.generators_marked) {
    const run: ("yes" | "no")[] = [];
    for (const x of out.generators_marked) { if (x === "yes" || x === "no") run.push(x); else break; }
    out.generators_marked = run;
  }
  if (out.hours && out.hours !== "unknown") {
    const h = { ...out.hours };
    if (!h.from) delete h.from;
    if (!h.to) delete h.to;
    if (!h.from && !h.to) delete out.hours; else out.hours = h;
  }
  if (out.gate_open === "") delete out.gate_open;
  if (out.date_mode !== "range") delete out.date_to;
  if (out.date_mode !== "multi") delete out.dates;
  if (!(out.licensing as string[] | undefined)?.includes?.("other")) delete out.licensing_other;
  for (const k of ["uses", "instructions_text", "licensing_other", "venue_desc", "program"] as const) {
    const v = out[k];
    if (typeof v === "string" && !v.trim()) delete out[k];
  }
  if (out.elements) {
    out.elements = out.elements.map((e) => {
      const c: EventElement = { ...e };
      for (const k of Object.keys(c) as (keyof EventElement)[]) {
        const v = c[k];
        if (v === undefined || v === null || v === "") delete c[k];
      }
      return c;
    });
    if (out.elements.length === 0) delete out.elements;
  }
  for (const k of Object.keys(out) as (keyof EventDetails)[]) {
    const v = out[k];
    if (v === undefined || v === null || (Array.isArray(v) && v.length === 0 && k !== "standards")) delete out[k];
  }
  return out;
}

/** The first date of a project (the project's event_date column): the single date, the start, or the earliest. */
export function firstDate(d: EventDetails, single: string | null): string | null {
  if (d.date_mode === "multi_year") return null;
  if (d.date_mode === "multi") return [...(d.dates ?? [])].sort()[0] ?? null;
  return single;
}
