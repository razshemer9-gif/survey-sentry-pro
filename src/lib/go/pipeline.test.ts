import { describe, expect, it, vi } from "vitest";
import { newReport } from "../storage";
import { GoApiError } from "./api";
import type { GoResult } from "./context";
import type { GoDraft } from "./drafts";
import { fullTranscript, processDraft, type PipelineDeps } from "./pipeline";
import { pickMime } from "./recorder";

const RESULT: GoResult = {
  findings: [{
    op: "add", target: null, location: "קומה 2", title: "מעקה רופף", description: "המעקה רופף", risk: "סכנת נפילה",
    recommendation: "יש לחזק", priority: null, status: null, documentation: false, cost: null, replaceText: false,
  }],
  fields: [],
  questions: [],
  unplaced: null,
};

function harness(opts: {
  transcribe?: PipelineDeps["transcribe"];
  extract?: PipelineDeps["extract"];
  draft?: Partial<GoDraft>;
  audio?: Blob | null;
} = {}) {
  const store = new Map<string, GoDraft>();
  const audio = new Map<string, Blob>();
  const id = "d1";
  store.set(id, {
    id, userId: "u", reportId: "r", createdAt: 0, updatedAt: 0, status: "queued", mime: "audio/mp4",
    durationSec: 12, chunks: 3, attempts: 0, ...opts.draft,
  });
  if (opts.audio !== null) audio.set(id, opts.audio ?? new Blob(["abc"], { type: "audio/mp4" }));
  const report = newReport("general_safety");
  const statuses: string[] = [];
  const deps: PipelineDeps = {
    getDraft: async (k) => store.get(k),
    updateDraft: async (k, fn) => {
      const cur = store.get(k);
      if (!cur) return undefined;
      const next = fn(cur);
      store.set(k, next);
      statuses.push(next.status);
      return next;
    },
    readAudio: async (k) => audio.get(k) ?? null,
    deleteAudio: async (k) => { audio.delete(k); },
    transcribe: opts.transcribe ?? vi.fn(async () => "אני בקומה השנייה, המעקה רופף"),
    extract: opts.extract ?? vi.fn(async () => RESULT),
    getReport: () => report,
    now: () => 1_000,
    sleep: vi.fn(async () => {}),
  };
  return { deps, store, audio, id, statuses, get: () => store.get(id)! };
}

describe("processDraft", () => {
  it("transcribes, lets the audio go, and makes proposals", async () => {
    const h = harness();
    const d = await processDraft(h.id, h.deps);
    expect(d?.status).toBe("review");
    expect(d?.transcript).toBe("אני בקומה השנייה, המעקה רופף");
    expect(d?.proposals?.findings[0].values.title).toBe("מעקה רופף");
    expect(h.audio.has(h.id)).toBe(false);
    expect(h.statuses).toEqual(["transcribing", "understanding", "understanding", "review"]);
  });

  it("keeps the recording and waits when there is no connection", async () => {
    const h = harness({ transcribe: async () => { throw new GoApiError("offline", "אין חיבור"); } });
    const d = await processDraft(h.id, h.deps);
    expect(d?.status).toBe("queued");
    expect(d?.error?.code).toBe("offline");
    expect(h.audio.has(h.id)).toBe(true);
  });

  it("does not send the recording again when only understanding failed", async () => {
    const transcribe = vi.fn(async () => "המעקה רופף");
    let calls = 0;
    const extract = vi.fn(async () => {
      if (calls++ === 0) throw new GoApiError("offline", "אין חיבור");
      return RESULT;
    });
    const h = harness({ transcribe, extract });
    expect((await processDraft(h.id, h.deps))?.status).toBe("queued");
    expect((await processDraft(h.id, h.deps))?.status).toBe("review");
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(extract).toHaveBeenCalledTimes(2);
  });

  it("says so when nothing was said", async () => {
    const h = harness({ transcribe: async () => "" });
    const d = await processDraft(h.id, h.deps);
    expect(d?.status).toBe("failed");
    expect(d?.error?.code).toBe("no_speech");
  });

  it("waits out a short rate limit by itself, then goes on", async () => {
    let calls = 0;
    const extract = vi.fn(async () => {
      if (calls++ === 0) throw new GoApiError("rate_limited", "busy", 12);
      return RESULT;
    });
    const h = harness({ extract });
    const d = await processDraft(h.id, h.deps);
    expect(d?.status).toBe("review");
    expect(h.deps.sleep).toHaveBeenCalledWith(12_000);
  });

  it("leaves a long rate limit queued instead of waiting on it", async () => {
    const h = harness({ extract: async () => { throw new GoApiError("rate_limited", "busy", 600); } });
    const d = await processDraft(h.id, h.deps);
    expect(d?.status).toBe("queued");
    expect(d?.error?.retryAt).toBe(1_000 + 600_000);
    expect(h.deps.sleep).not.toHaveBeenCalled();
  });

  it("retries a server error twice, then stops for the consultant", async () => {
    const extract = vi.fn(async () => { throw new GoApiError("provider", "שגיאה"); });
    const h = harness({ extract });
    const d = await processDraft(h.id, h.deps);
    expect(extract).toHaveBeenCalledTimes(3);
    expect(d?.status).toBe("failed");
    expect(d?.transcript).toBeTruthy(); // the words are kept for the retry
  });

  it("stops at once when GO is not set up", async () => {
    const transcribe = vi.fn(async () => { throw new GoApiError("not_configured", "לא הוגדר"); });
    const h = harness({ transcribe });
    const d = await processDraft(h.id, h.deps);
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(d?.status).toBe("failed");
    expect(h.audio.has(h.id)).toBe(true);
  });

  it("runs once at a time for one draft", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const transcribe = vi.fn(async () => { await gate; return "המעקה רופף"; });
    const h = harness({ transcribe });
    const a = processDraft(h.id, h.deps);
    const b = processDraft(h.id, h.deps);
    release();
    await Promise.all([a, b]);
    expect(transcribe).toHaveBeenCalledTimes(1);
  });

  it("does nothing to an approved or discarded draft", async () => {
    const extract = vi.fn(async () => RESULT);
    const h = harness({ extract, draft: { status: "applied", transcript: "x" } });
    await processDraft(h.id, h.deps);
    expect(extract).not.toHaveBeenCalled();
  });

  it("adds a spoken answer to the words and understands them again", async () => {
    const extract = vi.fn(async () => RESULT);
    const transcribe = vi.fn(async () => "בקומה השלישית");
    const h = harness({
      extract, transcribe, audio: null,
      draft: { transcript: "המעקה רופף", status: "queued", pendingAnswer: { audioId: "d1-a0", mime: "audio/mp4", durationSec: 4 } },
    });
    h.audio.set("d1-a0", new Blob(["x"]));
    const d = await processDraft(h.id, h.deps);
    expect(d?.status).toBe("review");
    expect(d?.answers).toEqual(["בקומה השלישית"]);
    expect(d?.pendingAnswer).toBeUndefined();
    expect(extract).toHaveBeenCalledWith(expect.anything(), "המעקה רופף\n(השלמה) בקומה השלישית", expect.anything());
    expect(h.audio.has("d1-a0")).toBe(false);
  });
});

describe("fullTranscript", () => {
  it("joins the recording and the answers", () => {
    expect(fullTranscript({ transcript: "א", answers: ["ב", " "] })).toBe("א\n(השלמה) ב");
  });
});

describe("pickMime", () => {
  it("prefers what Safari records, then Opus", () => {
    expect(pickMime((t) => t === "audio/mp4" || t.startsWith("audio/webm"))).toBe("audio/mp4");
    expect(pickMime((t) => t.startsWith("audio/webm"))).toBe("audio/webm;codecs=opus");
    expect(pickMime(() => false)).toBe("");
  });
});
