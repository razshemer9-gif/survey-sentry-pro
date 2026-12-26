// Background sync loop: pushes locally-dirty reports to Supabase whenever
// the app might be online. Local-first writes always succeed instantly
// (see storage.ts); this module is what eventually reconciles them with
// the server.
import { toast } from "sonner";
import { reportDisplayNameOr } from "./report-name";
import { getCachedRow, getDirtyEntries, markSynced, removeCachedReport, replaceIfUnchanged } from "./offline-db";
import { currentUserId } from "./current-user";
import { remoteDeleteReport, remoteSaveReport } from "./reports-remote";
import { isOutOfSpace } from "./storage-pressure";
import { SurveyReport } from "./types";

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

/** How long a run waits before going round again for work saved during it. */
export const RERUN_GAP_MS = 4_000;

/** How long the writing must pause before a report being typed into is sent. */
export const QUIET_BEFORE_UPLOAD_MS = 6_000;
/** The longest a saved change waits to be sent, however long the writing goes on. */
export const LONGEST_WAIT_MS = 30_000;

let soonTimer: ReturnType<typeof setTimeout> | null = null;
let waitingSince = 0;

/**
 * A report was saved on the device while it is being written: send it when
 * the writing pauses.
 *
 * A report travels whole, photographs and all — megabytes, over a phone's
 * connection. The editor saves every couple of seconds of typing, and each
 * of those saves used to set off an upload of the entire report, one after
 * another for as long as the consultant kept writing. The words are safe on
 * the device the moment they are saved; the copy for the server can wait for
 * a pause, and never waits longer than half a minute.
 *
 * Leaving the report, pressing save, producing the PDF and putting the app
 * away all send at once — see syncPendingReports.
 */
export function syncSoon(): void {
  const now = Date.now();
  if (soonTimer) clearTimeout(soonTimer);
  else waitingSince = now;
  const wait = Math.max(0, Math.min(QUIET_BEFORE_UPLOAD_MS, waitingSince + LONGEST_WAIT_MS - now));
  soonTimer = setTimeout(() => {
    soonTimer = null;
    void syncPendingReports();
  }, wait);
  // Whoever shows "waiting to be sent" looks again: there is something now.
  listeners.forEach((l) => l(status));
}

let syncPromise: Promise<void> | null = null;
/** Asked for again while a run was under way — see syncPendingReports. */
let askedAgain = false;

/**
 * Push everything this account has waiting.
 *
 * One run at a time. A call that arrives during a run does not start a
 * second one, but it is not forgotten either: the run goes round once more
 * when it finishes. Without that, a save made while a slow upload was on
 * its way waited for the next timer — up to half a minute during which the
 * newest words were on the phone only.
 */
export async function syncPendingReports(): Promise<void> {
  // Going now: nothing is left waiting for a quiet moment.
  if (soonTimer) { clearTimeout(soonTimer); soonTimer = null; }
  if (syncPromise) {
    askedAgain = true;
    return syncPromise;
  }
  syncPromise = (async () => {
    try {
      for (;;) {
        askedAgain = false;
        await pushOnce();
        if (!askedAgain) break;
        // A report being typed into is saved every few seconds. Let the
        // typing settle before sending it again, rather than upload it
        // back to back for as long as the consultant keeps writing.
        await new Promise((resolve) => setTimeout(resolve, RERUN_GAP_MS));
      }
    } finally {
      syncPromise = null;
    }
  })();
  return syncPromise;
}

async function pushOnce(): Promise<void> {
  // Only this account's work is pushed. Another account's unsent rows
  // wait on the device until they sign back in — pushing them now would
  // either be refused, or, for an owner, file them under the wrong name.
  const userId = await currentUserId();
  // The small rows only: which reports are waiting, not what is in them.
  // This runs every thirty seconds and after every save, and used to read
  // every report on the device, photographs included, to answer it.
  const waiting = await getDirtyEntries(userId);
  if (waiting.length === 0) {
    if (status.pendingCount !== 0 || status.syncing) setStatus({ syncing: false, pendingCount: 0 });
    return;
  }

  setStatus({ syncing: true, pendingCount: waiting.length });
  try {
    for (const entry of waiting) {
      try {
        if (entry.deleted) {
          await remoteDeleteReport(entry.id);
          await removeCachedReport(entry.id);
          continue;
        }
        // One report in memory at a time, and only while it is being sent.
        const row = await getCachedRow(entry.id);
        if (!row || row.deleted) continue;
        const sent = row.report;
        const outcome = await remoteSaveReport(sent);
        if (outcome.status === "stale") {
          // Somebody saved this report after this device last had it.
          // The newer one wins: the server's copy replaces what is held
          // here, and the consultant is told rather than left to find out
          // from a report that silently went backwards. Unless it was
          // edited again meanwhile — then that edit goes round next time.
          const replaced = await replaceIfUnchanged(outcome.report, sent.updatedAt, userId);
          if (replaced) {
            console.warn("[sync] a newer copy was on the server", entry.id, {
              here: sent.updatedAt, server: outcome.report.updatedAt,
            });
            toast.warning(
              `הדוח "${reportDisplayNameOr(outcome.report, "ללא שם")}" נערך במקום אחר אחרי העותק שבמכשיר הזה. ` +
              `נטענה הגרסה העדכנית, והשינויים שנעשו כאן מאז לא נשמרו.`,
              { duration: 12_000 },
            );
          }
        } else {
          // Sent is the copy that went, not whatever is held by now.
          await markSynced(entry.id, sent.updatedAt);
        }
        outOfSpaceTold = false;
      } catch (err) {
        // stays dirty — will retry on the next trigger
        if (isOutOfSpace(err)) tellOutOfSpace();
      }
    }
  } finally {
    const remaining = await getDirtyEntries(userId).catch(() => waiting);
    setStatus({ syncing: false, pendingCount: remaining.length });
  }
}

let outOfSpaceTold = false;

/**
 * The server has no room. No report is ever deleted to make some (owner,
 * 26.12.2026): the work stays on the device and is sent again on the next
 * round. Said once, not every thirty seconds, until a save goes through.
 */
function tellOutOfSpace(): void {
  if (outOfSpaceTold) return;
  outOfSpaceTold = true;
  toast.warning(
    "אין כרגע מקום בשרת. הדוח שמור במכשיר ויישלח אוטומטית כשיתפנה מקום. כדאי לעדכן את המנהל.",
    { duration: 12_000 },
  );
}

let started = false;

export function startSyncEngine(): void {
  if (started) return;
  started = true;

  window.addEventListener("online", () => void syncPendingReports());
  // Coming back, and also being put away: whatever was waiting for a pause
  // goes now, while the phone still lets the app run.
  document.addEventListener("visibilitychange", () => void syncPendingReports());
  setInterval(() => void syncPendingReports(), 30_000);

  void syncPendingReports();
}
