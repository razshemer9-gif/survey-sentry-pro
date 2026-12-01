// GO's drafts, kept on the phone until the consultant approves or discards
// them: the recording (in pieces, written while it is still being made), the
// transcript once there is one, and the proposals with every edit made to
// them. A dropped connection, a closed app or a failed call loses nothing —
// the draft is picked up from where it stopped.
//
// Its own database, so the reports' cache (offline-db) is not touched.

import type { GoResult } from "./context";
import type { Proposals } from "./apply";

export type DraftStatus =
  | "recording"     // audio is still coming in
  | "queued"        // waiting: for a connection, or for the provider's limit to pass
  | "transcribing"
  | "understanding"
  | "review"        // proposals ready for the consultant
  | "failed"        // stopped; the consultant can retry
  | "applied"
  | "discarded";

export interface DraftError {
  code: string;
  message: string;
  /** When it is worth trying again, ms since epoch. */
  retryAt?: number;
}

export interface GoDraft {
  id: string;
  userId: string;
  reportId: string;
  createdAt: number;
  updatedAt: number;
  status: DraftStatus;
  mime: string;
  durationSec: number;
  /** Pieces of audio written so far; the audio itself is in its own store. */
  chunks: number;
  transcript?: string;
  /** Spoken answers to the model's questions, added to the transcript. */
  answers?: string[];
  /** A spoken answer recorded but not yet transcribed; its audio is stored under `audioId`. */
  pendingAnswer?: { audioId: string; mime: string; durationSec: number };
  result?: GoResult;
  proposals?: Proposals;
  error?: DraftError;
  attempts: number;
  appliedAt?: number;
  /** A piece of a live session: written into the report as soon as it is understood. */
  live?: boolean;
  /** Guided GO: what she had just asked when this was said, for the model. */
  asked?: string;
}

const DB_NAME = "survey-sentry-go";
const DB_VERSION = 1;
const DRAFTS = "drafts";
const AUDIO = "audio";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DRAFTS)) {
        const store = db.createObjectStore(DRAFTS, { keyPath: "id" });
        store.createIndex("reportId", "reportId");
      }
      if (!db.objectStoreNames.contains(AUDIO)) db.createObjectStore(AUDIO, { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("aborted"));
  });
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const audioKey = (draftId: string, seq: number) => `${draftId}:${String(seq).padStart(5, "0")}`;

export async function putDraft(d: GoDraft): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(DRAFTS, "readwrite");
  tx.objectStore(DRAFTS).put({ ...d, updatedAt: Date.now() });
  await done(tx);
}

export async function getDraft(id: string): Promise<GoDraft | undefined> {
  const db = await openDB();
  return request(db.transaction(DRAFTS).objectStore(DRAFTS).get(id)) as Promise<GoDraft | undefined>;
}

/** Reads, changes and writes one draft in a single transaction. */
export async function updateDraft(id: string, fn: (d: GoDraft) => GoDraft): Promise<GoDraft | undefined> {
  const db = await openDB();
  const tx = db.transaction(DRAFTS, "readwrite");
  const store = tx.objectStore(DRAFTS);
  const cur = (await request(store.get(id))) as GoDraft | undefined;
  let next: GoDraft | undefined;
  if (cur) {
    next = { ...fn(cur), updatedAt: Date.now() };
    store.put(next);
  }
  await done(tx);
  return next;
}

/** This account's open drafts for one report, oldest first. */
export async function draftsForReport(reportId: string, userId: string): Promise<GoDraft[]> {
  const db = await openDB();
  const all = (await request(db.transaction(DRAFTS).objectStore(DRAFTS).index("reportId").getAll(reportId))) as GoDraft[];
  return all
    .filter((d) => d.userId === userId && d.status !== "applied" && d.status !== "discarded")
    .sort((a, b) => a.createdAt - b.createdAt);
}

export async function appendAudio(draftId: string, seq: number, data: ArrayBuffer): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([AUDIO, DRAFTS], "readwrite");
  tx.objectStore(AUDIO).put({ key: audioKey(draftId, seq), draftId, data });
  const drafts = tx.objectStore(DRAFTS);
  const cur = (await request(drafts.get(draftId))) as GoDraft | undefined;
  if (cur) drafts.put({ ...cur, chunks: Math.max(cur.chunks, seq + 1), updatedAt: Date.now() });
  await done(tx);
}

export async function readAudio(draftId: string, mime: string): Promise<Blob | null> {
  const db = await openDB();
  const range = IDBKeyRange.bound(`${draftId}:`, `${draftId}:￿`);
  const rows = (await request(db.transaction(AUDIO).objectStore(AUDIO).getAll(range))) as { key: string; data: ArrayBuffer }[];
  if (!rows.length) return null;
  rows.sort((a, b) => (a.key < b.key ? -1 : 1));
  return new Blob(rows.map((r) => r.data), { type: mime || "audio/mp4" });
}

export async function deleteAudio(draftId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(AUDIO, "readwrite");
  tx.objectStore(AUDIO).delete(IDBKeyRange.bound(`${draftId}:`, `${draftId}:￿`));
  await done(tx);
}

/**
 * Closed drafts are kept for a week (the record of what was approved), then
 * removed; their audio goes as soon as they close.
 */
export async function pruneDrafts(now = Date.now()): Promise<void> {
  const db = await openDB();
  const all = (await request(db.transaction(DRAFTS).objectStore(DRAFTS).getAll())) as GoDraft[];
  const old = all.filter((d) => (d.status === "applied" || d.status === "discarded") && now - d.updatedAt > 7 * 86400_000);
  if (!old.length) return;
  const tx = db.transaction([DRAFTS, AUDIO], "readwrite");
  for (const d of old) {
    tx.objectStore(DRAFTS).delete(d.id);
    tx.objectStore(AUDIO).delete(IDBKeyRange.bound(`${d.id}:`, `${d.id}:￿`));
  }
  await done(tx);
}
