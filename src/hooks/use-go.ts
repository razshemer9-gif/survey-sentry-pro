import { useCallback, useEffect, useRef, useState } from "react";
import { v4 as uuid } from "uuid";
import { toast } from "sonner";
import type { SurveyReport } from "@/lib/types";
import { currentUserId } from "@/lib/current-user";
import { goExtract, goTranscribe } from "@/lib/go/api";
import { applyProposals, hasProposals, type Proposals } from "@/lib/go/apply";
import {
  GoDraft,
  appendAudio,
  deleteAudio,
  draftsForReport,
  getDraft,
  pruneDrafts,
  putDraft,
  readAudio,
  updateDraft,
} from "@/lib/go/drafts";
import { isProcessing, processDraft, type PipelineDeps } from "@/lib/go/pipeline";
import { RecordingHandle, startRecording } from "@/lib/go/recorder";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface GoRecordingState {
  /** The draft the recording goes into; for an answer, the draft being answered. */
  draftId: string;
  kind: "new" | "answer";
  startedAt: number;
  level: number;
}

/**
 * GO's drafts for the report on screen, and everything done to them:
 * recording, sending, approving, discarding. Drafts live on the phone
 * (lib/go/drafts) and survive the app closing; this hook only mirrors them.
 */
export function useGo(report: SurveyReport, editReport: (fn: (r: SurveyReport) => SurveyReport) => void) {
  const [drafts, setDrafts] = useState<GoDraft[]>([]);
  const [recording, setRecording] = useState<GoRecordingState | null>(null);
  const [storageError, setStorageError] = useState(false);
  const userId = useRef<string | null>(null);
  const latest = useRef(report);
  latest.current = report;
  const mounted = useRef(true);
  const handle = useRef<RecordingHandle | null>(null);
  const answerTarget = useRef<{ draftId: string; audioId: string; mime: string } | null>(null);
  const finishing = useRef(false);
  const recordingRef = useRef<GoRecordingState | null>(null);
  recordingRef.current = recording;
  const saveTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const reportId = report.id;

  const refresh = useCallback(async () => {
    const uid = userId.current ?? (userId.current = await currentUserId());
    if (!uid) return;
    try {
      const list = await draftsForReport(reportId, uid);
      if (mounted.current) setDrafts(list);
    } catch (err) {
      console.error("[go] drafts unavailable", err);
      if (mounted.current) setStorageError(true);
    }
  }, [reportId]);

  const deps = useRef<PipelineDeps>({
    getDraft,
    updateDraft: async (id, fn) => {
      const d = await updateDraft(id, fn);
      // Mirror each step on screen as it happens.
      if (d && mounted.current) setDrafts((list) => list.map((x) => (x.id === id ? d : x)));
      return d;
    },
    readAudio,
    deleteAudio,
    transcribe: (audio, opts) => goTranscribe(audio, opts),
    extract: (ctx, transcript, opts) => goExtract(ctx, transcript, opts),
    getReport: () => (mounted.current ? latest.current : null),
    now: () => Date.now(),
    sleep,
  });

  const process = useCallback(async (id: string) => {
    const d = await processDraft(id, deps.current);
    await refresh();
    return d;
  }, [refresh]);

  /** Every draft that was waiting — for a connection, or for the provider. */
  const resumeWaiting = useCallback(async () => {
    const uid = userId.current ?? (userId.current = await currentUserId());
    if (!uid) return;
    const list = await draftsForReport(reportId, uid).catch(() => []);
    for (const d of list) {
      if (isProcessing(d.id)) continue;
      if (d.status === "recording") {
        // The app closed mid-recording: what was written is kept and sent.
        await updateDraft(d.id, (x) => ({ ...x, status: x.chunks > 0 ? "queued" : "failed",
          error: x.chunks > 0 ? undefined : { code: "no_audio", message: "ההקלטה נקטעה לפני שנשמר בה משהו." } }));
      }
      const cur = await getDraft(d.id);
      const ready = cur && (cur.status === "queued" || cur.status === "transcribing" || cur.status === "understanding");
      const waitOver = !cur?.error?.retryAt || cur.error.retryAt <= Date.now();
      if (ready && waitOver) void process(d.id);
    }
    await refresh();
  }, [reportId, process, refresh]);

  useEffect(() => {
    mounted.current = true;
    void pruneDrafts().catch(() => {});
    void resumeWaiting();
    const online = () => void resumeWaiting();
    window.addEventListener("online", online);
    return () => {
      mounted.current = false;
      window.removeEventListener("online", online);
      handle.current?.cancel();
    };
  }, [resumeWaiting]);

  // ── Recording ──────────────────────────────────────────────────────────

  async function begin(kind: "new" | "answer", answerFor?: GoDraft): Promise<boolean> {
    const uid = userId.current ?? (userId.current = await currentUserId());
    if (!uid) {
      toast.error("צריך להיות מחובר כדי להשתמש ב-GO.");
      return false;
    }
    const draftId = kind === "new" ? uuid() : answerFor!.id;
    const audioId = kind === "new" ? draftId : `${draftId}-a${(answerFor!.answers?.length ?? 0)}-${Date.now()}`;
    let mime = "";
    try {
      const h = await startRecording({
        onChunk: (seq, data) => appendAudio(audioId, seq, data),
        onLevel: (level) => setRecording((r) => (r ? { ...r, level } : r)),
        onAutoStop: (reason) => {
          toast.message(reason === "limit" ? "הגעת לאורך ההקלטה המרבי — שולח." : "ההקלטה נקטעה — שולח את מה שנשמר.");
          void finish();
        },
      });
      handle.current = h;
      mime = h.mime;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "לא ניתן להתחיל הקלטה.", { duration: 8000 });
      return false;
    }
    try {
      if (kind === "new") {
        await putDraft({
          id: draftId, userId: uid, reportId, createdAt: Date.now(), updatedAt: Date.now(),
          status: "recording", mime, durationSec: 0, chunks: 0, attempts: 0,
        });
      }
    } catch {
      handle.current?.cancel();
      handle.current = null;
      setStorageError(true);
      toast.error("אין מקום לשמור את ההקלטה בטלפון. פנה מקום ונסה שוב.");
      return false;
    }
    answerTarget.current = kind === "answer" ? { draftId, audioId, mime } : null;
    setRecording({ draftId, kind, startedAt: Date.now(), level: 0 });
    await refresh();
    return true;
  }

  /** Stops the recording and sends it on its way. */
  async function finish() {
    const h = handle.current;
    const rec = recordingRef.current;
    if (!h || !rec || finishing.current) return;
    finishing.current = true;
    try {
      handle.current = null;
      const { durationSec } = await h.stop();
      setRecording(null);
      const ans = answerTarget.current;
      answerTarget.current = null;
      if (ans) {
        await updateDraft(ans.draftId, (x) => ({
          ...x, status: "queued", error: undefined,
          pendingAnswer: { audioId: ans.audioId, mime: ans.mime, durationSec },
        }));
      } else {
        await updateDraft(rec.draftId, (x) => ({ ...x, status: x.chunks > 0 ? "queued" : "failed", durationSec,
          error: x.chunks > 0 ? undefined : { code: "no_audio", message: "לא נקלט קול. בדוק את המיקרופון ונסה שוב." } }));
      }
      await refresh();
      void process(rec.draftId);
    } finally {
      finishing.current = false;
    }
  }

  /** Stops the recording and keeps nothing of it. */
  async function cancelRecording() {
    const rec = recordingRef.current;
    handle.current?.cancel();
    handle.current = null;
    setRecording(null);
    if (!rec) return;
    if (rec.kind === "new") {
      await deleteAudio(rec.draftId).catch(() => {});
      await updateDraft(rec.draftId, (x) => ({ ...x, status: "discarded" })).catch(() => {});
    } else if (answerTarget.current) {
      await deleteAudio(answerTarget.current.audioId).catch(() => {});
    }
    answerTarget.current = null;
    await refresh();
  }

  // ── The rest of a draft's life ─────────────────────────────────────────

  /** Edits on the review screen: on screen at once, on the phone a moment later. */
  function editProposals(id: string, proposals: Proposals) {
    setDrafts((list) => list.map((d) => (d.id === id ? { ...d, proposals } : d)));
    const timers = saveTimers.current;
    const t = timers.get(id);
    if (t) clearTimeout(t);
    timers.set(id, setTimeout(() => {
      timers.delete(id);
      void updateDraft(id, (x) => ({ ...x, proposals }));
    }, 400));
  }

  async function approve(id: string) {
    const local = drafts.find((d) => d.id === id);
    const proposals = local?.proposals;
    if (!local || !hasProposals(proposals)) return;
    const pending = saveTimers.current.get(id);
    if (pending) {
      clearTimeout(pending);
      saveTimers.current.delete(id);
    }
    // The draft is marked first: should anything below fail, a second tap
    // changes nothing in the report that is not already there (see apply.ts).
    await updateDraft(id, (x) => ({ ...x, proposals, status: "applied", appliedAt: Date.now() }));
    // Counted on the report as it is now; written through the editor's own
    // change function, so it is saved like anything typed.
    const outcome = applyProposals(latest.current, proposals!, id);
    editReport((r) => applyProposals(r, proposals!, id).report);
    await refresh();
    const parts = [
      outcome.added && `${outcome.added} נוספו`,
      outcome.updated && `${outcome.updated} עודכנו`,
      outcome.fields && `${outcome.fields} שדות`,
    ].filter(Boolean);
    toast.success(parts.length ? `נכתב בדוח: ${parts.join(", ")}.` : "נכתב בדוח.");
  }

  async function discard(id: string) {
    await deleteAudio(id).catch(() => {});
    await updateDraft(id, (x) => ({ ...x, status: "discarded" }));
    await refresh();
  }

  async function retry(id: string) {
    await updateDraft(id, (x) => ({ ...x, status: "queued", error: undefined }));
    await refresh();
    void process(id);
  }

  /** The transcript corrected by hand, understood again (no new recording is sent). */
  async function reunderstand(id: string, transcript: string) {
    await updateDraft(id, (x) => ({ ...x, transcript: transcript.trim(), answers: [], status: "queued", error: undefined }));
    await refresh();
    void process(id);
  }

  return {
    drafts,
    recording,
    storageError,
    startNew: () => begin("new"),
    startAnswer: (d: GoDraft) => begin("answer", d),
    finish,
    cancelRecording,
    editProposals,
    approve,
    discard,
    retry,
    reunderstand,
    refresh,
  };
}
