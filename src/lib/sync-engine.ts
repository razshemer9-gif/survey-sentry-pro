// Background sync loop: pushes locally-dirty reports to Supabase whenever
// the app might be online. Local-first writes always succeed instantly
// (see storage.ts); this module is what eventually reconciles them with
// the server.
import { toast } from "sonner";
import { reportDisplayNameOr } from "./report-name";
import { getCachedReport, getDirtyRows, isDirty, markSynced, putCachedReport, removeCachedReport } from "./offline-db";
import { currentUserId } from "./current-user";
import { supabase } from "./supabase";
import { remoteDeleteReport, remoteSaveReport, SaveOutcome } from "./reports-remote";
import { isOutOfSpace } from "./storage-pressure";
import { SurveyReport } from "./types";
import { startPdfUploads } from "./pdf-upload-queue";

export interface SyncStatus {
  syncing: boolean;
  pendingCount: number;
}

let status: SyncStatus = { syncing: false, pendingCount: 0 };
const listeners = new Set<(s: SyncStatus) => void>();

function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  listeners.forEach((l) => l(status));
}

export function subscribeSyncStatus(listener: (s: SyncStatus) => void): () => void {
  listeners.add(listener);
  listener(status);
  return () => listeners.delete(listener);
}

export function getSyncStatus(): SyncStatus {
  return status;
}

let syncPromise: Promise<void> | null = null;

export async function syncPendingReports(): Promise<void> {
  if (syncPromise) return syncPromise;
  syncPromise = (async () => {
    setStatus({ syncing: true });
    try {
      // Only this account's work is pushed. Another account's unsent rows
      // wait on the device until they sign back in — pushing them now would
      // either be refused, or, for an owner, file them under the wrong name.
      // Bounded, because this is the one loop that has to survive a bad
      // network to be worth having. Waiting here with no end meant the
      // mechanism built to carry work up when the connection returns was
      // itself stopped by the connection being away.
      const userId = await currentUserId();
      const dirty = await getDirtyRows(userId);
      setStatus({ pendingCount: dirty.length });

      for (const row of dirty) {
        try {
          if (row.deleted) {
            await remoteDeleteReport(row.id);
            await removeCachedReport(row.id);
          } else {
            const outcome = await saveOrSayFull(row.report);
            if (outcome.status === "gone") {
              // Deleted elsewhere while this copy waited. The server keeps
              // the report as it was when it was deleted.
              console.warn("[sync] report was deleted elsewhere; local copy dropped", row.id);
              await removeCachedReport(row.id);
            } else if (outcome.status === "stale") {
              // Somebody saved this report after this device last had it.
              // The newer one wins: the server's copy replaces what is held
              // here, and the consultant is told rather than left to find out
              // from a report that silently went backwards.
              await putCachedReport(outcome.report, false, userId);
              console.warn("[sync] a newer copy was on the server", row.id, {
                here: row.report.updatedAt, server: outcome.report.updatedAt,
              });
              toast.warning(
                `הדוח "${reportDisplayNameOr(outcome.report, "ללא שם")}" נערך במקום אחר אחרי העותק שבמכשיר הזה. ` +
                `נטענה הגרסה העדכנית, והשינויים שנעשו כאן מאז לא נשמרו.`,
                { duration: 12_000 },
              );
            } else {
              await markSynced(row.id);
            }
          }
        } catch {
          // stays dirty — will retry on the next trigger
        }
      }
      const remaining = await getDirtyRows(userId);
      setStatus({ pendingCount: remaining.length });
    } finally {
      setStatus({ syncing: false });
      syncPromise = null;
    }
  })();
  return syncPromise;
}

let toldFull = 0;

/**
 * Sends a report. If the database has no room left, the report stays on
 * this device, waiting, and the consultant is told once in a while.
 *
 * This used to make room by deleting the oldest report. A deleted report is
 * now kept on the server (supabase/report-protection), so deleting frees
 * nothing and would only have hidden people's reports from them; making room
 * is the owner's decision (a larger plan, or an authorised clean-up).
 */
async function saveOrSayFull(report: SurveyReport): Promise<SaveOutcome> {
  try {
    return await remoteSaveReport(report);
  } catch (err) {
    if (isOutOfSpace(err) && Date.now() - toldFull > 10 * 60_000) {
      toldFull = Date.now();
      console.warn("[storage] the server is out of room; reports wait on this device");
      toast.warning("האחסון בשרת מלא. הדוחות שמורים במכשיר וישלחו כשיתפנה מקום — יש לעדכן את בעל המשרד.", {
        duration: 12_000,
      });
    }
    throw err;
  }
}

export type PushResult = "synced" | "offline" | "stale" | "gone";

/**
 * Sends one report now and says whether the server holds exactly this copy
 * (the edit made at `updatedAt`). A final PDF is only ever made of a report
 * the server has, so this is what the PDF step waits on.
 */
export async function pushReportNow(id: string, updatedAt: number): Promise<PushResult> {
  for (let attempt = 0; attempt < 3; attempt++) {
    // A sync already running may have started before this report was saved,
    // so one more pass is made when it is still waiting afterwards.
    await syncPendingReports();
    if (!(await isDirty(id))) break;
  }
  if (await isDirty(id)) return "offline";
  const userId = await currentUserId();
  const held = await getCachedReport(id, userId);
  if (!held) return "gone";
  return held.updatedAt === updatedAt ? "synced" : "stale";
}

let started = false;

export function startSyncEngine(): void {
  if (started) return;
  started = true;

  window.addEventListener("online", () => void syncPendingReports());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void syncPendingReports();
  });
  setInterval(() => void syncPendingReports(), 30_000);

  void syncPendingReports();
  // Final PDFs whose file has not reached the archive yet (lib/final-pdf.ts).
  startPdfUploads();
}
