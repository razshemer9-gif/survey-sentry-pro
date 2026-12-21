import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SurveyReport } from "./types";

// The whole list comes from the summary call. Bringing recent reports down in
// full is only a convenience for working offline, and must never be able to
// take the list down with it — which is exactly what it did: a new phone,
// with nothing cached, showed two reports out of two hundred and
// seventy-seven.
const remoteRecentOwnStamps = vi.fn();
const remoteListReportSummaries = vi.fn();
const remoteGetReport = vi.fn();
/** What the device holds, as list rows. */
const cached: SurveyReport[] = [];
/** Reports on the device still waiting to be sent or deleted. */
const waiting: { id: string; deleted: boolean; updatedAt: number }[] = [];
/** Which copy of each report the device holds. */
const held = new Map<string, { updatedAt: number; dirty: boolean; deleted: boolean }>();
const kept: string[] = [];

vi.mock("./reports-remote", () => ({
  remoteRecentOwnStamps: (...a: unknown[]) => remoteRecentOwnStamps(...a),
  remoteListReportSummaries: () => remoteListReportSummaries(),
  remoteGetReport: (id: string) => remoteGetReport(id),
  remoteReportStamp: vi.fn(async () => undefined),
  remoteSaveReport: vi.fn(),
  remoteDeleteReport: vi.fn(),
  remoteListReportAuthors: vi.fn(async () => ({})),
}));
vi.mock("./offline-db", () => ({
  getCachedSummaries: async () => cached,
  getCachedReport: async () => undefined,
  getCachedStamp: async (id: string) => {
    const stamp = held.get(id);
    return stamp ? { ...stamp, belongsTo: () => true } : undefined;
  },
  getDirtyEntries: async () => waiting,
  putCachedReport: async () => {},
  rememberReportNos: async () => {},
  putServerCopy: async (r: SurveyReport) => { kept.push(r.id); return true; },
  isDirty: async () => false,
  markDeletedLocally: async () => {},
  rowBelongsTo: () => true,
}));
vi.mock("./sync-engine", () => ({ startSyncEngine: () => {}, syncPendingReports: async () => {} }));
vi.mock("./supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: "owner-uuid" } } } }) } },
}));

const report = (id: string): SurveyReport =>
  ({ id, placeName: id, items: [], updatedAt: Number(id) } as unknown as SurveyReport);

const { listReports, refreshReports, prefetchRecentReports, getLastRefreshError } = await import("./storage");

beforeEach(() => {
  cached.length = 0;
  waiting.length = 0;
  kept.length = 0;
  held.clear();
  remoteRecentOwnStamps.mockReset().mockResolvedValue([]);
  remoteListReportSummaries.mockReset().mockResolvedValue([]);
  remoteGetReport.mockReset().mockImplementation(async (id: string) => report(id));
});

describe("the list of reports", () => {
  it("shows the whole list even when bringing reports down fails", async () => {
    remoteRecentOwnStamps.mockRejectedValue(new Error("canceling statement due to statement timeout"));
    remoteListReportSummaries.mockResolvedValue([report("3"), report("2"), report("1")]);

    const list = await refreshReports();

    expect(remoteListReportSummaries).toHaveBeenCalled();
    expect(list.map((r) => r.id)).toEqual(["3", "2", "1"]);
  });

  it("asks for the list first, not after the heavy fetch", async () => {
    const order: string[] = [];
    remoteRecentOwnStamps.mockImplementation(async () => { order.push("recent"); return []; });
    remoteListReportSummaries.mockImplementation(async () => { order.push("summaries"); return []; });

    await refreshReports();

    expect(order).toEqual(["summaries", "recent"]);
  });

  it("downloads no report to draw the list", async () => {
    remoteListReportSummaries.mockResolvedValue([report("3"), report("2")]);
    await listReports();
    expect(remoteRecentOwnStamps).not.toHaveBeenCalled();
    expect(remoteGetReport).not.toHaveBeenCalled();
  });

  it("says so when the list itself could not be fetched", async () => {
    remoteListReportSummaries.mockRejectedValue(new Error("offline"));
    await listReports();
    expect(getLastRefreshError()).toContain("offline");
  });

  it("keeps the device's row over the server's, and adds the rest", async () => {
    cached.push({ ...report("2"), placeName: "full copy" } as SurveyReport);
    remoteListReportSummaries.mockResolvedValue([report("3"), report("2"), report("1")]);

    const list = await listReports();

    expect(list.map((r) => r.id)).toEqual(["3", "2", "1"]);
    expect(list.find((r) => r.id === "2")?.placeName).toBe("full copy");
  });

  // Edited at the office while this phone was away. The list should say what
  // the report is called now — and still carry what the server's short list
  // leaves out, which for a טופס 8 is its very name.
  it("takes the server's words when its copy is the newer, and keeps what only the device knows", async () => {
    cached.push({ ...report("2"), placeName: "old name", form8BusinessName: "the business" } as SurveyReport);
    remoteListReportSummaries.mockResolvedValue([{ ...report("2"), placeName: "new name", updatedAt: 50 }]);

    const [row] = await listReports();

    expect(row.placeName).toBe("new name");
    expect(row.updatedAt).toBe(50);
    expect(row.form8BusinessName).toBe("the business");
  });

  it("shows unsent work as the device has it, whatever the server says", async () => {
    cached.push({ ...report("2"), placeName: "written on site" } as SurveyReport);
    waiting.push({ id: "2", deleted: false, updatedAt: 2 });
    remoteListReportSummaries.mockResolvedValue([{ ...report("2"), placeName: "server", updatedAt: 50 }]);

    const [row] = await listReports();

    expect(row.placeName).toBe("written on site");
  });

  // Deleted here, with the deletion still on its way: the server lists the
  // report for a moment longer, and it used to come back onto the screen.
  it("keeps a report deleted here off the list until the server has caught up", async () => {
    waiting.push({ id: "2", deleted: true, updatedAt: 2 });
    remoteListReportSummaries.mockResolvedValue([report("3"), report("2"), report("1")]);

    const list = await listReports();

    expect(list.map((r) => r.id)).toEqual(["3", "1"]);
  });
});

describe("keeping recent reports on the device", () => {
  it("asks which reports are recent, not for the reports themselves", async () => {
    await prefetchRecentReports();
    const [limit] = remoteRecentOwnStamps.mock.calls[0] as [number | undefined];
    expect(limit === undefined || limit <= 25).toBe(true);
    expect(remoteGetReport).not.toHaveBeenCalled();
  });

  it("downloads only what the device lacks", async () => {
    remoteRecentOwnStamps.mockResolvedValue([
      { id: "current", updatedAt: 100 },
      { id: "behind", updatedAt: 200 },
      { id: "missing", updatedAt: 300 },
    ]);
    held.set("current", { updatedAt: 100, dirty: false, deleted: false });
    held.set("behind", { updatedAt: 150, dirty: false, deleted: false });

    await prefetchRecentReports();

    expect(remoteGetReport.mock.calls.map(([id]) => id)).toEqual(["behind", "missing"]);
    expect(kept).toEqual(["behind", "missing"]);
  });

  it("downloads nothing the second time, when nothing has changed", async () => {
    remoteRecentOwnStamps.mockResolvedValue([{ id: "a", updatedAt: 100 }, { id: "b", updatedAt: 200 }]);
    held.set("a", { updatedAt: 100, dirty: false, deleted: false });
    held.set("b", { updatedAt: 200, dirty: false, deleted: false });

    await prefetchRecentReports();

    expect(remoteGetReport).not.toHaveBeenCalled();
  });

  it("leaves unsent work and pending deletions alone, however new the server's copy", async () => {
    remoteRecentOwnStamps.mockResolvedValue([{ id: "unsent", updatedAt: 9_000 }, { id: "deleted", updatedAt: 9_000 }]);
    held.set("unsent", { updatedAt: 10, dirty: true, deleted: false });
    held.set("deleted", { updatedAt: 10, dirty: true, deleted: true });

    await prefetchRecentReports();

    expect(remoteGetReport).not.toHaveBeenCalled();
    expect(kept).toEqual([]);
  });

  it("brings them down one at a time", async () => {
    remoteRecentOwnStamps.mockResolvedValue([{ id: "a", updatedAt: 1 }, { id: "b", updatedAt: 2 }, { id: "c", updatedAt: 3 }]);
    let inFlight = 0;
    let most = 0;
    remoteGetReport.mockImplementation(async (id: string) => {
      inFlight++;
      most = Math.max(most, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return report(id);
    });

    await prefetchRecentReports();

    expect(most).toBe(1);
    expect(kept).toEqual(["a", "b", "c"]);
  });
});
