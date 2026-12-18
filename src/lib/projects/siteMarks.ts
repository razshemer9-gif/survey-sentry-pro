/**
 * The site map (owner, 18.12.2026): in the field, or while filling the project, the worker opens a govmap aerial photo
 * of the place and marks on it what the drawing needs: the event's contour, the storage system, the hydrant, the stage,
 * the gates. Each mark keeps its true ITM coordinates, so the office PC draws it on the same metre in AutoCAD.
 *
 * While marking, the app checks what it can by itself (live): areas, distances, the company's own rules for that kind
 * of plan, and what is still missing. It never invents: a number it cannot measure stays "לא ידוע", and every rule
 * here is a rule the owner gave (SHEMER CAD `<topic>/_SYSTEM/references/rules.md`, dated).
 *
 * One project type = its own list of marks and its own checks. Nothing is taken from another type.
 */
import { area, diagonal, distToShape, length, type Itm, type LatLon, type Px } from "./geo";

export type Shape = "point" | "line" | "ring";

export interface MarkKind {
  id: string;
  label: string;
  shape: Shape;
  /** Drawn colour on the photo. */
  color: string;
  /** Needed before the plan can be drawn. */
  required?: boolean;
  /** Only one of this kind. */
  single?: boolean;
  /** A yes/no the worker can tick on this mark (e.g. a double hydrant). */
  flag?: { key: string; label: string };
  hint?: string;
}

export interface Mark {
  id: string;
  kind: string;
  /** Pixels in the stitched photo. */
  px: Px[];
  /** Free text the worker typed (a width, a size, "שער 3"). */
  text?: string;
  flags?: Record<string, boolean>;
}

const RED = "#e11d48", BLUE = "#2563eb", GREEN = "#16a34a", ORANGE = "#ea580c", PURPLE = "#9333ea", CYAN = "#0891b2",
  YELLOW = "#ca8a04", GREY = "#475569";

const NOTE: MarkKind = { id: "note", label: "הערה במקום", shape: "point", color: GREY, hint: "נקודה עם מלל חופשי" };

/** The marks of each project type (type_code). */
export const KINDS: Record<string, MarkKind[]> = {
  mass_event: [
    { id: "contour", label: "קונטור האירוע / גדר", shape: "ring", color: RED, required: true, single: true, hint: "הקיפו את כל שטח האירוע" },
    { id: "stage", label: "במה", shape: "ring", color: PURPLE, hint: "4 פינות הבמה" },
    { id: "layer", label: "בינוי לייר", shape: "ring", color: PURPLE },
    { id: "podium", label: "פודיום", shape: "ring", color: PURPLE },
    { id: "led", label: "מסך LED", shape: "line", color: PURPLE, hint: "קו לאורך המסך" },
    { id: "tribune", label: "טריבונה", shape: "ring", color: PURPLE },
    { id: "structure", label: "דוכן / מבנה", shape: "ring", color: YELLOW, hint: "יורד מהשטח נטו" },
    { id: "booths", label: "דוכנים", shape: "point", color: YELLOW },
    { id: "food", label: "דוכני מזון", shape: "point", color: YELLOW },
    { id: "game_booths", label: "דוכני משחק", shape: "point", color: YELLOW },
    { id: "rides", label: "מתקני משחק", shape: "point", color: YELLOW },
    { id: "luna", label: "לונה פארק", shape: "ring", color: YELLOW },
    { id: "inflatables", label: "מתנפחים", shape: "point", color: YELLOW },
    { id: "exhibit", label: "מיצג", shape: "point", color: YELLOW },
    { id: "sound", label: "עמדת סאונד והפקה", shape: "point", color: GREY },
    { id: "artists", label: "מתחם אמנים / VIP", shape: "ring", color: GREY },
    { id: "other", label: "אלמנט אחר", shape: "point", color: GREY },
    { id: "entrance", label: "כניסה", shape: "point", color: BLUE },
    { id: "exit", label: "יציאת חירום", shape: "point", color: GREEN, required: true },
    { id: "vehicle_gate", label: "שער רכב חירום", shape: "point", color: ORANGE },
    { id: "hydrant", label: "ברז כיבוי", shape: "point", color: CYAN, hint: "כתבו את הקוטר במלל" },
    { id: "aran", label: "אר\"ן", shape: "point", color: RED },
    { id: "hapak", label: "חפ\"ק", shape: "point", color: RED },
    { id: "ev_staging", label: "היערכות רכב חירום (6×12)", shape: "ring", color: ORANGE },
    { id: "info_point", label: "עמדת מידע וילדים אובדים", shape: "point", color: BLUE },
    { id: "crowd_buffer", label: "שטח ויסות קהל", shape: "ring", color: BLUE },
    { id: "generator", label: "גנרטור", shape: "point", color: GREY },
    { id: "route", label: "דרך לרכב חירום", shape: "line", color: ORANGE },
    NOTE,
  ],
  storage: [
    { id: "unit", label: "מערכת האגירה", shape: "ring", color: BLUE, required: true, hint: "פינות היחידה (או כל יחידה בנפרד)" },
    { id: "hydrant", label: "ברז 3\"", shape: "point", color: CYAN, required: true, flag: { key: "double", label: "ברז כפול 2*3\"" } },
    { id: "fire_cabinet", label: "ארון כיבוי", shape: "point", color: RED },
    { id: "fire_wall", label: "קיר אש", shape: "line", color: ORANGE },
    { id: "building", label: "מבנה / אלמנט סמוך", shape: "ring", color: YELLOW, hint: "לבדיקת 3 מ' פנויים" },
    { id: "route", label: "מסלול לברז / גישה", shape: "line", color: GREEN },
    NOTE,
  ],
  business_license: [
    { id: "building", label: "קונטור העסק", shape: "ring", color: RED, required: true, single: true },
    { id: "room", label: "חלל / חדר", shape: "ring", color: PURPLE, hint: "כתבו את השימוש במלל" },
    { id: "exit", label: "יציאה", shape: "point", color: GREEN, required: true, hint: "כתבו את הרוחב במלל" },
    { id: "hydrant", label: "ברז 3\"", shape: "point", color: CYAN },
    { id: "fire_cabinet", label: "ארון כיבוי", shape: "point", color: RED },
    { id: "staging", label: "רחבת היערכות לכבאות", shape: "ring", color: ORANGE },
    NOTE,
  ],
  site_org: [
    { id: "fence", label: "גדר אתר", shape: "line", color: RED, required: true },
    { id: "gate", label: "שער", shape: "point", color: GREEN, required: true },
    { id: "staging", label: "משטח היערכות (מנוף / משאית / משאבה)", shape: "ring", color: ORANGE, hint: "כתבו למה במלל" },
    { id: "container", label: "מכולה / מבנה", shape: "ring", color: YELLOW },
    { id: "fire_cabinet", label: "ארון כיבוי", shape: "point", color: RED },
    { id: "route", label: "דרך לרכב חירום", shape: "line", color: BLUE },
    NOTE,
  ],
};

/** Unknown type: the general marks only (nothing borrowed from another type's rules). */
const GENERAL: MarkKind[] = [
  { id: "area", label: "תחום", shape: "ring", color: RED },
  { id: "point", label: "נקודה", shape: "point", color: BLUE },
  { id: "line", label: "קו", shape: "line", color: GREEN },
  NOTE,
];

export const kindsOf = (typeCode: string): MarkKind[] => KINDS[typeCode] ?? GENERAL;

export const minPoints = (s: Shape) => (s === "point" ? 1 : s === "line" ? 2 : 3);

/** Turns photo pixels into ITM metres (the photo's frame). */
export type ToItm = (p: Px) => Itm;
/** null: a plan the worker uploaded, with no ground scale: nothing is measured in metres. */
export type MaybeItm = ToItm | null;

export interface Check {
  level: "ok" | "warn" | "stop" | "info";
  text: string;
}

export interface ProjectFacts {
  /** Expected audience (events). */
  attendance?: number | null;
  /** Total kWh (storage), when known. */
  totalKwh?: number | null;
}

const fmt = (n: number, d = 1) => n.toLocaleString("he-IL", { minimumFractionDigits: d, maximumFractionDigits: d });

export interface Measure { area?: number; length?: number }

export function measure(m: Mark, kind: MarkKind | undefined, toItm: MaybeItm): Measure {
  if (!kind || !toItm) return {};
  const itm = m.px.map(toItm);
  if (kind.shape === "ring" && itm.length >= 3) return { area: area(itm), length: length([...itm, itm[0]]) };
  if (kind.shape === "line" && itm.length >= 2) return { length: length(itm) };
  return {};
}

const complete = (m: Mark, k: MarkKind | undefined) => !!k && m.px.length >= minPoints(k.shape);

/**
 * The live checks. Each line says what was measured or what is missing, in plain Hebrew; "stop" is a company rule that
 * is broken, "warn" something to look at, "info" a measurement.
 */
export function checks(typeCode: string, marks: Mark[], itm: MaybeItm, facts: ProjectFacts = {}): Check[] {
  const scaled = !!itm;
  const toItm: ToItm = itm ?? (() => ({ E: 0, N: 0 }));
  const kinds = kindsOf(typeCode);
  const byId = new Map(kinds.map((k) => [k.id, k]));
  const done = marks.filter((m) => complete(m, byId.get(m.kind)));
  const of = (id: string) => done.filter((m) => m.kind === id);
  const out: Check[] = [];

  for (const k of kinds) if (k.required && of(k.id).length === 0) out.push({ level: "warn", text: `חסר: ${k.label}` });
  if (!scaled) out.push({ level: "info", text: "תוכנית בלי קנה מידה: שטחים ומרחקים לא נמדדים כאן, המשרד ימדוד" });

  if (typeCode === "mass_event") {
    const contour = of("contour")[0];
    if (contour && scaled) {
      const ring = contour.px.map(toItm);
      const gross = area(ring);
      const minus = [...of("stage"), ...of("structure")].reduce((s, m) => s + area(m.px.map(toItm)), 0);
      out.push({ level: "info", text: `שטח ברוטו (לפי הסימון): ${fmt(gross)} מ"ר` });
      if (minus > 0) out.push({ level: "info", text: `נטו בלי במה ומבנים שסומנו: ${fmt(gross - minus)} מ"ר` });
      out.push({ level: "info", text: `אלכסון A (בין שתי פינות רחוקות): ${fmt(diagonal(ring))} מ'` });
    }
    // Owner's rule 19: 2 exits up to 1,000 people, one more for each further 1,000 or part of it.
    const n = facts.attendance;
    const exits = of("exit").length;
    if (typeof n === "number" && n > 0) {
      const need = n <= 1000 ? 2 : 2 + Math.ceil((n - 1000) / 1000);
      out.push({
        level: exits >= need ? "ok" : "warn",
        text: `יציאות: סומנו ${exits}, נדרשות ${need} ל-${n.toLocaleString("he-IL")} איש`,
      });
    } else {
      out.push({ level: "warn", text: "כמות הקהל לא ידועה: אי אפשר לבדוק כמה יציאות נדרשות" });
    }
    if (scaled && of("stage").length === 0) out.push({ level: "info", text: "אין במה מסומנת: שטח הצפייה לא יחושב" });
    for (const m of of("exit")) if (!m.text?.trim()) { out.push({ level: "warn", text: "יש יציאה בלי רוחב: כתבו את רוחב הפתח במלל" }); break; }
  }

  if (typeCode === "storage") {
    const units = of("unit").map((m) => m.px.map(toItm));
    const hydrants = of("hydrant");
    if (units.length > 0 && scaled) {
      // Owner, 15.12.2026: the 3" hydrant stands 30-100 m from the system, measured to the nearest face of the nearest unit.
      for (const [i, h] of hydrants.entries()) {
        const p = toItm(h.px[0]);
        const d = Math.min(...units.map((u) => distToShape(p, u, true)));
        const name = hydrants.length > 1 ? `ברז ${i + 1}` : "הברז";
        if (d < 30) out.push({ level: "stop", text: `${name} במרחק ${fmt(d)} מ' מהמערכת: אסור מתחת ל-30 מ'` });
        else if (d > 100) out.push({ level: "stop", text: `${name} במרחק ${fmt(d)} מ' מהמערכת: מעל 100 מ'` });
        else out.push({ level: "ok", text: `${name} במרחק ${fmt(d)} מ' מהמערכת (30-100 מ')` });
      }
      // Owner, 15.12.2026: the 3 m around the system is a clear distance; check what stands inside it.
      for (const b of of("building")) {
        const ring = b.px.map(toItm);
        const d = Math.min(...units.flatMap((u) => [...u.map((p) => distToShape(p, ring, true)), ...ring.map((p) => distToShape(p, u, true))]));
        if (d < 3) out.push({ level: "warn", text: `${b.text?.trim() || "מבנה סמוך"} במרחק ${fmt(d)} מ' מהמערכת: בתוך 3 מ' הפנויים` });
      }
      for (const w of of("fire_wall")) {
        const line = w.px.map(toItm);
        const d = Math.min(...units.flatMap((u) => [...u.map((p) => distToShape(p, line, false)), ...line.map((p) => distToShape(p, u, true))]));
        // Owner, 15.12.2026: 0.90 m from a fire wall is allowed; less = stop and ask.
        if (d < 0.9) out.push({ level: "stop", text: `קיר האש במרחק ${fmt(d, 2)} מ' מהמערכת: פחות מ-0.90 מ'` });
        else out.push({ level: "info", text: `קיר האש במרחק ${fmt(d, 2)} מ' מהמערכת` });
      }
    }
    // Owner, 15.12.2026: over 600 kWh in total needs a double 3" hydrant.
    const kwh = facts.totalKwh;
    if (typeof kwh === "number") {
      if (kwh > 600) {
        const dbl = hydrants.some((h) => h.flags?.double);
        out.push({
          level: dbl ? "ok" : "warn",
          text: dbl ? `${fmt(kwh, 0)} קוט"ש: סומן ברז כפול` : `${fmt(kwh, 0)} קוט"ש (מעל 600): נדרש ברז 3" כפול. אם בשטח יש רק ברז יחיד, כתבו זאת`,
        });
      }
    } else {
      out.push({ level: "info", text: "סך הקוט\"ש לא ידוע: לא נבדק אם נדרש ברז כפול" });
    }
  }

  if (typeCode === "business_license") {
    const b = of("building")[0];
    if (b && scaled) out.push({ level: "info", text: `שטח העסק (לפי הסימון): ${fmt(area(b.px.map(toItm)))} מ"ר` });
    for (const [i, r] of (scaled ? of("room") : []).entries()) {
      out.push({ level: "info", text: `${r.text?.trim() || `חלל ${i + 1}`}: ${fmt(area(r.px.map(toItm)))} מ"ר` });
    }
    for (const m of of("exit")) if (!m.text?.trim()) { out.push({ level: "warn", text: "יש יציאה בלי רוחב: כתבו את הרוחב במלל" }); break; }
  }

  if (typeCode === "site_org") {
    const f = of("fence");
    if (f.length && scaled) out.push({ level: "info", text: `אורך הגדר שסומנה: ${fmt(f.reduce((s, m) => s + length(m.px.map(toItm)), 0))} מ'` });
    for (const s of scaled ? of("staging") : []) out.push({ level: "info", text: `${s.text?.trim() || "משטח היערכות"}: ${fmt(area(s.px.map(toItm)))} מ"ר` });
    if (of("route").length === 0) out.push({ level: "info", text: "לא סומנה דרך לרכב חירום: לחשוב על גישת רכב" });
  }

  return out;
}

/** What the office still has to ask: the open points, as questions. */
export function openQuestions(typeCode: string, marks: Mark[], toItm: MaybeItm, facts: ProjectFacts = {}): string[] {
  return checks(typeCode, marks, toItm, facts)
    .filter((c) => c.level === "warn" && (c.text.startsWith("חסר") || c.text.includes("לא ידוע") || c.text.includes("בלי רוחב")))
    .map((c) => c.text);
}

// ── the file the office reads ──

export interface PhotoFrame {
  provider: "govmap";
  layer: string;
  z: number;
  /** Top-left of the photo in global Web Mercator pixels at zoom z. */
  x0: number;
  y0: number;
  width: number;
  height: number;
  /** Ground metres per pixel at the centre. */
  mpp: number;
  centre: LatLon & Itm;
  locatedBy: "gps" | "address" | "project_address";
  gpsAccuracyM?: number | null;
  query?: string | null;
}

export const SCHEMA = "shemer-site-marks/1";

export function marksFile(args: {
  project: { id: string; code: string; type_code: string; title: string };
  frame: PhotoFrame | null;
  /** An uploaded plan (no ground frame): which file and page the pixels are on. */
  plan?: { file: string; fileId: string; page: number | null; width: number; height: number } | null;
  marks: Mark[];
  toItm: MaybeItm;
  toWgs: ((p: Px) => LatLon) | null;
  facts: ProjectFacts;
  by?: string | null;
  photoName: string;
}) {
  const kinds = kindsOf(args.project.type_code);
  const byId = new Map(kinds.map((k) => [k.id, k]));
  const r = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;
  return {
    schema: SCHEMA,
    note: args.frame
      ? "סימון שטח מהאפליקציה. קואורדינטות ITM (EPSG:2039) במטרים, לפי תצלום govmap. דיוק התצלום כ-1-3 מ'; מיקום GPS כ-5-10 מ'. מה שלא נמדד: לא ידוע."
      : "סימון מהאפליקציה על תוכנית שהועלתה, בפיקסלים של התמונה (px). אין קנה מידה: ליישר אל התוכנית במשרד. מה שלא נמדד: לא ידוע.",
    project: args.project,
    created_at: new Date().toISOString(),
    by: args.by ?? null,
    photo: args.frame ? { file: args.photoName, ...args.frame } : null,
    plan: args.plan ?? null,
    marks: args.marks.filter((m) => complete(m, byId.get(m.kind))).map((m) => {
      const k = byId.get(m.kind)!;
      const ms = measure(m, k, args.toItm);
      return {
        id: m.id,
        kind: m.kind,
        label: k.label,
        shape: k.shape,
        text: m.text?.trim() || null,
        flags: m.flags ?? {},
        itm: args.toItm ? m.px.map((p) => { const i = args.toItm!(p); return [r(i.E), r(i.N)]; }) : null,
        wgs84: args.toWgs ? m.px.map((p) => { const g = args.toWgs!(p); return [r(g.lat, 7), r(g.lon, 7)]; }) : null,
        px: m.px.map((p) => [r(p.x, 1), r(p.y, 1)]),
        area_m2: ms.area != null ? r(ms.area, 2) : null,
        length_m: ms.length != null ? r(ms.length, 2) : null,
      };
    }),
    checks: checks(args.project.type_code, args.marks, args.toItm, args.facts),
    open_questions: openQuestions(args.project.type_code, args.marks, args.toItm, args.facts),
  };
}

/** Back from a saved marks file: the ground frame (govmap only) and the marks, to go on marking where it stopped. */
export function marksFromFile(raw: unknown): { frame: PhotoFrame | null; marks: Mark[] } | null {
  const d = raw as { schema?: string; photo?: (PhotoFrame & { file?: string }) | null; marks?: { id?: string; kind?: string; text?: string | null; flags?: Record<string, boolean>; px?: number[][] }[] };
  if (!d || d.schema !== "shemer-site-marks/1" || !Array.isArray(d.marks)) return null;
  let frame: PhotoFrame | null = null;
  if (d.photo && typeof d.photo.mpp === "number") {
    const { file: _f, ...rest } = d.photo;
    frame = rest as PhotoFrame;
  }
  const marks: Mark[] = d.marks.flatMap((m) => {
    if (!m.kind || !Array.isArray(m.px) || m.px.length === 0) return [];
    return [{
      id: m.id || Math.random().toString(36).slice(2),
      kind: m.kind,
      px: m.px.map(([x, y]) => ({ x, y })),
      ...(m.text ? { text: m.text } : {}),
      ...(m.flags && Object.keys(m.flags).length ? { flags: m.flags } : {}),
    }];
  });
  return { frame, marks };
}
