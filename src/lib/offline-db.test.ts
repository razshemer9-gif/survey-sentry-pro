import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import type { SurveyReport } from "./types";

/**
 * The reports kept on the phone.
 *
 * The app froze, and on an iPhone closed, because every question about the
 * reports on the device was answered by reading all of them — photographs
 * and all — and one of those questions was asked every thirty seconds and
 * after every autosave. These tests hold the two halves of the repair: the
 * everyday questions read no report at all, and nothing that was on a phone
 * before the change is lost or hidden by it.
 */

// A thumbnail needs a canvas, which the test browser has not got.
vi.mock("./cover-thumb", () => ({
  THUMB_SIZE: 156,
  coverThumb: async (cover: string) => `thumb:${cover.length}`,
}));

const db = await import("./offline-db");

const PHOTO = `data:image/jpeg;base64,${"A".repeat(4000)}`;
const OTHER_PHOTO = `data:image/jpeg;base64,${"B".repeat(5000)}`;

const report = (id: string, updatedAt: number, extra: Partial<SurveyReport> = {}): SurveyReport => ({
  id, createdAt: 1, updatedAt, placeName: `place ${id}`, clientName: "", address: "",
  surveyDate: "2026-12-21", surveyType: "education_safety", generalNotes: "",
  ownerId: "me",
  items: [{ id: `${id}-1`, title: "finding", status: "non_compliant", notes: "", estimatedCost: 0, photo: PHOTO }],
  ...extra,
} as SurveyReport);

/** The database as the app before this change left it: one store, no small rows. */
function seedOldDatabase(rows: unknown[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("survey-sentry-offline", 1);
    req.onupgradeneeded = () => { req.result.createObjectStore("reports", { keyPath: "id" }); };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const conn = req.result;
      const tx = conn.transaction("reports", "readwrite");
      for (const row of rows) tx.objectStore("reports").put(row);
      tx.oncomplete = () => { conn.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  });
}

/** Which stores were read from, and how, while `work` ran. */
async function readsDuring(work: () => Promise<unknown>): Promise<string[]> {
  const seen: string[] = [];
  const spies = (["get", "getAll", "openCursor"] as const).map((method) => {
    const original = IDBObjectStore.prototype[method] as (...args: unknown[]) => unknown;
    return vi.spyOn(IDBObjectStore.prototype, method).mockImplementation(function (this: IDBObjectStore, ...args: unknown[]) {
      seen.push(`${this.name}.${method}`);
      return original.apply(this, args);
    } as never);
  });
  try {
    await work();
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
  return seen;
}

/** Let the thumbnail queue, which runs after a save, finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** The app closed and opened again: same storage, nothing remembered. */
const relaunch = () => db.resetOfflineDbForTests();

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  db.resetOfflineDbForTests();
});
afterEach(() => { vi.restoreAllMocks(); });

describe("a phone that already held reports before the change", () => {
  const OLD = [
    { id: "clean", report: report("clean", 100, { coverPhoto: PHOTO }), dirty: false, deleted: false, userId: "me" },
    { id: "unsent", report: report("unsent", 200), dirty: true, deleted: false, userId: "me" },
    { id: "deleted", report: report("deleted", 300), dirty: true, deleted: true, userId: "me" },
    // Cached before rows recorded an account: the report itself says whose it is.
    { id: "no-account", report: report("no-account", 400), dirty: true, deleted: false },
    { id: "someone-else", report: report("someone-else", 500, { ownerId: "other" }), dirty: true, deleted: false, userId: "other" },
  ];

  it("still shows every report of this account, and none of anybody else's", async () => {
    await seedOldDatabase(OLD);
    const rows = await db.getCachedSummaries("me");
    expect(rows.map((r) => r.id).sort()).toEqual(["clean", "no-account", "unsent"]);
    expect(rows.find((r) => r.id === "clean")?.placeName).toBe("place clean");
  });

  it("still knows what was waiting to be sent, deletions included", async () => {
    await seedOldDatabase(OLD);
    const waiting = await db.getDirtyEntries("me");
    expect(waiting.map((w) => w.id).sort()).toEqual(["deleted", "no-account", "unsent"]);
    expect(waiting.find((w) => w.id === "deleted")?.deleted).toBe(true);
    expect(waiting.find((w) => w.id === "unsent")?.updatedAt).toBe(200);
  });

  it("opens a report with everything in it", async () => {
    await seedOldDatabase(OLD);
    const opened = await db.getCachedReport("clean", "me");
    expect(opened?.coverPhoto).toBe(PHOTO);
    expect(opened?.items[0].photo).toBe(PHOTO);
  });

  it("opens one report without waiting for all the others to be indexed", async () => {
    await seedOldDatabase(OLD);
    const reads = await readsDuring(() => db.getCachedStamp("unsent"));
    // The one report asked about, and no other.
    expect(reads.filter((r) => r.startsWith("reports."))).toEqual(["reports.get"]);
    expect((await db.getCachedStamp("unsent"))?.dirty).toBe(true);
  });

  // An upgrade done in one piece is undone in one piece: a phone that closed
  // the app partway would begin again from nothing on every launch.
  it("carries on where it stopped if the app is closed partway", async () => {
    await seedOldDatabase(OLD);
    await db.isDirty("unsent");          // one report indexed, then the app is closed
    relaunch();
    const reads = await readsDuring(() => db.getCachedSummaries("me"));
    // Four left to index — not all five again.
    expect(reads.filter((r) => r === "reports.get")).toHaveLength(4);
    expect((await db.getCachedSummaries("me")).map((r) => r.id).sort()).toEqual(["clean", "no-account", "unsent"]);
  });

  it("indexes them once, not on every launch", async () => {
    await seedOldDatabase(OLD);
    await db.getCachedSummaries("me");
    relaunch();
    const reads = await readsDuring(() => db.getCachedSummaries("me"));
    expect(reads.filter((r) => r.startsWith("reports."))).toEqual([]);
  });

  it("is not stopped by one report it cannot make sense of", async () => {
    await seedOldDatabase([...OLD, { id: "broken", report: null, dirty: false, deleted: false, userId: "me" }]);
    const rows = await db.getCachedSummaries("me");
    expect(rows.map((r) => r.id).sort()).toEqual(["broken", "clean", "no-account", "unsent"]);
  });
});

describe("the questions asked all day", () => {
  beforeEach(async () => {
    await db.putCachedReport(report("a", 100, { coverPhoto: PHOTO }), false, "me");
    await db.putCachedReport(report("b", 200), true, "me");
    await db.putCachedReport(report("c", 300), false, "me");
    await settle();
  });

  it("list the reports without reading a single one", async () => {
    const reads = await readsDuring(() => db.getCachedSummaries("me"));
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.filter((r) => r.startsWith("reports."))).toEqual([]);
  });

  it("find what is waiting to be sent without reading a single one", async () => {
    const reads = await readsDuring(async () => {
      expect((await db.getDirtyEntries("me")).map((w) => w.id)).toEqual(["b"]);
      expect(await db.isDirty("b")).toBe(true);
      expect(await db.isDirty("a")).toBe(false);
    });
    expect(reads.filter((r) => r.startsWith("reports."))).toEqual([]);
  });

  it("hand a list no photographs, only the cover at the size of a row", async () => {
    const rows = await db.getCachedSummaries("me");
    const a = rows.find((r) => r.id === "a")!;
    expect(a.coverPhoto).toBe(`thumb:${PHOTO.length}`);
    expect(a.items).toEqual([]);
    expect(JSON.stringify(rows)).not.toContain("data:image");
    // And a row is marked as not being the report, so it cannot be saved as one.
    expect(rows.every((r) => r.summaryOnly === true)).toBe(true);
  });

  it("keep what the lists show: names, dates, type, owner", async () => {
    const [b] = (await db.getCachedSummaries("me")).filter((r) => r.id === "b");
    expect(b).toMatchObject({
      placeName: "place b", surveyDate: "2026-12-21", surveyType: "education_safety", updatedAt: 200, ownerId: "me",
    });
  });
});

describe("the cover in a list", () => {
  it("is made again when the cover photograph is changed", async () => {
    await db.putCachedReport(report("a", 100, { coverPhoto: PHOTO }), false, "me");
    await settle();
    await db.putCachedReport(report("a", 200, { coverPhoto: OTHER_PHOTO }), true, "me");
    await settle();
    const [a] = await db.getCachedSummaries("me");
    expect(a.coverPhoto).toBe(`thumb:${OTHER_PHOTO.length}`);
  });

  it("is not made again on every save of the same cover", async () => {
    const thumbs = await import("./cover-thumb");
    const made = vi.spyOn(thumbs, "coverThumb");
    await db.putCachedReport(report("a", 100, { coverPhoto: PHOTO }), false, "me");
    await settle();
    await db.putCachedReport(report("a", 200, { coverPhoto: PHOTO, placeName: "renamed" }), true, "me");
    await db.putCachedReport(report("a", 300, { coverPhoto: PHOTO, placeName: "renamed again" }), true, "me");
    await settle();
    expect(made).toHaveBeenCalledTimes(1);
    expect((await db.getCachedSummaries("me"))[0].coverPhoto).toBe(`thumb:${PHOTO.length}`);
  });

  it("is made the first time it is looked at, for a report from before", async () => {
    await seedOldDatabase([
      { id: "old", report: report("old", 100, { coverPhoto: PHOTO }), dirty: false, deleted: false, userId: "me" },
    ]);
    const [before] = await db.getCachedSummaries("me");
    expect(before.coverPhoto).toBeUndefined();
    expect(before.coverPending).toBe(true);

    expect(await db.ensureCoverThumb("old")).toBe(`thumb:${PHOTO.length}`);

    const [after] = await db.getCachedSummaries("me");
    expect(after.coverPhoto).toBe(`thumb:${PHOTO.length}`);
    expect(after.coverPending).toBeUndefined();
  });

  it("goes when the cover photograph is removed", async () => {
    await db.putCachedReport(report("a", 100, { coverPhoto: PHOTO }), false, "me");
    await settle();
    await db.putCachedReport(report("a", 200), true, "me");
    const [a] = await db.getCachedSummaries("me");
    expect(a.coverPhoto).toBeUndefined();
    expect(a.coverPending).toBeUndefined();
  });
});

describe("marking a report as sent", () => {
  it("marks the copy that was sent", async () => {
    await db.putCachedReport(report("a", 100), true, "me");
    await db.markSynced("a", 100);
    expect(await db.isDirty("a")).toBe(false);
    expect(await db.getDirtyEntries("me")).toEqual([]);
  });

  // The consultant kept typing while a slow upload was on its way. Calling
  // the report sent would leave the newer words on the phone only — and the
  // next opening would replace them with the server's older copy.
  it("leaves it waiting when it was saved again while the upload was on its way", async () => {
    await db.putCachedReport(report("a", 100), true, "me");
    await db.putCachedReport(report("a", 150, { placeName: "typed during the upload" }), true, "me");
    await db.markSynced("a", 100);
    expect(await db.isDirty("a")).toBe(true);
    expect((await db.getDirtyEntries("me"))[0].updatedAt).toBe(150);
  });

  it("does not bring back a report deleted while the upload was on its way", async () => {
    await db.putCachedReport(report("a", 100), true, "me");
    await db.markDeletedLocally("a", "me");
    await db.markSynced("a", 100);
    expect((await db.getDirtyEntries("me"))[0]).toMatchObject({ id: "a", deleted: true });
    expect(await db.getCachedSummaries("me")).toEqual([]);
  });

  it("rewrites the small row only, not the report beside it", async () => {
    await db.putCachedReport(report("a", 100), true, "me");
    const puts: string[] = [];
    const original = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...args: unknown[]) {
      puts.push(this.name);
      return (original as (...a: unknown[]) => unknown).apply(this, args);
    } as never);
    await db.markSynced("a", 100);
    expect(puts).toEqual(["meta"]);
  });
});

describe("a copy that came down from the server", () => {
  it("is kept when the device has none", async () => {
    expect(await db.putServerCopy(report("a", 100), "me")).toBe(true);
    expect((await db.getCachedReport("a", "me"))?.updatedAt).toBe(100);
    expect(await db.isDirty("a")).toBe(false);
  });

  it("replaces an older copy", async () => {
    await db.putCachedReport(report("a", 100), false, "me");
    expect(await db.putServerCopy(report("a", 200, { placeName: "edited at the office" }), "me")).toBe(true);
    expect((await db.getCachedReport("a", "me"))?.placeName).toBe("edited at the office");
  });

  // Opened and edited while its own copy was still on the way down: the copy
  // used to land on top of the edit, and mark the report as sent.
  it("is never written over work that has not been sent", async () => {
    await db.putCachedReport(report("a", 100, { placeName: "written on site" }), true, "me");
    expect(await db.putServerCopy(report("a", 900, { placeName: "server" }), "me")).toBe(false);
    expect((await db.getCachedReport("a", "me"))?.placeName).toBe("written on site");
    expect(await db.isDirty("a")).toBe(true);
  });

  it("is never written over a report deleted here", async () => {
    await db.putCachedReport(report("a", 100), false, "me");
    await db.markDeletedLocally("a", "me");
    expect(await db.putServerCopy(report("a", 900), "me")).toBe(false);
    expect(await db.getCachedReport("a", "me")).toBeUndefined();
  });

  it("is not written when the device's copy is as new", async () => {
    await db.putCachedReport(report("a", 200, { placeName: "here" }), false, "me");
    expect(await db.putServerCopy(report("a", 200, { placeName: "there" }), "me")).toBe(false);
    expect(await db.putServerCopy(report("a", 150, { placeName: "older" }), "me")).toBe(false);
    expect((await db.getCachedReport("a", "me"))?.placeName).toBe("here");
  });

  it("protects unsent work that was on the phone from before the change", async () => {
    await seedOldDatabase([
      { id: "a", report: report("a", 100, { placeName: "written on site" }), dirty: true, deleted: false, userId: "me" },
    ]);
    expect(await db.putServerCopy(report("a", 900, { placeName: "server" }), "me")).toBe(false);
    expect((await db.getCachedReport("a", "me"))?.placeName).toBe("written on site");
  });
});

describe("the server holding a newer copy than the one that was sent", () => {
  it("takes the server's copy when nothing has changed here since", async () => {
    await db.putCachedReport(report("a", 100), true, "me");
    expect(await db.replaceIfUnchanged(report("a", 500, { placeName: "server" }), 100, "me")).toBe(true);
    expect((await db.getCachedReport("a", "me"))?.placeName).toBe("server");
    expect(await db.isDirty("a")).toBe(false);
  });

  it("keeps what was written here meanwhile", async () => {
    await db.putCachedReport(report("a", 100), true, "me");
    await db.putCachedReport(report("a", 150, { placeName: "typed since" }), true, "me");
    expect(await db.replaceIfUnchanged(report("a", 500, { placeName: "server" }), 100, "me")).toBe(false);
    expect((await db.getCachedReport("a", "me"))?.placeName).toBe("typed since");
    expect(await db.isDirty("a")).toBe(true);
  });
});

describe("deleting a report", () => {
  it("takes it off the device's lists at once and queues the deletion", async () => {
    await db.putCachedReport(report("a", 100), false, "me");
    await db.markDeletedLocally("a", "me");
    expect(await db.getCachedSummaries("me")).toEqual([]);
    expect(await db.getCachedReport("a", "me")).toBeUndefined();
    expect(await db.getDirtyEntries("me")).toEqual([{ id: "a", deleted: true, updatedAt: 100 }]);
  });

  // A row that came from the server's list and was never opened on this
  // phone. There was nothing to mark, so the deletion was dropped without a
  // word and the report was back at the next refresh.
  it("queues the deletion of a report this device never held", async () => {
    await db.markDeletedLocally("never-opened", "me");
    expect(await db.getDirtyEntries("me")).toEqual([{ id: "never-opened", deleted: true, updatedAt: 0 }]);
    expect(await db.getCachedSummaries("me")).toEqual([]);
    // And somebody else signing in is not handed it.
    expect(await db.getDirtyEntries("other")).toEqual([]);
  });

  it("is forgotten once the server has deleted it", async () => {
    await db.putCachedReport(report("a", 100), false, "me");
    await db.markDeletedLocally("a", "me");
    await db.removeCachedReport("a");
    expect(await db.getDirtyEntries("me")).toEqual([]);
    expect(await db.getCachedStamp("a")).toBeUndefined();
  });
});

describe("two accounts on one phone", () => {
  beforeEach(async () => {
    await db.putCachedReport(report("mine", 100), true, "me");
    await db.putCachedReport(report("theirs", 200, { ownerId: "other" }), true, "other");
  });

  it("shows each only their own", async () => {
    expect((await db.getCachedSummaries("me")).map((r) => r.id)).toEqual(["mine"]);
    expect((await db.getCachedSummaries("other")).map((r) => r.id)).toEqual(["theirs"]);
    expect(await db.getCachedSummaries(null)).toEqual([]);
    expect(await db.getCachedReport("theirs", "me")).toBeUndefined();
  });

  it("sends each only their own, and keeps the other's until they are back", async () => {
    expect((await db.getDirtyEntries("me")).map((w) => w.id)).toEqual(["mine"]);
    expect((await db.getDirtyEntries("other")).map((w) => w.id)).toEqual(["theirs"]);
  });

  it("clears one account's sent reports and nobody's unsent work", async () => {
    await db.putCachedReport(report("mine-sent", 300), false, "me");
    await db.clearCacheFor("me");
    expect((await db.getCachedSummaries("me")).map((r) => r.id)).toEqual(["mine"]);
    expect((await db.getCachedSummaries("other")).map((r) => r.id)).toEqual(["theirs"]);
  });
});
