// Final PDFs whose whole file has not reached the server yet.
//
// A final PDF is issued from a light copy (lib/pdf-light.ts), so the person
// has it at once. The file they hold is the drawn file followed by the
// marks the server sent back; the server keeps the marks and needs the
// drawn file to store the same thing in the archive. This queue holds the
// drawn file on the phone (IndexedDB, so a closed app or a restart loses
// nothing) and sends it whenever there is a connection, one file at a time.
//
// Until it arrives the archive shows the version as awaiting its file. A
// phone that is wiped before that never sends it: the version and its code
// are on the server, the file is not.
import { callReportPdf } from "./final-pdf";
import { currentUserId } from "./current-user";

const DB_NAME = "survey-sentry-pdf-uploads";
const STORE = "uploads";

export interface PendingPdfUpload {
  versionId: string;
  reportId: string;
  /** Whose upload it is: only that account may send it. */
  userId: string;
  /** The drawn file, as the light copy was made from it. */
  original: Blob;
  /** SHA-256 of the file the person was handed (drawn file + marks). */
  finalSha: string;
  createdAt: number;
  attempts: number;
  /** A refusal the server will repeat: kept on the phone, not sent again. */
  failed?: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available in this browser"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "versionId" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDB();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    t.oncomplete = () => resolve(req.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

/** Uploads that could not be put in IndexedDB: kept for as long as the page lives. */
const inMemory = new Map<string, PendingPdfUpload>();

async function allUploads(): Promise<PendingPdfUpload[]> {
  const stored = await tx("readonly", (s) => s.getAll() as IDBRequest<PendingPdfUpload[]>).catch(() => []);
  return [...stored, ...inMemory.values()].sort((a, b) => a.createdAt - b.createdAt);
}

async function save(item: PendingPdfUpload): Promise<void> {
  if (inMemory.has(item.versionId)) { inMemory.set(item.versionId, item); return; }
  await tx("readwrite", (s) => s.put(item));
}

async function remove(versionId: string): Promise<void> {
  inMemory.delete(versionId);
  await tx("readwrite", (s) => s.delete(versionId)).catch(() => undefined);
}

export async function enqueuePdfUpload(item: Omit<PendingPdfUpload, "attempts" | "createdAt">): Promise<void> {
  const full: PendingPdfUpload = { ...item, attempts: 0, createdAt: Date.now() };
  try {
    await tx("readwrite", (s) => s.put(full));
  } catch {
    inMemory.set(full.versionId, full);
  }
}

/** How many files of the signed-in account are still to be sent. */
export async function pendingPdfUploadCount(): Promise<number> {
  const me = await currentUserId();
  return (await allUploads()).filter((u) => u.userId === me && !u.failed).length;
}

/** Refusals the server will give again whatever is retried. */
const FINAL_REFUSALS = new Set(["not_the_issued_file", "not_the_producer", "not_found", "already_stored"]);

async function sendOne(item: PendingPdfUpload): Promise<"done" | "retry" | "failed"> {
  let res: Response;
  try {
    res = await callReportPdf("upload", item.original, {
      "Content-Type": "application/pdf",
      "x-pdf-version": item.versionId,
    });
  } catch {
    return "retry"; // no connection, or signed out for the moment
  }
  const body = await res.json().catch(() => ({})) as { error?: string; file_sha256?: string };
  if (res.ok) {
    if (body.file_sha256 !== item.finalSha) {
      console.error("[pdf-upload] the archive holds a different file than the one handed out", item.versionId);
    }
    return "done";
  }
  if (body.error && FINAL_REFUSALS.has(body.error)) {
    console.error("[pdf-upload] refused", item.versionId, body.error);
    await save({ ...item, failed: body.error });
    return "failed";
  }
  return "retry";
}

let running: Promise<void> | null = null;

/** Sends what is waiting, oldest first. One run at a time; a run stops at the first failed connection. */
export function flushPdfUploads(): Promise<void> {
  if (running) return running;
  running = (async () => {
    const me = await currentUserId();
    if (!me) return;
    for (const item of await allUploads()) {
      if (item.userId !== me || item.failed) continue;
      const outcome = await sendOne(item);
      if (outcome === "done") await remove(item.versionId);
      else if (outcome === "retry") {
        await save({ ...item, attempts: item.attempts + 1 }).catch(() => undefined);
        break; // the connection is the problem: try again later, in order
      }
    }
  })().finally(() => { running = null; });
  return running;
}

let started = false;

/** Keeps trying in the background: on start, when the connection returns, when the app is shown, every minute. */
export function startPdfUploads(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  window.addEventListener("online", () => void flushPdfUploads());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void flushPdfUploads();
  });
  setInterval(() => void flushPdfUploads(), 60_000);
  void flushPdfUploads();
}
