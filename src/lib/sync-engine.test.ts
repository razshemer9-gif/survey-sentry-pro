import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SurveyReport } from "./types";

/**
 * Sending what was written on the phone to the server.
 *
 * This loop runs every thirty seconds and after every save. It used to read
 * every report on the device, photographs and all, to find the one or two
 * that were waiting — which is what froze the app. And it had two ways of
 * losing words typed during a slow upload. These tests hold both repairs.
 */

type Row = { id: string; report: SurveyReport; dirty: boolean; deleted: boolean; userId?: string };

/** The device: what it holds, and which of it is waiting. */
const rows = new Map<string, Row>();
const reads: string[] = [];
const marked: { id: string; at: number | undefined }[] = [];
const removed: string[] = [];
const replaced: { id: string; sentAt: number }[] = [];
let replaceAnswer = true;
let listings = 0;

/** The server. */
const sent: { id: string; updatedAt: number }[] = [];
const deletedRemotely: string[] = [];
let saveReply: (report: SurveyReport) => Promise<unknown> = async (report) => ({ status: "saved", report });

const warned = vi.fn();

vi.mock("sonner", () => ({ toast: { warning: (...a: unknown[]) => warned(...a), error: vi.fn(), success: vi.fn() } }));
vi.mock("./current-user", () => ({ currentUserId: async () => "me" }));
vi.mock("./offline-db", () => ({
  getDirtyEntries: async () => {
    listings++;
    return [...rows.values()].filter((r) => r.dirty).map((r) => ({ id: r.id, deleted: r.deleted, updatedAt: r.report.updatedAt }));
  },
  getCachedRow: async (id: string) => { reads.push(id); return rows.get(id); },
  markSynced: async (id: string, at?: number) => {
    marked.push({ id, at });
    const row = rows.get(id);
    // As the real one: only the copy that was sent is marked.
    if (row && !row.deleted && (at === undefined || row.report.updatedAt === at)) row.dirty = false;
  },
  removeCachedReport: async (id: string) => { removed.push(id); rows.delete(id); },
  replaceIfUnchanged: async (report: SurveyReport, sentAt: number) => {
    replaced.push({ id: report.id, sentAt });
    if (replaceAnswer) rows.set(report.id, { id: report.id, report, dirty: false, deleted: false });
    return replaceAnswer;
  },
}));
vi.mock("./reports-remote", () => ({
  remoteSaveReport: (report: SurveyReport) => {
    sent.push({ id: report.id, updatedAt: report.updatedAt });
    return saveReply(report);
  },
  remoteDeleteReport: async (id: string) => { deletedRemotely.push(id); },
}));

const engine = await import("./sync-engine");

const report = (id: string, updatedAt: number, extra: Partial<SurveyReport> = {}): SurveyReport =>
  ({ id, updatedAt, placeName: id, items: [], ...extra } as unknown as SurveyReport);

const hold = (id: string, updatedAt: number, flags: Partial<Row> = {}) =>
  rows.set(id, { id, report: report(id, updatedAt), dirty: true, deleted: false, userId: "me", ...flags });

/** A promise the test settles when it chooses. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  rows.clear();
  reads.length = 0; marked.length = 0; removed.length = 0; replaced.length = 0;
  sent.length = 0; deletedRemotely.length = 0;
  replaceAnswer = true;
  listings = 0;
  saveReply = async (r) => ({ status: "saved", report: r });
  warned.mockReset();
});
afterEach(() => { vi.useRealTimers(); });

describe("a run of the sync loop", () => {
  it("reads nothing when nothing is waiting", async () => {
    rows.set("clean", { id: "clean", report: report("clean", 1), dirty: false, deleted: false });
    await engine.syncPendingReports();
    expect(reads).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("reads only the reports that are waiting, one at a time", async () => {
    hold("a", 100);
    hold("b", 200);
    rows.set("clean", { id: "clean", report: report("clean", 1), dirty: false, deleted: false });

    let inFlight = 0;
    let most = 0;
    saveReply = async (r) => {
      inFlight++;
      most = Math.max(most, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight--;
      return { status: "saved", report: r };
    };

    await engine.syncPendingReports();

    expect(reads.sort()).toEqual(["a", "b"]);
    expect(most).toBe(1);
    expect(engine.getSyncStatus()).toEqual({ syncing: false, pendingCount: 0 });
  });

  it("marks as sent the copy that went, by its own stamp", async () => {
    hold("a", 100);
    await engine.syncPendingReports();
    expect(marked).toEqual([{ id: "a", at: 100 }]);
    expect(rows.get("a")?.dirty).toBe(false);
  });

  it("sends a deletion and forgets the report", async () => {
    hold("gone", 100, { deleted: true });
    await engine.syncPendingReports();
    expect(deletedRemotely).toEqual(["gone"]);
    expect(removed).toEqual(["gone"]);
    // A deleted report is not read to be deleted.
    expect(reads).toEqual([]);
  });

  it("leaves a report waiting when the server could not be reached", async () => {
    hold("a", 100);
    saveReply = async () => { throw new Error("Failed to fetch"); };
    await engine.syncPendingReports();
    expect(rows.get("a")?.dirty).toBe(true);
    expect(engine.getSyncStatus()).toEqual({ syncing: false, pendingCount: 1 });
  });
});

// Owner, 26.12.2026: no report is ever deleted to make room for another.
describe("a server with no room left", () => {
  const full = async () => { throw { code: "53100", message: "could not extend file" }; };

  it("deletes nothing, keeps the report waiting, and says so once", async () => {
    hold("a", 100);
    hold("b", 200);
    rows.set("old", { id: "old", report: report("old", 1), dirty: false, deleted: false });
    saveReply = full;

    await engine.syncPendingReports();
    await engine.syncPendingReports();

    expect(deletedRemotely).toEqual([]);
    expect(removed).toEqual([]);
    expect(rows.has("old")).toBe(true);
    expect(rows.get("a")?.dirty).toBe(true);
    expect(rows.get("b")?.dirty).toBe(true);
    expect(warned).toHaveBeenCalledTimes(1);
  });

  it("sends the report once there is room again", async () => {
    hold("a", 100);
    saveReply = full;
    await engine.syncPendingReports();
    saveReply = async (r) => ({ status: "saved", report: r });
    await engine.syncPendingReports();
    expect(rows.get("a")?.dirty).toBe(false);
    expect(deletedRemotely).toEqual([]);
  });
});

describe("words typed while an upload is on its way", () => {
  // The upload of a report with photographs takes seconds on a phone, and
  // the consultant does not stop typing for it.
  it("are sent too, in a second round, and the report is not called sent before", async () => {
    vi.useFakeTimers();
    hold("a", 100);
    const first = deferred<unknown>();
    saveReply = () => first.promise;

    const run = engine.syncPendingReports();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([{ id: "a", updatedAt: 100 }]);

    // Saved again, and the save asks for a sync, while the first is in flight.
    rows.set("a", { id: "a", report: report("a", 150, { placeName: "more words" }), dirty: true, deleted: false, userId: "me" });
    saveReply = async (r) => ({ status: "saved", report: r });
    void engine.syncPendingReports();

    first.resolve({ status: "saved", report: report("a", 100) });
    await vi.advanceTimersByTimeAsync(0);
    // The copy that went was the old one: the report is still waiting.
    expect(marked).toEqual([{ id: "a", at: 100 }]);
    expect(rows.get("a")?.dirty).toBe(true);

    await vi.advanceTimersByTimeAsync(engine.RERUN_GAP_MS + 50);
    await run;
    expect(sent).toEqual([{ id: "a", updatedAt: 100 }, { id: "a", updatedAt: 150 }]);
    expect(rows.get("a")?.dirty).toBe(false);
  });

  it("are not uploaded back to back: the second round waits a moment", async () => {
    vi.useFakeTimers();
    hold("a", 100);
    const first = deferred<unknown>();
    saveReply = () => first.promise;
    const run = engine.syncPendingReports();
    await vi.advanceTimersByTimeAsync(0);
    void engine.syncPendingReports();
    first.resolve({ status: "saved", report: report("a", 100) });
    rows.get("a")!.report = report("a", 150);
    rows.get("a")!.dirty = true;
    saveReply = async (r) => ({ status: "saved", report: r });

    await vi.advanceTimersByTimeAsync(engine.RERUN_GAP_MS - 500);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(600);
    await run;
    expect(sent).toHaveLength(2);
  });
});

describe("a report saved by the editor while it is being written", () => {
  it("is sent when the writing pauses, not after every save", async () => {
    vi.useFakeTimers();
    hold("a", 100);

    engine.syncSoon();
    await vi.advanceTimersByTimeAsync(2_000);
    engine.syncSoon();
    await vi.advanceTimersByTimeAsync(2_000);
    engine.syncSoon();
    await vi.advanceTimersByTimeAsync(engine.QUIET_BEFORE_UPLOAD_MS - 500);
    expect(sent).toEqual([]);

    await vi.advanceTimersByTimeAsync(600);
    expect(sent).toEqual([{ id: "a", updatedAt: 100 }]);
  });

  it("does not wait for ever when the writing never pauses", async () => {
    vi.useFakeTimers();
    hold("a", 100);
    for (let t = 0; t < engine.LONGEST_WAIT_MS + 4_000; t += 2_000) {
      engine.syncSoon();
      await vi.advanceTimersByTimeAsync(2_000);
      if (sent.length) break;
    }
    expect(sent).toHaveLength(1);
  });

  it("goes at once when a sync is asked for outright — leaving the report, saving, putting the app away", async () => {
    vi.useFakeTimers();
    hold("a", 100);
    engine.syncSoon();
    await engine.syncPendingReports();
    expect(sent).toEqual([{ id: "a", updatedAt: 100 }]);

    // And the wait that was pending does not fire a second run afterwards.
    const before = listings;
    await vi.advanceTimersByTimeAsync(engine.QUIET_BEFORE_UPLOAD_MS + 1_000);
    expect(listings).toBe(before);
  });

  it("tells whoever shows 'waiting to be sent' to look again", () => {
    vi.useFakeTimers();
    const seen = vi.fn();
    const stop = engine.subscribeSyncStatus(seen);
    seen.mockClear();
    engine.syncSoon();
    expect(seen).toHaveBeenCalledTimes(1);
    stop();
    vi.clearAllTimers();
  });
});

describe("the server holding a newer copy than the one sent", () => {
  it("takes the server's copy and says so", async () => {
    hold("a", 100);
    saveReply = async () => ({ status: "stale", report: report("a", 500, { placeName: "edited at the office" }) });
    await engine.syncPendingReports();
    expect(replaced).toEqual([{ id: "a", sentAt: 100 }]);
    expect(warned).toHaveBeenCalledTimes(1);
    expect(marked).toEqual([]);
  });

  // Typed again while that upload was on its way: the server's copy must not
  // land on top of those words, and nobody is told they were lost.
  it("keeps what was written here meanwhile, and says nothing", async () => {
    hold("a", 100);
    replaceAnswer = false;
    saveReply = async () => ({ status: "stale", report: report("a", 500) });
    await engine.syncPendingReports();
    expect(warned).not.toHaveBeenCalled();
    expect(rows.get("a")?.dirty).toBe(true);
  });
});
