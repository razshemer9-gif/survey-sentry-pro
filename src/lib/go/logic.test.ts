import { describe, expect, it } from "vitest";
import {
  buildUserMessage,
  cleanTranscript,
  normalizeFieldValue,
  parseModelJson,
  resultSchema,
  sanitizeContext,
  validateResult,
  type GoContext,
} from "../../../supabase/functions/go-assistant/logic";

const CTX: GoContext = {
  surveyType: "general_safety",
  reportLabel: "סקר בטיחות כללי",
  today: "2026-12-01",
  findings: {
    noun: "ממצא",
    plural: "ממצאים",
    fields: ["location", "title", "description", "risk", "recommendation", "priority", "documentation"],
  },
  existing: [{ n: 2, title: "מעקה רופף", summary: "קומה 2" }],
  reportFields: [
    { key: "clientName", label: "שם הלקוח", kind: "text" },
    { key: "surveyDate", label: "תאריך הסקר", kind: "date" },
    { key: "reportMode", label: "סוג מסמך", kind: "choice", options: ["סקר", "אישור"] },
    { key: "form8BuildingApproved", label: "בניין", kind: "yesno" },
    { key: "safetyValidUntil", label: "תוקף", kind: "datetime" },
  ],
};

const finding = (over: Record<string, unknown> = {}) => ({
  op: "add", target: null, location: "קומה 2, ליד המדרגות", title: "מעקה רופף", description: "המעקה רופף.",
  risk: "סכנת נפילה", recommendation: "יש לחזק את החיבורים.", priority: null, status: null,
  documentation: false, cost: null, replaceText: false, ...over,
});

describe("sanitizeContext", () => {
  it("keeps a well-formed context", () => {
    expect(sanitizeContext(CTX)).toEqual({ ...CTX, reportFields: CTX.reportFields.map((f) => ({ ...f, filled: false, options: f.options })) });
  });

  it("refuses a context without a type or a date", () => {
    expect(sanitizeContext({ ...CTX, today: "yesterday" })).toBeNull();
    expect(sanitizeContext({ ...CTX, surveyType: "" })).toBeNull();
    expect(sanitizeContext(null)).toBeNull();
  });

  it("drops unknown finding fields, bad keys, and caps what the prompt may hold", () => {
    const raw = {
      ...CTX,
      findings: { noun: "ממצא", plural: "ממצאים", fields: ["title", "password", "description"] },
      existing: Array.from({ length: 80 }, (_, i) => ({ n: i + 1, title: "x".repeat(500), summary: "" })),
      reportFields: [{ key: "bad key; drop table", label: "x", kind: "text" }, { key: "ok", label: "y", kind: "weird" }],
    };
    const c = sanitizeContext(raw)!;
    expect(c.findings!.fields).toEqual(["title", "description"]);
    expect(c.existing).toHaveLength(40);
    expect(c.existing[0].title.length).toBeLessThanOrEqual(90);
    expect(c.reportFields).toEqual([]);
  });
});

describe("validateResult", () => {
  it("passes a clean answer through", () => {
    const r = validateResult({ findings: [finding()], fields: [], questions: [], unplaced: null }, CTX);
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]).toMatchObject({ op: "add", title: "מעקה רופף", risk: "סכנת נפילה" });
  });

  it("turns an update to a finding that is not there into a new one", () => {
    const r = validateResult({ findings: [finding({ op: "update", target: 7 })] }, CTX);
    expect(r.findings[0]).toMatchObject({ op: "add", target: null, replaceText: false });
    const ok = validateResult({ findings: [finding({ op: "update", target: 2, replaceText: true })] }, CTX);
    expect(ok.findings[0]).toMatchObject({ op: "update", target: 2, replaceText: true });
  });

  it("empties the fields this report type does not print", () => {
    const r = validateResult({ findings: [finding({ status: "compliant", cost: 500 })] }, CTX);
    expect(r.findings[0].status).toBeNull();
    expect(r.findings[0].cost).toBeNull();
  });

  it("drops a finding with nothing in it", () => {
    const empty = finding({ location: " ", title: "", description: null, risk: null, recommendation: null });
    expect(validateResult({ findings: [empty] }, CTX).findings).toHaveLength(0);
  });

  it("accepts only priorities 0, 1 and 2", () => {
    expect(validateResult({ findings: [finding({ priority: 0 })] }, CTX).findings[0].priority).toBe(0);
    expect(validateResult({ findings: [finding({ priority: 5 })] }, CTX).findings[0].priority).toBeNull();
    expect(validateResult({ findings: [finding({ priority: null })] }, CTX).findings[0].priority).toBeNull();
  });

  it("returns no findings for a type without findings", () => {
    const form8 = { ...CTX, findings: null };
    expect(validateResult({ findings: [finding()] }, form8).findings).toEqual([]);
  });

  it("keeps report fields only under known keys, once, in the field's form", () => {
    const r = validateResult({
      fields: [
        { key: "clientName", value: "  עיריית   חיפה " },
        { key: "clientName", value: "שוב" },
        { key: "hacker", value: "x" },
        { key: "surveyDate", value: "2026-02-30" },
        { key: "reportMode", value: "אישור" },
        { key: "form8BuildingApproved", value: "בטח" },
      ],
    }, CTX);
    expect(r.fields).toEqual([
      { key: "clientName", value: "עיריית חיפה" },
      { key: "reportMode", value: "אישור" },
    ]);
  });

  it("caps questions at two and trims them", () => {
    const r = validateResult({ questions: ["  איפה?  ", "", "באיזו קומה?", "עוד?"] }, CTX);
    expect(r.questions).toEqual(["איפה?", "באיזו קומה?"]);
  });

  it("survives garbage", () => {
    expect(validateResult("nope", CTX)).toEqual({ findings: [], fields: [], questions: [], unplaced: null });
    expect(validateResult({ findings: "x", fields: 3 }, CTX).findings).toEqual([]);
  });
});

describe("normalizeFieldValue", () => {
  const def = (kind: string, options?: string[]) => ({ key: "k", label: "l", kind: kind as never, options });
  it("dates and times", () => {
    expect(normalizeFieldValue(def("date"), "2026-12-01")).toBe("2026-12-01");
    expect(normalizeFieldValue(def("date"), "1.12.2026")).toBeNull();
    expect(normalizeFieldValue(def("datetime"), "2026-12-01T18:30")).toBe("2026-12-01T18:30");
    expect(normalizeFieldValue(def("datetime"), "2026-12-01T25:00")).toBeNull();
    expect(normalizeFieldValue(def("datetime"), "2026-12-01")).toBe("2026-12-01");
  });
  it("numbers and choices", () => {
    expect(normalizeFieldValue(def("number"), "1,500 ₪")).toBe("1500");
    expect(normalizeFieldValue(def("number"), "הרבה")).toBeNull();
    expect(normalizeFieldValue(def("choice", ["המקום נמצא בטיחותי", "נדרשת ביקורת נוספת"]), "נדרשת ביקורת נוספת")).toBe("נדרשת ביקורת נוספת");
    expect(normalizeFieldValue(def("choice", ["המקום נמצא בטיחותי"]), "משהו אחר")).toBeNull();
  });
});

describe("the schema", () => {
  /** Strict structured output: every object closed, every property required. */
  function checkStrict(node: unknown, path = "$"): void {
    if (!node || typeof node !== "object") return;
    const n = node as Record<string, unknown>;
    if (n.type === "object") {
      expect(n.additionalProperties, path).toBe(false);
      expect([...(n.required as string[])].sort(), path).toEqual(Object.keys(n.properties as object).sort());
      for (const [k, v] of Object.entries(n.properties as object)) checkStrict(v, `${path}.${k}`);
    }
    if (n.items) checkStrict(n.items, `${path}[]`);
  }
  it("meets strict mode", () => checkStrict(resultSchema(CTX)));
  it("limits report keys to this report's fields", () => {
    const s = resultSchema(CTX) as { properties: { fields: { items: { properties: { key: { enum: string[] } } } } } };
    expect(s.properties.fields.items.properties.key.enum).toEqual(CTX.reportFields.map((f) => f.key));
  });
});

describe("the prompt", () => {
  it("carries the context and the words, and nothing about the client", () => {
    const m = buildUserMessage(CTX, "המעקה רופף");
    expect(m).toContain("TODAY: 2026-12-01");
    expect(m).toContain("FINDING_FIELDS: location, title");
    expect(m).toContain("2. מעקה רופף — קומה 2");
    expect(m).toContain("reportMode | סוג מסמך | choice | סקר / אישור | empty");
    expect(m.endsWith("TRANSCRIPT:\nהמעקה רופף")).toBe(true);
  });
  it("caps a very long transcript", () => {
    expect(buildUserMessage(CTX, "א".repeat(20000)).length).toBeLessThan(8000);
  });
});

describe("parseModelJson", () => {
  it("reads plain, fenced and wrapped JSON", () => {
    expect(parseModelJson('{"a":1}')).toEqual({ a: 1 });
    expect(parseModelJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseModelJson('here: {"a":1} done')).toEqual({ a: 1 });
    expect(parseModelJson("not json")).toBeNull();
  });
});

describe("cleanTranscript", () => {
  it("drops Whisper's phantoms in silence", () => {
    expect(cleanTranscript("תודה רבה.", [{ text: " תודה רבה.", no_speech_prob: 0.8, avg_logprob: -1.2 }])).toBe("");
    expect(cleanTranscript("תודה שצפיתם")).toBe("");
  });
  it("keeps real speech and drops only the noise around it", () => {
    const t = cleanTranscript("x", [
      { text: " המעקה רופף", no_speech_prob: 0.01, avg_logprob: -0.2 },
      { text: " תודה רבה", no_speech_prob: 0.7, avg_logprob: -1.0 },
      { text: " צריך לחזק", no_speech_prob: 0.05, avg_logprob: -0.3 },
    ]);
    expect(t).toBe("המעקה רופף צריך לחזק");
  });
  it("keeps a real thank-you said clearly", () => {
    expect(cleanTranscript("x", [
      { text: " המעקה רופף, תודה רבה", no_speech_prob: 0.01, avg_logprob: -0.2 },
    ])).toBe("המעקה רופף, תודה רבה");
  });
});
