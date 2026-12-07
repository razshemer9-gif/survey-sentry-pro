/**
 * Files of a project, Local First.
 *
 * The phone keeps the bytes; the database gets only the name, size and
 * sha256. The worker then sends the bytes to the office by hand (the share
 * sheet: WhatsApp, mail, AirDrop), and the office PC proves it got the same
 * file by its sha256. Nothing is ever marked "received" here: only the PC can
 * say that, after checking.
 *
 * A copy stays in this phone's storage (IndexedDB) so it can be sent again
 * if a message got lost. It is removed only by the worker, never on its own.
 */

const DB_NAME = "shemer-projects-local";
const STORE = "files";

export interface LocalFile {
  /** The database file id. */
  id: string;
  projectId: string;
  name: string;
  mime: string;
  sha256: string;
  blob: Blob;
  savedAt: number;
  /** When the worker last handed it to the share sheet (not proof the office got it). */
  sharedAt?: number;
  /** When the upload to the cloud finished (not proof the office got it: only the office says that). */
  sentAt?: number;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const s = req.result.createObjectStore(STORE, { keyPath: "id" });
      s.createIndex("projectId", "projectId");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const r = run(t.objectStore(STORE));
      t.oncomplete = () => resolve(r.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

export async function keepLocal(f: LocalFile): Promise<void> {
  await tx("readwrite", (s) => s.put(f));
}

/** Remember that these files were handed to the share sheet. */
export async function markShared(files: LocalFile[]): Promise<void> {
  const at = Date.now();
  for (const f of files) await keepLocal({ ...f, sharedAt: at });
}

export async function localFiles(projectId: string): Promise<LocalFile[]> {
  try {
    return await tx("readonly", (s) => s.index("projectId").getAll(projectId) as IDBRequest<LocalFile[]>);
  } catch {
    return [];
  }
}

export async function forgetLocal(id: string): Promise<void> {
  await tx("readwrite", (s) => s.delete(id));
}

// ── sha256 ──

function hex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The file's sha256. The browser's own, where it has one; on a page served
 * over plain http (a phone testing on the office network) the browser hides
 * it, and this small one does the same sum.
 */
export async function sha256(blob: Blob): Promise<string> {
  const data = await blob.arrayBuffer();
  if (globalThis.crypto?.subtle) return hex(await crypto.subtle.digest("SHA-256", data));
  return sha256Plain(new Uint8Array(data));
}

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256Plain(msg: Uint8Array): string {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const bitLen = msg.length * 8;
  const total = Math.ceil((msg.length + 9) / 64) * 64;
  const buf = new Uint8Array(total);
  buf.set(msg);
  buf[msg.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(total - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(total - 4, bitLen >>> 0);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  return Array.from(h, (x) => x.toString(16).padStart(8, "0")).join("");
}

/** A random id; also on a plain-http test page, where randomUUID is hidden. */
export function uuid(): string {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body] = dataUrl.split(",");
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? "application/octet-stream";
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return new Blob([out], { type: mime });
}

/** A file name the office can read at a glance: the project code first. */
export function sendName(code: string, name: string): string {
  const clean = name.replace(/[\\/:*?"<>|]+/g, "_").slice(-120);
  return clean.startsWith(code) ? clean : `${code}_${clean}`;
}

/**
 * Hand files to the phone's share sheet. Where the browser cannot share files
 * (a desktop), each is downloaded instead, to be sent from there.
 * Returns "shared", "downloaded" or "cancelled".
 */
export async function sendToOffice(code: string, files: LocalFile[]): Promise<"shared" | "downloaded" | "cancelled"> {
  const list = files.map((f) => new File([f.blob], sendName(code, f.name), { type: f.mime || f.blob.type }));
  if (list.length === 0) return "cancelled";
  if (typeof navigator !== "undefined" && navigator.canShare?.({ files: list })) {
    try {
      await navigator.share({ files: list, title: code, text: `${code}: קבצים לפרויקט` });
      return "shared";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return "cancelled";
      // Fall through to downloading.
    }
  }
  for (const f of list) {
    const url = URL.createObjectURL(f);
    const a = document.createElement("a");
    a.href = url;
    a.download = f.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  return "downloaded";
}
