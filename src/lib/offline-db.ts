// Local-first cache for reports, backed by IndexedDB (no new dependency).
// `storage.ts` reads/writes here first; `sync-engine.ts` pushes dirty rows
// to Supabase in the background via `reports-remote.ts`.
//
// Two stores, written together:
//
//   reports — the report itself, photographs and all. Megabytes each.
//   meta    — beside every report: whose it is, whether it is waiting to be
//             sent, and what a list shows of it. A few kilobytes each.
//
// There used to be only the first, and every question was answered by reading
// all of it: "which reports are waiting to be sent?" — asked every thirty
// seconds and after every autosave — read every photograph of every report
// the phone had ever opened. On a phone with two hundred reports that was two
// hundred megabytes at a time, which froze the app and, on an iPhone, closed
// it. Now those questions read `meta`, and a report is read in full only
// when it is opened or sent — one at a time.
import { toast } from "sonner";
import { coverThumb } from "./cover-thumb";
import { coverSignature, ReportListItem, summaryOf } from "./report-summary";
import { SurveyReport } from "./types";

const DB_NAME = "survey-sentry-offline";
const DB_VERSION = 2;
const STORE = "reports";
const META = "meta";
/** Index over `meta`: only the rows waiting to be sent. */
const PENDING = "pending";

export interface CachedReportRow {
  id: string;
  report: SurveyReport;
  dirty: boolean;
  deleted: boolean;
  /**
   * The account this copy was cached for.
   *
   * IndexedDB belongs to the site, not to whoever is signed in, so without
   * this a second person signing in on the same phone was handed the first
   * one's reports: the list merges the cache, and the cache had never been
   * told that the account had changed. Every read is now filtered by it.
   *
   * Rows written before this existed carry no account and are ignored —
   * they are re-fetched from the server for whoever is actually signed in.
   */
  userId?: string;
}

/**
 * What the device knows about a cached report without opening it.
 *
 * `dirty` and `deleted` are decided here and nowhere else: marking a report
 * as sent rewrites this small row, not the megabytes beside it.
 */
export interface ReportMeta {
  id: string;
  userId?: string;
  ownerId?: string;
  dirty: boolean;
  deleted: boolean;
  /**
   * Present exactly when `dirty` is true. IndexedDB cannot index a boolean,
   * and a row without the property is left out of the index — so the index
   * holds the waiting rows and nothing else, and asking what is waiting
   * reads those rows only.
   */
  pending?: 1;
  /** The report's own updatedAt — which copy of it this is. */
  updatedAt: number;
  /** What a list shows — see ./report-summary. */
  summary: SurveyReport;
  /** Which cover photograph the report has; "" for none. */
  coverSig: string;
  /** That photograph at the size of a list row, once it has been made. */
  thumb?: string;
  /** The coverSig the thumb was made from. */
  thumbSig?: string;
  /** The report's number as the server last gave it (never part of the report). */
  reportNo?: string;
}

/** A report waiting to be sent, as the sync loop needs to know it. */
export interface DirtyEntry {
  id: string;
  deleted: boolean;
  updatedAt: number;
}

/** Whether a cached row may be shown to the account now signed in. */
export function rowBelongsTo(row: CachedReportRow, userId: string | null): boolean {
  if (!userId) return false;
  if (row.userId) return row.userId === userId;
  // No account recorded: the row was cached before this existed. The report
  // itself still says who owns it, and that is just as good an answer — and
  // it has to be asked, because without it a deletion or an edit made before
  // the change would sit in the queue for ever, never sent and never shown.
  return row.report?.ownerId === userId;
}

/** The same rule, asked of the small row. */
export function metaBelongsTo(meta: Pick<ReportMeta, "userId" | "ownerId">, userId: string | null): boolean {
  if (!userId) return false;
  if (meta.userId) return meta.userId === userId;
  return meta.ownerId === userId;
}

/** `pending` made to agree with `dirty` — every write of a small row passes here. */
function flagged(meta: ReportMeta): ReportMeta {
  const next: ReportMeta = { ...meta };
  if (next.dirty) next.pending = 1;
  else delete next.pending;
  return next;
}

/** The small row for a report. Keeps a thumbnail already made of the same cover. */
export function metaOf(row: CachedReportRow, previous?: ReportMeta): ReportMeta {
  const report = row.report;
  const coverSig = coverSignature(report);
  const keepThumb = !!coverSig && !!previous?.thumb && previous.thumbSig === coverSig;
  return flagged({
    id: row.id,
    userId: row.userId,
    ownerId: report?.ownerId,
    dirty: !!row.dirty,
    deleted: !!row.deleted,
    updatedAt: Number(report?.updatedAt) || 0,
    summary: summaryOf(report),
    coverSig,
    ...(previous?.reportNo ? { reportNo: previous.reportNo } : {}),
    ...(keepThumb ? { thumb: previous!.thumb, thumbSig: previous!.thumbSig } : {}),
  });
}

/** A list row from the small row. */
export function listItemOf(meta: ReportMeta): ReportListItem {
  const thumbReady = !!meta.thumb && meta.thumbSig === meta.coverSig;
  return {
    ...meta.summary,
    id: meta.id,
    ...(meta.ownerId ? { ownerId: meta.ownerId } : {}),
    summaryOnly: true,
    ...(meta.reportNo ? { reportNo: meta.reportNo } : {}),
    ...(thumbReady ? { coverPhoto: meta.thumb } : meta.coverSig ? { coverPending: true } : {}),
  };
}

let dbPromise: Promise<IDBDatabase> | null = null;
let blockedToastShown = false;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available in this browser"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => upgrade(req.result);
    // Another tab still has the app open in the build before this one, and
    // holds the database as it was. Nothing can be read until it lets go.
    req.onblocked = () => {
      console.warn("[offline-db] waiting for another tab to release the database");
      if (!blockedToastShown) {
        blockedToastShown = true;
        toast.warning("האתר פתוח בלשונית נוספת בגרסה ישנה. סגור או רענן אותה כדי להמשיך.", { duration: 20_000 });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      const forget = () => { if (dbPromise === opening) dbPromise = null; };
      // A later build asking to upgrade: let it, rather than block it.
      db.onversionchange = () => { db.close(); forget(); };
      // iOS closes the connection behind an app that was put away.
      db.onclose = forget;
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
  dbPromise = opening;
  // A failed open is not remembered: the next call tries again.
  opening.catch(() => { if (dbPromise === opening) dbPromise = null; });
  return opening;
}

/**
 * From one store to two. Only the empty store is made here; the small rows
 * for reports already on the device are written afterwards — see
 * `backfillMeta` for why not in this step.
 */
function upgrade(db: IDBDatabase): void {
  if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
  if (!db.objectStoreNames.contains(META)) {
    const meta = db.createObjectStore(META, { keyPath: "id" });
    meta.createIndex(PENDING, "pending");
  }
}

/** metaOf, for a row of unknown shape: one bad report must not stop the rest. */
function safeMetaOf(row: CachedReportRow): ReportMeta {
  try {
    return metaOf(row);
  } catch {
    return flagged({
      id: row.id,
      userId: row.userId,
      ownerId: row.report?.ownerId,
      dirty: !!row.dirty,
      deleted: !!row.deleted,
      updatedAt: 0,
      summary: { id: row.id, items: [] } as unknown as SurveyReport,
      coverSig: "",
    });
  }
}

/**
 * One transaction. `work` issues the requests and hands back its answer
 * through `set`; the promise settles when the transaction has completed, so
 * a write that resolved is a write that is on the device.
 */
async function run<T>(
  stores: string | string[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction, set: (value: T) => void) => void,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const db = await openDB();
    let tx: IDBTransaction;
    try {
      tx = db.transaction(stores, mode);
    } catch (err) {
      // The connection was closed under us (see onclose above). Open a new
      // one and try once more; a second failure is a real one.
      if (attempt > 0) throw err;
      dbPromise = null;
      try { db.close(); } catch { /* already closed */ }
      continue;
    }
    return await new Promise<T>((resolve, reject) => {
      let result: T | undefined;
      tx.oncomplete = () => resolve(result as T);
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB request failed"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
      try {
        work(tx, (value) => { result = value; });
      } catch (err) {
        try { tx.abort(); } catch { /* already finished */ }
        reject(err);
      }
    });
  }
}

// ── Small rows for reports cached before there were any ─────────────────
//
// A phone that has used the app for months holds its reports in the one old
// store. Each needs its small row before a list or the sync loop can see it.
//
// That is done here, after the database has opened, one report to a
// transaction — not inside the upgrade. An upgrade is all or nothing: on a
// phone holding hundreds of megabytes, an iPhone that closed the app partway
// would undo the lot, and the next launch would begin again from nothing,
// every time. Done this way each report that has its row keeps it, so the
// work survives being interrupted and only what is left is done next time.

let backfilled = false;
let backfilling: Promise<void> | null = null;

/** Resolves once every cached report has its small row. */
function ready(): Promise<void> {
  if (backfilled) return Promise.resolve();
  if (!backfilling) {
    const job = backfillMeta();
    backfilling = job;
    job.catch(() => { if (backfilling === job) backfilling = null; });
  }
  return backfilling;
}

async function backfillMeta(): Promise<void> {
  // Keys only: finding out what is missing reads no report.
  const missing = await run<string[]>([STORE, META], "readonly", (tx, set) => {
    const rows = tx.objectStore(STORE).getAllKeys();
    const metas = tx.objectStore(META).getAllKeys();
    let rowKeys: IDBValidKey[] | undefined;
    let metaKeys: IDBValidKey[] | undefined;
    const compare = () => {
      if (!rowKeys || !metaKeys) return;
      const have = new Set(metaKeys.map(String));
      set(rowKeys.map(String).filter((key) => !have.has(key)));
    };
    rows.onsuccess = () => { rowKeys = rows.result; compare(); };
    metas.onsuccess = () => { metaKeys = metas.result; compare(); };
  });
  let failed = 0;
  for (const id of missing ?? []) {
    try {
      await writeMissingMeta(id);
    } catch (err) {
      failed++;
      console.warn("[offline-db] could not index a cached report", id, err);
    }
  }
  // A report that could not be read is tried again on the next launch.
  backfilled = failed === 0;
}

function writeMissingMeta(id: string): Promise<void> {
  return run<void>([STORE, META], "readwrite", (tx) => {
    const metaStore = tx.objectStore(META);
    const have = metaStore.get(id);
    have.onsuccess = () => {
      if (have.result) return;
      const req = tx.objectStore(STORE).get(id);
      req.onsuccess = () => {
        const row = req.result as CachedReportRow | undefined;
        if (row?.id) metaStore.put(safeMetaOf(row));
      };
    };
  });
}

/**
 * The small row of one report, without waiting for all the others: opening
 * a report on the first launch after the change does not wait for the whole
 * phone to be indexed.
 */
async function ensureMeta(id: string): Promise<void> {
  if (!backfilled) await writeMissingMeta(id);
}

function getMeta(id: string): Promise<ReportMeta | undefined> {
  return run<ReportMeta | undefined>(META, "readonly", (tx, set) => {
    const req = tx.objectStore(META).get(id);
    req.onsuccess = () => set(req.result as ReportMeta | undefined);
  });
}

function getAllMeta(): Promise<ReportMeta[]> {
  return run<ReportMeta[]>(META, "readonly", (tx, set) => {
    const req = tx.objectStore(META).getAll();
    req.onsuccess = () => set((req.result as ReportMeta[] | undefined) ?? []);
  });
}

function getPendingMeta(): Promise<ReportMeta[]> {
  return run<ReportMeta[]>(META, "readonly", (tx, set) => {
    const req = tx.objectStore(META).index(PENDING).getAll();
    req.onsuccess = () => set((req.result as ReportMeta[] | undefined) ?? []);
  });
}

function getRow(id: string): Promise<CachedReportRow | undefined> {
  return run<CachedReportRow | undefined>(STORE, "readonly", (tx, set) => {
    const req = tx.objectStore(STORE).get(id);
    req.onsuccess = () => set(req.result as CachedReportRow | undefined);
  });
}

function deleteBoth(id: string): Promise<void> {
  return run<void>([STORE, META], "readwrite", (tx) => {
    tx.objectStore(STORE).delete(id);
    tx.objectStore(META).delete(id);
  });
}

// ── Public API ──────────────────────────────────────────────────────────

/** A report in full — the only read that carries photographs. */
export async function getCachedReport(id: string, userId: string | null): Promise<SurveyReport | undefined> {
  await ensureMeta(id);
  const meta = await getMeta(id);
  // The small row answers "not here" and "not yours" without the report
  // being read at all.
  if (meta && (meta.deleted || !metaBelongsTo(meta, userId))) return undefined;
  const row = await getRow(id);
  if (!row) return undefined;
  if (!meta && (row.deleted || !rowBelongsTo(row, userId))) return undefined;
  return row.report;
}

export async function putCachedReport(report: SurveyReport, dirty: boolean, userId: string | null): Promise<void> {
  const row: CachedReportRow = { id: report.id, report, dirty, deleted: false, userId: userId ?? undefined };
  let thumbFor = "";
  await run<void>([STORE, META], "readwrite", (tx) => {
    const metaStore = tx.objectStore(META);
    const before = metaStore.get(report.id);
    before.onsuccess = () => {
      const meta = metaOf(row, before.result as ReportMeta | undefined);
      if (meta.coverSig && !meta.thumb) thumbFor = meta.coverSig;
      tx.objectStore(STORE).put(row);
      metaStore.put(meta);
    };
  });
  // After the write, never before it: a save does not wait for a picture.
  if (thumbFor && report.coverPhoto) queueThumb(report.id, report.coverPhoto, thumbFor);
}

/**
 * Everything this account holds on the device, as list rows.
 *
 * No photographs are read: a row carries the cover's thumbnail when one has
 * been made, and `coverPending` when the report has a cover and the
 * thumbnail is still to come — see ensureCoverThumb.
 */
export async function getCachedSummaries(userId: string | null): Promise<ReportListItem[]> {
  await ready();
  const metas = await getAllMeta();
  return metas.filter((m) => !m.deleted && metaBelongsTo(m, userId)).map(listItemOf);
}

/**
 * Reports waiting to be pushed, for this account only. Someone else's unsent
 * work stays where it is — it is not shown, and not pushed under the wrong
 * account; it goes up when they sign back in.
 *
 * Asked every thirty seconds and after every save, so it reads the waiting
 * rows and no others: nearly always none.
 */
export async function getDirtyEntries(userId: string | null): Promise<DirtyEntry[]> {
  await ready();
  const metas = await getPendingMeta();
  return metas
    .filter((m) => m.dirty && metaBelongsTo(m, userId))
    .map((m) => ({ id: m.id, deleted: m.deleted, updatedAt: m.updatedAt }));
}

/** One report in full, with its flags, for the push. */
export async function getCachedRow(id: string): Promise<CachedReportRow | undefined> {
  await ensureMeta(id);
  const [meta, row] = await Promise.all([getMeta(id), getRow(id)]);
  if (!row) return undefined;
  return meta ? { ...row, dirty: meta.dirty, deleted: meta.deleted, userId: meta.userId } : row;
}

/** Which copy of a report the device holds, as the small row says it. */
export interface CachedStamp {
  updatedAt: number;
  dirty: boolean;
  deleted: boolean;
  /** Whether that copy was cached for this account. */
  belongsTo: (userId: string | null) => boolean;
}

/**
 * Which copy of a report the device holds, without reading it — whoever it
 * was cached for, because unsent work is protected whoever's it is.
 */
export async function getCachedStamp(id: string): Promise<CachedStamp | undefined> {
  await ensureMeta(id);
  const meta = await getMeta(id);
  if (!meta) return undefined;
  return {
    updatedAt: meta.updatedAt,
    dirty: meta.dirty,
    deleted: meta.deleted,
    belongsTo: (userId) => metaBelongsTo(meta, userId),
  };
}

/** The number this device last heard for a report. */
export async function getCachedReportNo(id: string): Promise<string | undefined> {
  return (await getMeta(id))?.reportNo;
}

/** Numbers the server gave, kept beside the reports held here (and only those). */
export async function rememberReportNos(numbers: [id: string, reportNo: string][]): Promise<void> {
  if (!numbers.length) return;
  await run<void>(META, "readwrite", (tx) => {
    const store = tx.objectStore(META);
    for (const [id, reportNo] of numbers) {
      const req = store.get(id);
      req.onsuccess = () => {
        const meta = req.result as ReportMeta | undefined;
        if (meta && meta.reportNo !== reportNo) store.put(flagged({ ...meta, reportNo }));
      };
    }
  });
}

export async function isDirty(id: string): Promise<boolean> {
  await ensureMeta(id);
  return !!(await getMeta(id))?.dirty;
}

/**
 * The server now has this report.
 *
 * `pushedUpdatedAt` is the copy that was sent. If the report has been saved
 * again since — the consultant kept typing while a slow upload was on its
 * way — it is still waiting, and stays marked so: calling it sent would
 * leave the newer copy on this device only, to be replaced by the server's
 * older one the next time the report was opened.
 *
 * A report deleted meanwhile also stays as it is; the deletion is the next
 * thing to send.
 */
export async function markSynced(id: string, pushedUpdatedAt?: number): Promise<void> {
  await ensureMeta(id);
  await run<void>(META, "readwrite", (tx) => {
    const store = tx.objectStore(META);
    const req = store.get(id);
    req.onsuccess = () => {
      const meta = req.result as ReportMeta | undefined;
      if (!meta || meta.deleted) return;
      if (pushedUpdatedAt !== undefined && meta.updatedAt !== pushedUpdatedAt) return;
      store.put(flagged({ ...meta, dirty: false }));
    };
  });
}

/**
 * Keep a copy that came down from the server — unless the device is ahead.
 *
 * Decided and written in one step, because the download it follows takes
 * seconds: a report opened and edited while its own copy was on the way
 * down used to be overwritten by that copy when it landed, and marked as
 * sent. So nothing is written over unsent work or a pending deletion, nor
 * over a copy at least as new. Returns whether the copy was kept.
 */
export async function putServerCopy(report: SurveyReport, userId: string | null): Promise<boolean> {
  await ensureMeta(report.id);
  const row: CachedReportRow = { id: report.id, report, dirty: false, deleted: false, userId: userId ?? undefined };
  let thumbFor = "";
  const stored = await run<boolean>([STORE, META], "readwrite", (tx, set) => {
    set(false);
    const metaStore = tx.objectStore(META);
    const before = metaStore.get(report.id);
    before.onsuccess = () => {
      const held = before.result as ReportMeta | undefined;
      if (held && (held.dirty || held.deleted)) return;
      if (held && metaBelongsTo(held, userId) && held.updatedAt >= (Number(report.updatedAt) || 0)) return;
      const meta = metaOf(row, held);
      if (meta.coverSig && !meta.thumb) thumbFor = meta.coverSig;
      tx.objectStore(STORE).put(row);
      metaStore.put(meta);
      set(true);
    };
  });
  if (stored && thumbFor && report.coverPhoto) queueThumb(report.id, report.coverPhoto, thumbFor);
  return stored;
}

/**
 * Take the server's copy in place of the one that was sent — but only if
 * that is still the one held. Edited or deleted since, the local copy stays
 * and goes round again. Returns whether the replacement happened.
 */
export async function replaceIfUnchanged(
  report: SurveyReport,
  sentUpdatedAt: number,
  userId: string | null,
): Promise<boolean> {
  await ensureMeta(report.id);
  const row: CachedReportRow = { id: report.id, report, dirty: false, deleted: false, userId: userId ?? undefined };
  let thumbFor = "";
  const replaced = await run<boolean>([STORE, META], "readwrite", (tx, set) => {
    set(false);
    const metaStore = tx.objectStore(META);
    const before = metaStore.get(report.id);
    before.onsuccess = () => {
      const held = before.result as ReportMeta | undefined;
      if (held && (held.deleted || held.updatedAt !== sentUpdatedAt)) return;
      const meta = metaOf(row, held);
      if (meta.coverSig && !meta.thumb) thumbFor = meta.coverSig;
      tx.objectStore(STORE).put(row);
      metaStore.put(meta);
      set(true);
    };
  });
  if (replaced && thumbFor && report.coverPhoto) queueThumb(report.id, report.coverPhoto, thumbFor);
  return replaced;
}

/**
 * Delete a report: gone from this device's lists at once, and from the
 * server when the sync loop next runs.
 *
 * `userId` matters for a report the device never held — a row that came
 * from the server's list and was never opened here. There was nothing to
 * mark, so the deletion was dropped without a word and the report was back
 * at the next refresh. Now a marker is left for it under the account that
 * asked, and the deletion is sent like any other.
 */
export async function markDeletedLocally(id: string, userId?: string | null): Promise<void> {
  await ensureMeta(id);
  await run<void>(META, "readwrite", (tx) => {
    const store = tx.objectStore(META);
    const req = store.get(id);
    req.onsuccess = () => {
      const meta = req.result as ReportMeta | undefined;
      if (meta) {
        store.put(flagged({ ...meta, deleted: true, dirty: true }));
      } else if (userId) {
        store.put(flagged({
          id, userId, dirty: true, deleted: true, updatedAt: 0,
          summary: { id, items: [] } as unknown as SurveyReport, coverSig: "",
        }));
      }
    };
  });
}

/** Everything this device holds for one account — used when they sign out. */
export async function clearCacheFor(userId: string): Promise<void> {
  await ready();
  const metas = await getAllMeta();
  for (const meta of metas) {
    if (meta.userId === userId && !meta.dirty) await deleteBoth(meta.id);
  }
}

export async function removeCachedReport(id: string): Promise<void> {
  await deleteBoth(id);
}

// ── Cover thumbnails ────────────────────────────────────────────────────
// One at a time, and never in the way of a save.

let thumbQueue: Promise<unknown> = Promise.resolve();
const thumbRequests = new Map<string, Promise<string | undefined>>();

function storeThumb(id: string, coverSig: string, thumb: string): Promise<void> {
  return run<void>(META, "readwrite", (tx) => {
    const store = tx.objectStore(META);
    const req = store.get(id);
    req.onsuccess = () => {
      const meta = req.result as ReportMeta | undefined;
      // The cover may have been changed, or the report removed, meanwhile.
      if (meta && meta.coverSig === coverSig) store.put(flagged({ ...meta, thumb, thumbSig: coverSig }));
    };
  });
}

function queueThumb(id: string, cover: string, coverSig: string): void {
  thumbQueue = thumbQueue.then(async () => {
    const thumb = await coverThumb(cover);
    if (thumb) await storeThumb(id, coverSig, thumb);
  }).catch(() => { /* a list without a picture, nothing more */ });
}

/**
 * The cover thumbnail of a cached report, made now if it has not been.
 *
 * For reports cached before thumbnails existed. A list row asks when it
 * comes on screen, so the work done is the work looked at, and it is done
 * once: the thumbnail is kept beside the report from then on.
 */
export function ensureCoverThumb(id: string): Promise<string | undefined> {
  const waiting = thumbRequests.get(id);
  if (waiting) return waiting;
  const job = thumbQueue.then(async () => {
    await ensureMeta(id);
    const meta = await getMeta(id);
    if (!meta || !meta.coverSig) return undefined;
    if (meta.thumb && meta.thumbSig === meta.coverSig) return meta.thumb;
    const row = await getRow(id);
    const cover = row?.report?.coverPhoto;
    if (!cover) return undefined;
    const thumb = await coverThumb(cover);
    if (!thumb) return undefined;
    await storeThumb(id, coverSignature(row!.report), thumb);
    return thumb;
  }).catch(() => undefined);
  thumbQueue = job;
  thumbRequests.set(id, job);
  void job.finally(() => { thumbRequests.delete(id); });
  return job;
}

/** Tests only: forget the open connection, so the next call opens afresh. */
export function resetOfflineDbForTests(): void {
  dbPromise = null;
  blockedToastShown = false;
  backfilled = false;
  backfilling = null;
}
