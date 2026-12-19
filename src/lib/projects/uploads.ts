/**
 * Automatic upload of the worker's files to the office (owner, 7.12.2026; storage_mode = transit).
 *
 * The phone keeps its copy (IndexedDB) and sends the bytes as they are, with no compression, to Cloudflare R2 through
 * a short-lived link from the files-r2 function. The office PC downloads them, checks the sha256 and only then marks
 * the file received; the cloud copy is deleted after that. Here:
 *  - one file at a time, in the order added, so a weak connection is not split between files;
 *  - up to 16 MB: one request, and R2 itself refuses bytes whose sha256 differs from the one on record;
 *    above: 8 MB parts, each remembered on the phone, so a cut upload goes on from the last part that arrived;
 *  - iPhone: a web app stops running when it is left or the screen locks (Safari has no background upload). So the
 *    screen is kept awake while sending (Wake Lock, where the phone allows it), and the upload starts again by itself
 *    when the app is back in front or the network returns;
 *  - nothing here marks a file "received": only the office can, after checking.
 */
import { useSyncExternalStore } from "react";
import { supabase } from "@/lib/supabase";
import type { ProjectFile } from "./api";
import { keepLocal, localFiles, type LocalFile } from "./files";

export type UploadState = "waiting" | "uploading" | "done" | "error";
export interface UploadProgress { state: UploadState; pct: number; error?: string; retry: boolean }

const OFFICE = ["review_pdf", "final_pdf", "final_dwg", "final_dwf", "final_zip", "binder_review_pdf", "final_binder_pdf", "final_binder_docx",
  "final_survey_pdf", "final_survey_docx"];

const ERR_HE: Record<string, string> = {
  "file too large for cloud transfer": "הקובץ גדול מדי להעלאה (עד 500MB). שלחו אותו למשרד ישירות.",
  "cloud space limit reached": "המקום הזמני בענן מלא. המשרד יפנה מקום וההעלאה תמשיך.",
  "monthly upload limit reached": "הגענו למכסת ההעלאות החודשית. המשרד עודכן.",
  "the project is closed": "הפרויקט סגור.",
  "nothing to upload": "הקובץ כבר במשרד.",
  "cloud transfer is off": "העלאה אוטומטית כבויה.",
};
/** Refusals that another try will not fix. */
const FINAL = new Set(Object.keys(ERR_HE));

// ── a small store the screens subscribe to ──
const progress = new Map<string, UploadProgress>();
const subs = new Set<() => void>();
let snapshot: ReadonlyMap<string, UploadProgress> = new Map();
function set(id: string, p: UploadProgress) {
  progress.set(id, p);
  snapshot = new Map(progress);
  subs.forEach((f) => f());
}
export function useUploads(): ReadonlyMap<string, UploadProgress> {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => snapshot, () => snapshot);
}

// ── the queue ──
const queue: { file: ProjectFile; onDone: () => void }[] = [];
let running = false;
let wake: { release: () => Promise<void> } | null = null;

/** Files of this list that the phone should send now. */
export function toSend(files: ProjectFile[], local: ReadonlyMap<string, LocalFile>): ProjectFile[] {
  return files.filter((f) => !OFFICE.includes(f.role) && (f.transfer_state === "declared" || f.transfer_state === "failed") && local.has(f.id));
}

/** Queue what is not queued yet. Safe to call on every render or refresh. */
export function startUploads(files: ProjectFile[], local: ReadonlyMap<string, LocalFile>, onDone: () => void) {
  for (const f of toSend(files, local)) {
    const p = progress.get(f.id);
    if (p && (p.state === "waiting" || p.state === "uploading" || (p.state === "error" && !p.retry))) continue;
    if (queue.some((q) => q.file.id === f.id)) continue;
    queue.push({ file: f, onDone });
    set(f.id, { state: "waiting", pct: p?.pct ?? 0, retry: true });
  }
  void pump();
}

/** The worker pressed "try again" on a file that stopped with an error. */
export function retryUpload(file: ProjectFile, onDone: () => void) {
  progress.delete(file.id);
  queue.push({ file, onDone });
  set(file.id, { state: "waiting", pct: 0, retry: true });
  void pump();
}

async function pump() {
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      const { file, onDone } = queue.shift()!;
      await keepAwake(true);
      try {
        await uploadOne(file);
        set(file.id, { state: "done", pct: 100, retry: false });
        onDone();
      } catch (e) {
        const msg = (e as Error).message;
        set(file.id, { state: "error", pct: progress.get(file.id)?.pct ?? 0, error: ERR_HE[msg] ?? "ההעלאה נקטעה. היא תמשיך כשהחיבור יחזור.", retry: !FINAL.has(msg) });
      }
    }
  } finally {
    running = false;
    await keepAwake(false);
  }
}

// Back in front, or the network is back: go on with what stopped.
let resumeFn: (() => void) | null = null;
export function onResume(fn: () => void) { resumeFn = fn; }
if (typeof window !== "undefined") {
  const again = () => { if (document.visibilityState === "visible") resumeFn?.(); };
  document.addEventListener("visibilitychange", again);
  window.addEventListener("online", again);
  window.addEventListener("pageshow", again);
}

async function keepAwake(on: boolean) {
  try {
    if (on && !wake && "wakeLock" in navigator) wake = await (navigator as unknown as { wakeLock: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock.request("screen");
    if (!on && wake) { await wake.release(); wake = null; }
  } catch { /* not allowed here: the upload still runs while the app is open */ }
}

// ── one file ──
async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("files-r2", { body });
  if (error) {
    let msg = error.message;
    try { msg = (await (error as { context?: Response }).context?.json())?.error ?? msg; } catch { /* keep */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

function put(url: string, blob: Blob, headers: Record<string, string>, onLoaded: (n: number) => void): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => onLoaded(e.loaded);
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve(x.getResponseHeader("ETag")) : reject(new Error(`R2 ${x.status}`)));
    x.onerror = () => reject(new Error("network"));
    x.onabort = () => reject(new Error("network"));
    x.send(blob);
  });
}

type Single = { mode: "single"; url: string; headers: Record<string, string> };
type Multi = { mode: "multipart"; upload_id: string; part_size: number; total: number; done: { n: number; etag: string }[]; links: { n: number; url: string }[] };

async function uploadOne(f: ProjectFile) {
  const local = (await localFiles(f.project_id)).find((l) => l.id === f.id);
  if (!local) throw new Error("not on this phone");
  const size = local.blob.size;
  const show = (loaded: number) => set(f.id, { state: "uploading", pct: Math.min(99, Math.floor((100 * loaded) / size)), retry: true });
  show(0);

  const resumeKey = `shemer-upload-${f.id}`;
  const saved = (() => { try { return JSON.parse(localStorage.getItem(resumeKey) ?? "null") as { uploadId: string } | null; } catch { return null; } })();
  const plan = await call<Single | Multi>({ action: "put", file_id: f.id, upload_id: saved?.uploadId });
  if (plan.mode === "single") {
    // The bytes as they are; the content type and sha256 are the ones signed into the link.
    await put(plan.url, local.blob, plan.headers, show);
    await call({ action: "complete", file_id: f.id });
  } else {
    const parts = [...plan.done];
    let base = parts.length * plan.part_size;   // R2 lists the parts it has, so a cut goes on from there
    localStorage.setItem(resumeKey, JSON.stringify({ uploadId: plan.upload_id }));
    for (const l of plan.links) {
      const start = (l.n - 1) * plan.part_size;
      const chunk = local.blob.slice(start, Math.min(size, start + plan.part_size));
      const etag = await put(l.url, chunk, {}, (n) => show(base + n));
      if (!etag) throw new Error("network");
      parts.push({ n: l.n, etag });
      base += chunk.size;
    }
    await call({ action: "complete", file_id: f.id, upload_id: plan.upload_id, parts });
  }
  localStorage.removeItem(resumeKey);
  await keepLocal({ ...local, sentAt: Date.now() });
}

/** A product of the office (version for review, final files): a 15-minute link to open or download it. */
export async function openLink(fileId: string, inline = true): Promise<string> {
  return (await call<{ url: string }>({ action: "get", file_id: fileId, inline })).url;
}
