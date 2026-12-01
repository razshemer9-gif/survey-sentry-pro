// GO's understanding, as plain functions: the instructions the model is given,
// the shape its answer must take, and the checks that answer goes through
// before anything is sent back to the phone.
//
// No Deno, no network, no imports — so the same file runs in the Edge
// Function and in the app's own tests (src/lib/go/*.test.ts).
//
// The model is told what the report looks like by the phone itself (see
// src/lib/go/context.ts): the report types, their fields and their choices
// are defined once, in the app's voice script, and not again here.

// ── What the phone sends ────────────────────────────────────────────────────

export type FindingField =
  | "location"
  | "title"
  | "description"
  | "risk"
  | "recommendation"
  | "priority"
  | "status"
  | "cost"
  | "documentation";

export const FINDING_FIELDS: FindingField[] = [
  "location", "title", "description", "risk", "recommendation", "priority", "status", "cost", "documentation",
];

export type ReportFieldKind = "text" | "date" | "datetime" | "choice" | "yesno" | "number";

export interface GoReportField {
  key: string;
  label: string;
  kind: ReportFieldKind;
  /** The labels of a choice, exactly as the model must return one of them. */
  options?: string[];
  /** Already holds a value: changed only when the speaker plainly says so. */
  filled?: boolean;
}

export interface GoContext {
  surveyType: string;
  reportLabel: string;
  /** YYYY-MM-DD, the phone's own day — "היום", "אתמול" are resolved from it. */
  today: string;
  findings: null | {
    noun: string;
    plural: string;
    fields: FindingField[];
  };
  /** The findings already in the report: number, title and a few words. */
  existing: { n: number; title: string; summary: string }[];
  reportFields: GoReportField[];
  /**
   * Live GO sends speech in pieces, each at a pause. What was said just
   * before this piece — already written to the report — so that "and the
   * fix is…" lands on the finding it continues. Questions asked about it too.
   */
  previous?: string;
}

// ── What comes back ─────────────────────────────────────────────────────────

export interface GoFinding {
  op: "add" | "update";
  /** For an update: the number of the existing finding. */
  target: number | null;
  location: string | null;
  title: string | null;
  description: string | null;
  risk: string | null;
  recommendation: string | null;
  priority: 0 | 1 | 2 | null;
  status: "compliant" | "non_compliant" | null;
  documentation: boolean;
  cost: number | null;
  /** Update only: the new text replaces the old instead of being added to it. */
  replaceText: boolean;
}

export interface GoFieldValue {
  key: string;
  value: string;
}

export interface GoResult {
  findings: GoFinding[];
  fields: GoFieldValue[];
  questions: string[];
  /** Something said that could not be placed anywhere — shown, never written. */
  unplaced: string | null;
}

// ── Limits ──────────────────────────────────────────────────────────────────

export const LIMITS = {
  transcriptChars: 6000,
  previousChars: 700,
  existingFindings: 40,
  existingChars: 90,
  reportFields: 60,
  optionChars: 80,
  findings: 20,
  questions: 2,
  title: 120,
  location: 120,
  description: 1200,
  risk: 400,
  recommendation: 800,
  question: 200,
  fieldValue: 400,
};

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

/** A context from the phone, trimmed to what the prompt may hold. Null when unusable. */
export function sanitizeContext(raw: unknown): GoContext | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  const str = (v: unknown, n: number) => (typeof v === "string" ? clip(v.trim(), n) : "");
  const surveyType = str(c.surveyType, 40);
  const today = str(c.today, 10);
  if (!surveyType || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return null;

  let findings: GoContext["findings"] = null;
  if (c.findings && typeof c.findings === "object") {
    const f = c.findings as Record<string, unknown>;
    const fields = Array.isArray(f.fields)
      ? (f.fields.filter((x) => FINDING_FIELDS.includes(x as FindingField)) as FindingField[])
      : [];
    if (fields.length) findings = { noun: str(f.noun, 20) || "ממצא", plural: str(f.plural, 20) || "ממצאים", fields };
  }

  const existing = Array.isArray(c.existing)
    ? c.existing.slice(-LIMITS.existingFindings).flatMap((e) => {
      if (!e || typeof e !== "object") return [];
      const x = e as Record<string, unknown>;
      const n = Number(x.n);
      if (!Number.isInteger(n) || n < 1 || n > 999) return [];
      return [{ n, title: str(x.title, LIMITS.existingChars), summary: str(x.summary, LIMITS.existingChars) }];
    })
    : [];

  const kinds: ReportFieldKind[] = ["text", "date", "datetime", "choice", "yesno", "number"];
  const reportFields = Array.isArray(c.reportFields)
    ? c.reportFields.slice(0, LIMITS.reportFields).flatMap((e): GoReportField[] => {
      if (!e || typeof e !== "object") return [];
      const x = e as Record<string, unknown>;
      const key = str(x.key, 60);
      const kind = x.kind as ReportFieldKind;
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key) || !kinds.includes(kind)) return [];
      const options = kind === "choice" && Array.isArray(x.options)
        ? x.options.slice(0, 8).map((o) => str(o, LIMITS.optionChars)).filter(Boolean)
        : undefined;
      if (kind === "choice" && !options?.length) return [];
      return [{ key, label: str(x.label, 80) || key, kind, options, filled: x.filled === true }];
    })
    : [];

  // The end of it is what this piece continues.
  const prevRaw = typeof c.previous === "string" ? c.previous.trim() : "";
  const previous = prevRaw.length > LIMITS.previousChars ? prevRaw.slice(-LIMITS.previousChars) : prevRaw;

  return {
    surveyType, reportLabel: str(c.reportLabel, 80), today, findings, existing, reportFields,
    ...(previous ? { previous } : {}),
  };
}

// ── The instructions ────────────────────────────────────────────────────────

export const SYSTEM_PROMPT = `You turn the free speech of a field inspector into structured entries for a professional report written in Hebrew by "שמר בטיחות יועצים" (safety, accessibility and engineering consultants). The speech is a Whisper transcript of Hebrew spoken on site: expect recognition mistakes, background voices, half sentences, and no fixed order.

Hard rules:
1. Never invent. Use only what the speaker said. Do not add measurements, quantities, standards, clause numbers, laws, regulations, costs, dates, names or facts that were not said. A standard or number the speaker did say is kept exactly as said.
2. Write in concise, formal professional Hebrew as used in safety and accessibility reports: third person, no filler, no first person, no "אממ". Fix obvious recognition mistakes only when the intended professional term is unambiguous (e.g. "מעקה", "מאחז יד", "ממ״ד", "מטף", "יציאת חירום", "פס מוביל").
3. Self-corrections ("לא, רגע", "סליחה", "בעצם", "תתקן", "התכוונתי") — keep only the corrected version.
4. Several hazards or defects in one recording are separate findings, in the order said. The same one described twice is one finding.
5. A reference to a finding already in the report ("ממצא 3", "בממצא של המעקה", "תוסיף לממצא הקודם") is op "update" with target = its number from EXISTING ("הקודם" = the highest number). Otherwise op "add", target null. In an update, only the fields being changed are non-null; replaceText is true only when the speaker explicitly replaces or corrects the old text, otherwise the new text is added to it.
6. location: the place as said, short ("קומה 2, ליד המדרגות"). title: a short noun phrase, up to 8 words ("מעקה מדרגות רופף"). description: the existing condition, 1-3 sentences. risk: the hazard it creates — as said, or only the direct, self-evident consequence of what was described (loose railing → "סכנת נפילה"), never quantified; otherwise null. recommendation: the corrective action the speaker said, phrased professionally ("יש לחזק את חיבורי המעקה"); null if no action was said.
7. priority only when urgency was said: 0 = immediate/urgent/"דחוף", 1 = high, 2 = normal. status only when the speaker said whether the item is sound ("תקין") or not. cost only when an amount was said (number in shekels). documentation true only when the speaker says it is documentation only ("רק תיעוד"), not a defect.
8. Use only the finding fields listed under FINDING_FIELDS; every other finding field is null (documentation false). If FINDING_FIELDS is empty, return no findings.
9. Report fields: fill one only when its value is plainly stated. Use the keys exactly as listed. choice → exactly one of its listed options; date → YYYY-MM-DD (resolve "היום", "מחר" from TODAY); datetime → YYYY-MM-DDTHH:mm; yesno → "כן" or "לא"; number → digits only. A field marked filled is changed only when the speaker clearly gives a new value.
10. questions: up to 2 short Hebrew questions, only when a material detail is missing or ambiguous and the entry would be unusable without it (e.g. which existing finding is meant, or where a hazard is when no place at all was given). Never ask about optional details.
11. Ignore greetings, chatter and speech unrelated to the report. Anything report-related you could not place goes to unplaced, in one short Hebrew sentence; otherwise null. If nothing usable was said, return empty lists.
12. EARLIER, when given, is what the speaker said just before TRANSCRIPT in the same recording; it has already been written into the report (its findings are in EXISTING). Never add it again. When TRANSCRIPT continues a finding from EARLIER (its fix, its risk, its location, a correction), it is an update to that finding. When it answers a question asked in EARLIER, apply the answer.`;

export function buildUserMessage(ctx: GoContext, transcript: string): string {
  const lines: string[] = [];
  lines.push(`REPORT: ${ctx.reportLabel || ctx.surveyType}`);
  lines.push(`TODAY: ${ctx.today}`);
  if (ctx.findings) {
    lines.push(`FINDINGS ARE CALLED: ${ctx.findings.noun} (plural ${ctx.findings.plural})`);
    lines.push(`FINDING_FIELDS: ${ctx.findings.fields.join(", ")}`);
  } else {
    lines.push("FINDING_FIELDS: (none)");
  }
  lines.push("EXISTING:");
  if (ctx.existing.length) {
    for (const e of ctx.existing) lines.push(`${e.n}. ${e.title}${e.summary ? ` — ${e.summary}` : ""}`);
  } else {
    lines.push("(none)");
  }
  lines.push("REPORT_FIELDS (key | label | kind | options | filled):");
  for (const f of ctx.reportFields) {
    lines.push(`${f.key} | ${f.label} | ${f.kind} | ${f.options?.join(" / ") ?? "-"} | ${f.filled ? "filled" : "empty"}`);
  }
  if (ctx.previous) {
    lines.push("EARLIER (already in the report):");
    lines.push(ctx.previous);
  }
  lines.push("TRANSCRIPT:");
  lines.push(clip(transcript.trim(), LIMITS.transcriptChars));
  return lines.join("\n");
}

// ── The shape of the answer ─────────────────────────────────────────────────

/** A JSON schema for strict structured output: every key required, nulls spelled out. */
export function resultSchema(ctx: GoContext): Record<string, unknown> {
  const nullableString = { type: ["string", "null"] };
  const keys = ctx.reportFields.map((f) => f.key);
  return {
    type: "object",
    additionalProperties: false,
    required: ["findings", "fields", "questions", "unplaced"],
    properties: {
      findings: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: [
            "op", "target", "location", "title", "description", "risk", "recommendation",
            "priority", "status", "documentation", "cost", "replaceText",
          ],
          properties: {
            op: { type: "string", enum: ["add", "update"] },
            target: { type: ["integer", "null"] },
            location: nullableString,
            title: nullableString,
            description: nullableString,
            risk: nullableString,
            recommendation: nullableString,
            priority: { type: ["integer", "null"], enum: [0, 1, 2, null] },
            status: { type: ["string", "null"], enum: ["compliant", "non_compliant", null] },
            documentation: { type: "boolean" },
            cost: { type: ["number", "null"] },
            replaceText: { type: "boolean" },
          },
        },
      },
      fields: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["key", "value"],
          properties: {
            key: keys.length ? { type: "string", enum: keys } : { type: "string" },
            value: { type: "string" },
          },
        },
      },
      questions: { type: "array", items: { type: "string" } },
      unplaced: nullableString,
    },
  };
}

// ── Checking the answer ─────────────────────────────────────────────────────

/** Leaves a model's answer that cannot be trusted as written: empties, wrong keys, too much. */
export function validateResult(raw: unknown, ctx: GoContext): GoResult {
  const out: GoResult = { findings: [], fields: [], questions: [], unplaced: null };
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  const allowed = new Set(ctx.findings?.fields ?? []);
  const existingNumbers = new Set(ctx.existing.map((e) => e.n));

  const text = (v: unknown, field: FindingField, max: number): string | null => {
    if (!allowed.has(field) || typeof v !== "string") return null;
    const t = clip(v.replace(/\s+/g, " ").trim(), max);
    return t ? t : null;
  };

  if (Array.isArray(r.findings) && ctx.findings) {
    for (const f of r.findings.slice(0, LIMITS.findings)) {
      if (!f || typeof f !== "object") continue;
      const x = f as Record<string, unknown>;
      const target = Number.isInteger(x.target) ? (x.target as number) : null;
      // An update to a finding that is not there is a new one.
      const op: GoFinding["op"] = x.op === "update" && target !== null && existingNumbers.has(target) ? "update" : "add";
      const priority = allowed.has("priority") && [0, 1, 2].includes(Number(x.priority)) && x.priority !== null
        ? (Number(x.priority) as 0 | 1 | 2)
        : null;
      const status = allowed.has("status") && (x.status === "compliant" || x.status === "non_compliant") ? x.status : null;
      const costNum = typeof x.cost === "number" ? x.cost : typeof x.cost === "string" ? Number(x.cost) : NaN;
      const cost = allowed.has("cost") && Number.isFinite(costNum) && costNum > 0 && costNum < 10_000_000
        ? Math.round(costNum)
        : null;
      const finding: GoFinding = {
        op,
        target: op === "update" ? target : null,
        location: text(x.location, "location", LIMITS.location),
        title: text(x.title, "title", LIMITS.title),
        description: text(x.description, "description", LIMITS.description),
        risk: text(x.risk, "risk", LIMITS.risk),
        recommendation: text(x.recommendation, "recommendation", LIMITS.recommendation),
        priority,
        status,
        documentation: allowed.has("documentation") && x.documentation === true,
        cost,
        replaceText: op === "update" && x.replaceText === true,
      };
      const hasContent = finding.location || finding.title || finding.description || finding.risk
        || finding.recommendation || finding.priority !== null || finding.status || finding.cost !== null
        || finding.documentation;
      if (hasContent) out.findings.push(finding);
    }
  }

  if (Array.isArray(r.fields)) {
    const seen = new Set<string>();
    for (const f of r.fields) {
      if (!f || typeof f !== "object") continue;
      const x = f as Record<string, unknown>;
      const def = ctx.reportFields.find((d) => d.key === x.key);
      if (!def || seen.has(def.key) || typeof x.value !== "string") continue;
      const value = normalizeFieldValue(def, x.value);
      if (value === null) continue;
      seen.add(def.key);
      out.fields.push({ key: def.key, value });
    }
  }

  if (Array.isArray(r.questions)) {
    out.questions = r.questions
      .filter((q): q is string => typeof q === "string")
      .map((q) => clip(q.replace(/\s+/g, " ").trim(), LIMITS.question))
      .filter(Boolean)
      .slice(0, LIMITS.questions);
  }
  if (typeof r.unplaced === "string" && r.unplaced.trim()) out.unplaced = clip(r.unplaced.trim(), LIMITS.question);
  return out;
}

function validDate(iso: string): boolean {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d && y > 1900 && y < 2200;
}

/** A report field's value in the form the app writes it; null when it does not fit the field. */
export function normalizeFieldValue(def: GoReportField, raw: string): string | null {
  const v = raw.replace(/\s+/g, " ").trim();
  if (!v) return null;
  switch (def.kind) {
    case "text":
      return clip(v, LIMITS.fieldValue);
    case "number": {
      const n = Number(v.replace(/[,\s₪]/g, ""));
      return Number.isFinite(n) ? String(n) : null;
    }
    case "yesno":
      return v === "כן" || v === "לא" ? v : null;
    case "date":
      return /^\d{4}-\d{2}-\d{2}$/.test(v) && validDate(v) ? v : null;
    case "datetime":
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) && validDate(v)) {
        const [h, mi] = v.slice(11).split(":").map(Number);
        return h < 24 && mi < 60 ? v : null;
      }
      return /^\d{4}-\d{2}-\d{2}$/.test(v) && validDate(v) ? v : null;
    case "choice": {
      const options = def.options ?? [];
      return options.find((o) => o === v) ?? options.find((o) => o.includes(v) || v.includes(o)) ?? null;
    }
  }
}

/** The model's text as JSON — also when it wrapped it in a code fence. */
export function parseModelJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(t);
  } catch {
    const start = t.indexOf("{");
    const end = t.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(t.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

// ── The transcript ──────────────────────────────────────────────────────────

export interface WhisperSegment {
  text: string;
  no_speech_prob?: number;
  avg_logprob?: number;
}

// What Whisper is known to "hear" in Hebrew when there is only noise.
const PHANTOMS = [
  "תודה רבה", "תודה", "תודה שצפיתם", "תודה על הצפייה", "כתוביות", "תרגום", "מוזיקה", "שלום",
];

const bare = (s: string) => s.replace(/[\s.,!?…״"'׳-]+/g, " ").trim();

/**
 * The words actually spoken: a segment Whisper itself thinks was not speech,
 * or one of its known phantoms in a quiet stretch, is dropped.
 */
export function cleanTranscript(text: string, segments?: WhisperSegment[]): string {
  if (!segments?.length) {
    const t = text.trim();
    return PHANTOMS.includes(bare(t)) ? "" : t;
  }
  const kept = segments.filter((s) => {
    const noSpeech = s.no_speech_prob ?? 0;
    const logprob = s.avg_logprob ?? 0;
    if (noSpeech > 0.6 && logprob < -0.7) return false;
    if (PHANTOMS.includes(bare(s.text)) && noSpeech > 0.2) return false;
    return bare(s.text).length > 0;
  });
  const joined = kept.map((s) => s.text.trim()).join(" ").replace(/\s+/g, " ").trim();
  return PHANTOMS.includes(bare(joined)) ? "" : joined;
}

/** Vocabulary that steers Whisper toward the trade's spelling. Kept short: it costs tokens and can leak into silence. */
export const WHISPER_PROMPT =
  "סקר בטיחות ונגישות: מעקה, מאחז יד, מדרגות, רמפה, ממ״ד, מטף, גלאי עשן, יציאת חירום, לוח חשמל, הארקה, ת״י 1918, ת״י 1142, קדימות.";
