import { describe, expect, it } from "vitest";
import { newReport } from "../storage";
import type { SurveyReport } from "../types";
import { SEGMENT, Segmenter, type SegmentDecision } from "./live";
import { applyProposals, describeOutcome, makeUndo, toProposals } from "./apply";
import { buildUserMessage, sanitizeContext } from "../../../supabase/functions/go-assistant/logic";
import type { GoFinding } from "./context";

/** Feeds a loudness pattern 10 times a second; returns when each decision came. */
function run(pattern: [level: number, ms: number][]): { at: number; d: SegmentDecision }[] {
  let t = 0;
  const s = new Segmenter(0);
  const out: { at: number; d: SegmentDecision }[] = [];
  for (const [level, ms] of pattern) {
    for (let i = 0; i < ms; i += 100) {
      t += 100;
      const d = s.feed(level, t);
      if (d) {
        out.push({ at: t, d });
        s.reset(t);
      }
    }
  }
  return out;
}

const QUIET = 0.02;
const VOICE = 0.4;

/** Speech is not a steady tone: syllables, with short dips between words. */
function talk(ms: number, level = VOICE): [number, number][] {
  const out: [number, number][] = [];
  for (let t = 0; t < ms; t += 400) out.push([level, 300], [0.05, 100]);
  return out;
}

describe("Segmenter", () => {
  it("cuts at a pause after speech", () => {
    const out = run([[QUIET, 1000], ...talk(3000), [QUIET, 2000]]);
    expect(out).toHaveLength(1);
    expect(out[0].d).toBe("cut");
    // About 1.3 s into the pause, not in the middle of a word.
    expect(out[0].at).toBeGreaterThanOrEqual(4100 + SEGMENT.pauseMs - 200);
    expect(out[0].at).toBeLessThan(4200 + SEGMENT.pauseMs + 300);
  });

  it("does not cut at a short breath", () => {
    const out = run([...talk(2000), [QUIET, 700], ...talk(2000), [QUIET, 600], ...talk(1000)]);
    expect(out).toEqual([]);
  });

  it("ignores a cough: too little speech to send", () => {
    const out = run([[QUIET, 1000], [VOICE, 300], [QUIET, 5000]]);
    expect(out).toEqual([]);
  });

  it("hears someone who starts talking the moment it opens", () => {
    const out = run([...talk(4000), [QUIET, 2000]]);
    expect(out).toHaveLength(1);
    expect(out[0].d).toBe("cut");
  });

  it("drops a long silence instead of sending it", () => {
    const out = run([[QUIET, SEGMENT.idleDropMs + 500]]);
    expect(out[0].d).toBe("drop");
  });

  it("cuts a long monologue at its next breath", () => {
    const out = run([[QUIET, 1000], ...talk(SEGMENT.softMaxMs), [QUIET, 600], ...talk(2000)]);
    expect(out[0].d).toBe("cut");
    expect(out[0].at).toBeLessThan(SEGMENT.softMaxMs + 1000 + 800);
    expect(out[0].at).toBeGreaterThan(SEGMENT.softMaxMs);
  });

  it("cuts in any case at the hard limit", () => {
    // Talking without a single breath of half a second.
    const out = run([[QUIET, 1000], ...talk(SEGMENT.hardMaxMs + 500)]);
    expect(out[0]).toMatchObject({ d: "cut" });
    expect(out[0].at).toBe(SEGMENT.hardMaxMs);
  });

  it("learns a noisy place: steady road noise is not speech", () => {
    const out = run([[0.12, 8000], [0.13, 8000], ...talk(3000, 0.6), [0.12, 2000]]);
    expect(out).toHaveLength(1);
    expect(out[0].at).toBeGreaterThan(19000);
  });
});

const f = (over: Partial<GoFinding> = {}): GoFinding => ({
  op: "add", target: null, location: "קומה 2", title: "מעקה רופף", description: "המעקה רופף", risk: "סכנת נפילה",
  recommendation: "יש לחזק", priority: null, status: null, documentation: false, cost: null, replaceText: false, ...over,
});

describe("undo", () => {
  function base(): SurveyReport {
    return { ...newReport("general_safety"), items: [
      { id: "a", title: "שילוט", status: "non_compliant", notes: "", estimatedCost: 0, fieldNotes: "אין שילוט", suggestedCorrection: "להתקין" },
    ] };
  }

  it("takes back a new finding, a change to an old one, and a report field", () => {
    const before = base();
    const p = toProposals({
      findings: [f(), f({ op: "update", target: 1, location: null, title: null, description: null, risk: null, recommendation: "שלט מואר" })],
      fields: [{ key: "clientName", value: "עיריית חיפה" }], questions: [], unplaced: null,
    }, before);
    const after = applyProposals(before, p, "d").report;
    expect(after.items).toHaveLength(2);
    const undo = makeUndo(before, after);
    const back = undo(after);
    expect(back.items).toEqual(before.items);
    expect(back.clientName).toBe(before.clientName);
  });

  it("leaves what was typed meanwhile", () => {
    const before = base();
    const after = applyProposals(before, toProposals({ findings: [f()], fields: [], questions: [], unplaced: null }, before), "d").report;
    const typed = { ...after, address: "הרצל 5", items: [...after.items, { id: "typed", title: "ידני", status: "non_compliant" as const, notes: "", estimatedCost: 0 }] };
    const back = makeUndo(before, after)(typed);
    expect(back.address).toBe("הרצל 5");
    expect(back.items.map((x) => x.id)).toEqual(["a", "typed"]);
  });

  it("brings back the empty finding a new report opened on", () => {
    const before = newReport("general_safety");
    const blankId = before.items[0].id;
    const after = applyProposals(before, toProposals({ findings: [f()], fields: [], questions: [], unplaced: null }, before), "d").report;
    expect(after.items.map((x) => x.id)).not.toContain(blankId);
    expect(makeUndo(before, after)(after).items.map((x) => x.id)).toEqual([blankId]);
  });

  it("says what was written in one line", () => {
    const before = base();
    const p = toProposals({ findings: [f()], fields: [{ key: "clientName", value: "עיריית חיפה" }], questions: [], unplaced: null }, before);
    expect(describeOutcome(p, "ממצא")).toBe("ממצא חדש: מעקה רופף · שם הלקוח: עיריית חיפה");
  });
});

describe("earlier speech", () => {
  const ctx = {
    surveyType: "general_safety", reportLabel: "סקר", today: "2026-12-01",
    findings: { noun: "ממצא", plural: "ממצאים", fields: ["title", "recommendation"] }, existing: [], reportFields: [],
  };

  it("is passed on, its end kept when long", () => {
    const c = sanitizeContext({ ...ctx, previous: `${"א".repeat(2000)} המעקה רופף` })!;
    expect(c.previous!.length).toBe(700);
    expect(c.previous!.endsWith("המעקה רופף")).toBe(true);
    const m = buildUserMessage(c, "צריך לחזק אותו");
    expect(m).toContain("EARLIER (already in the report):");
    expect(m.indexOf("EARLIER")).toBeLessThan(m.indexOf("TRANSCRIPT:"));
  });

  it("is left out when there is none", () => {
    const c = sanitizeContext(ctx)!;
    expect(c.previous).toBeUndefined();
    expect(buildUserMessage(c, "x")).not.toContain("EARLIER");
  });
});
