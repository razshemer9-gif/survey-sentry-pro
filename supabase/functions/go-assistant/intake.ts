// The projects chat's understanding, as plain functions: what the model is
// told, the shape its answer must take, and the checks that answer goes
// through before it is sent back.
//
// No Deno, no network, no imports — the same file runs in the Edge Function
// and in the app's tests (src/lib/projects/intakeService.test.ts).
//
// The form itself is described by the app (src/lib/projects/intake.ts): its
// fields, their choices and what they hold now arrive with each message and
// are not repeated here. The app checks every value again before writing it,
// so this file's job is a clean, well-shaped answer — not the last word.

export type IntakeKind = "text" | "int" | "num" | "date" | "hours" | "choice" | "multi" | "yesno";
const KINDS: IntakeKind[] = ["text", "int", "num", "date", "hours", "choice", "multi", "yesno"];
const FORMS = ["event", "storage", "business"] as const;

export interface IntakeField {
  key: string;
  label: string;
  kind: IntakeKind;
  options?: Record<string, string>;
  unit?: string;
  hint?: string;
  /** What the form holds now, in words. */
  now?: string;
}

export interface IntakeContext {
  kind: (typeof FORMS)[number];
  fields: IntakeField[];
  elements: { type: string; label: string; size: boolean }[];
  /** YYYY-MM-DD, the phone's own day. */
  today: string;
}

const KEY = /^[a-z][a-z0-9_]{0,39}$/;
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** The form as the app described it, cut to size. Null when it is not a form at all. */
export function sanitizeIntakeContext(raw: unknown): IntakeContext | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const kind = FORMS.find((k) => k === r.kind);
  if (!kind || !Array.isArray(r.fields)) return null;
  const today = typeof r.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.today) ? r.today : "";
  if (!today) return null;

  const fields: IntakeField[] = [];
  for (const x of r.fields.slice(0, 40)) {
    if (!x || typeof x !== "object") continue;
    const f = x as Record<string, unknown>;
    const fk = KINDS.find((k) => k === f.kind);
    const label = text(f.label, 60);
    if (typeof f.key !== "string" || !KEY.test(f.key) || !fk || !label) continue;
    if (fields.some((y) => y.key === f.key)) continue;
    const out: IntakeField = { key: f.key, label, kind: fk };
    if (f.options && typeof f.options === "object" && !Array.isArray(f.options)) {
      const options: Record<string, string> = {};
      for (const [k, v] of Object.entries(f.options as Record<string, unknown>).slice(0, 12)) {
        const l = text(v, 60);
        if (KEY.test(k) && l) options[k] = l;
      }
      if (Object.keys(options).length) out.options = options;
    }
    if ((fk === "choice" || fk === "multi" || fk === "yesno") && !out.options) continue;
    const unit = text(f.unit, 12);
    const hint = text(f.hint, 80);
    const now = text(f.now, 200);
    if (unit) out.unit = unit;
    if (hint) out.hint = hint;
    if (now) out.now = now;
    fields.push(out);
  }
  if (fields.length === 0) return null;

  const elements: IntakeContext["elements"] = [];
  if (Array.isArray(r.elements)) {
    for (const x of r.elements.slice(0, 20)) {
      if (!x || typeof x !== "object") continue;
      const e = x as Record<string, unknown>;
      const label = text(e.label, 60);
      if (typeof e.type !== "string" || !KEY.test(e.type) || !label) continue;
      if (elements.some((y) => y.type === e.type)) continue;
      elements.push({ type: e.type, label, size: e.size === true });
    }
  }
  return { kind, fields, elements, today };
}

export const MAX_INTAKE_CHARS = 4000;

/** The message as typed, without control characters (new lines and tabs stay), cut to a sane length. */
export function cleanMessage(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let out = "";
  for (const ch of raw) {
    const c = ch.charCodeAt(0);
    out += c < 32 && c !== 9 && c !== 10 && c !== 13 ? " " : ch;
  }
  return out.trim().slice(0, MAX_INTAKE_CHARS);
}

const FORM_NAME: Record<IntakeContext["kind"], string> = {
  event: "a mass event (a festival, a concert, a fair) that needs a safety plan",
  storage: "an energy storage system (battery containers) that needs a fire-safety plan",
  business: "a business that needs a plan for its business licence",
};

export const INTAKE_SYSTEM_PROMPT = `You work inside the project system of a small Israeli safety-engineering office. The office draws safety plans, and every plan starts from a form: who, where, when, how many people, what stands on the site.

The people who fill that form are a field worker or the office owner, usually standing on a site with a phone. They do not get the facts in the form's order. A producer calls with the date, a photo shows the stage, the client texts the head count an hour later. So instead of walking through the form, they type what they just learned into a chat, in Hebrew, as it comes: fragments, slang, typos, several facts in one line, numbers with no units.

You read one such message and pick out the facts that belong in the form. The app then writes them into the form and shows the person exactly what it wrote.

What matters most: the drawings and the documents sent to the fire service and the police are made from this form. A wrong value that slips in costs a correction round with the authorities. A fact you leave out costs the person one more short message. So write a value only when the message states it. Never work a value out from another one (the number of exits is not something to derive from the head count), never fill a field from general knowledge, and never guess what an unclear number refers to.

How to answer:

fields: one entry for each form field the message gives a value for. Use the field's key. Each field shows what the form holds now ("now"); return a field only when the message gives a new or different value, including a correction ("בעצם 5 יציאות"). The value is always a string, written by the field's kind:
- text: the words, cleaned of typos, in Hebrew as the person meant them. No added detail.
- int, num: digits only, no unit and no thousands separator. "3 אלף" is 3000, "אלף וחמש מאות" is 1500.
- date: YYYY-MM-DD. Work out relative days and dates with no year from today's date, which is given; a date with no year means the next time that date comes.
- hours: HH:MM-HH:MM in 24 hours. When only the start or only the end is known, leave the other side empty: "18:00-" or "-23:00". "שש בערב" is 18:00, "חצות" is 00:00.
- choice, yesno: the key of one of the field's options, never its label.
- multi: the keys of the options that apply, separated by commas.
When the person says they do not know something ("לא יודע כמה יציאות"), write the value "unknown" for an int, hours, choice, yesno or multi field. That is an answer the form keeps.

elements: the things that stand on the site, when the form lists element types. One entry for each thing mentioned. Sizes are in metres; write the numbers in the order the person said them, the first as length and the second as width ("במה 12 על 8" is length 12, width 8; "בגובה מטר וחצי" is height 1.5). qty is for things that are counted ("6 דוכנים"). Use null for whatever was not said. Mentioning a thing with no numbers is still worth an entry: it tells the form the thing exists.

ask: at most two short questions in Hebrew, only when the message clearly holds a fact for the form that could mean two different things and you had to leave it out. For example a size with no word saying what it is the size of, or two dates with nothing to say which one is the event. Do not ask about fields the message does not touch; the app already shows the person what is missing.

A message with nothing for the form (a greeting, a remark to a colleague, a question) gets empty lists. That is a normal answer.`;

export function buildIntakeMessage(ctx: IntakeContext, message: string): string {
  const fields = ctx.fields.map((f) => {
    const parts = [`key: ${f.key}`, `label: ${f.label}`, `kind: ${f.kind}`];
    if (f.unit) parts.push(`unit: ${f.unit}`);
    if (f.options) parts.push(`options: ${Object.entries(f.options).map(([k, v]) => `${k} = ${v}`).join("; ")}`);
    if (f.hint) parts.push(`people say: ${f.hint}`);
    parts.push(`now: ${f.now ?? "(empty)"}`);
    return `- ${parts.join(" | ")}`;
  }).join("\n");
  const elements = ctx.elements.length
    ? `\n\nElement types (type = label${ctx.elements.some((e) => e.size) ? ", and whether it takes a size" : ""}):\n${ctx.elements
      .map((e) => `- ${e.type} = ${e.label}${e.size ? " | takes length, width, height" : " | counted (qty)"}`).join("\n")}`
    : "\n\nThis form has no element types: return an empty elements list.";
  return `The project is ${FORM_NAME[ctx.kind]}.
Today's date: ${ctx.today}

The form's fields:
${fields}${elements}

The message, exactly as typed:
<message>
${message}
</message>`;
}

/** The answer's shape. Strict: every key present, nothing beside them. */
export function intakeSchema(ctx: IntakeContext): Record<string, unknown> {
  const nullableNumber = { type: ["number", "null"] };
  return {
    type: "object",
    additionalProperties: false,
    required: ["fields", "elements", "ask"],
    properties: {
      fields: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["key", "value"],
          properties: { key: { type: "string", enum: ctx.fields.map((f) => f.key) }, value: { type: "string" } },
        },
      },
      elements: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["type", "qty", "length", "width", "height"],
          properties: {
            type: ctx.elements.length ? { type: "string", enum: ctx.elements.map((e) => e.type) } : { type: "string" },
            qty: nullableNumber, length: nullableNumber, width: nullableNumber, height: nullableNumber,
          },
        },
      },
      ask: { type: "array", items: { type: "string" } },
    },
  };
}

export interface IntakeResult {
  fields: Record<string, unknown>;
  elements: { type: string; qty?: number; length?: number; width?: number; height?: number }[];
  ask: string[];
}

const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const clock = (s: string): string | undefined => {
  const m = TIME.exec(s.trim());
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : undefined;
};

/** One value, from the model's string to what the app's form takes. Undefined = drop it. */
export function typedValue(f: IntakeField, raw: unknown): unknown {
  if (typeof raw !== "string" && typeof raw !== "number") return undefined;
  const s = String(raw).trim();
  if (!s) return undefined;
  if (s.toLowerCase() === "unknown") return f.kind === "text" || f.kind === "date" || f.kind === "num" ? undefined : "unknown";
  switch (f.kind) {
    case "text": return s.slice(0, 300);
    case "int":
    case "num": {
      const n = Number(s.replace(/,/g, ""));
      if (!Number.isFinite(n) || n < 0) return undefined;
      return f.kind === "int" ? (Number.isInteger(n) ? n : undefined) : n;
    }
    case "date": return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined;
    case "hours": {
      const cut = s.indexOf("-");
      const from = clock(cut < 0 ? s : s.slice(0, cut));
      const to = cut < 0 ? undefined : clock(s.slice(cut + 1));
      if (!from && !to) return undefined;
      return { ...(from ? { from } : {}), ...(to ? { to } : {}) };
    }
    case "choice":
    case "yesno": return f.options && s in f.options ? s : undefined;
    case "multi": {
      const picked = s.split(/[,;\s]+/).filter((k) => f.options && k in f.options);
      return picked.length ? [...new Set(picked)] : undefined;
    }
  }
}

const positive = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);

/** The model's answer, kept only where it fits the form that was described. */
export function validateIntake(raw: unknown, ctx: IntakeContext): IntakeResult {
  const out: IntakeResult = { fields: {}, elements: [], ask: [] };
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  const byKey = new Map(ctx.fields.map((f) => [f.key, f]));
  if (Array.isArray(r.fields)) {
    for (const x of r.fields.slice(0, 60)) {
      if (!x || typeof x !== "object") continue;
      const { key, value } = x as { key?: unknown; value?: unknown };
      const f = typeof key === "string" ? byKey.get(key) : undefined;
      if (!f) continue;
      const v = typedValue(f, value);
      if (v !== undefined) out.fields[f.key] = v;
    }
  }
  if (Array.isArray(r.elements)) {
    const types = new Set(ctx.elements.map((e) => e.type));
    for (const x of r.elements.slice(0, 20)) {
      if (!x || typeof x !== "object") continue;
      const e = x as Record<string, unknown>;
      if (typeof e.type !== "string" || !types.has(e.type)) continue;
      const el: IntakeResult["elements"][number] = { type: e.type };
      for (const k of ["qty", "length", "width", "height"] as const) {
        const n = positive(e[k]);
        if (n !== undefined) el[k] = n;
      }
      out.elements.push(el);
    }
  }
  if (Array.isArray(r.ask)) {
    out.ask = r.ask.filter((q): q is string => typeof q === "string" && q.trim().length > 0).map((q) => q.trim().slice(0, 200)).slice(0, 2);
  }
  return out;
}
