import { useCallback, useEffect, useRef, useState } from "react";
import { v4 as uuid } from "uuid";
import { toast } from "sonner";
import type { SurveyReport } from "@/lib/types";
import { currentUserId } from "@/lib/current-user";
import { goExtract, goTranscribe } from "@/lib/go/api";
import { applyProposals, describeOutcome, hasProposals, makeUndo } from "@/lib/go/apply";
import { itemsSectionFor } from "@/lib/go/context";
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
import { LiveHandle, startLive } from "@/lib/go/live";
import { processDraft, type PipelineDeps } from "@/lib/go/pipeline";
import { keepScreenOn } from "@/lib/voice/speech";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface GoNote {
  kind: "done" | "question" | "error" | "waiting";
  text: string;
  at: number;
  /** Puts the report back as it was before this piece. */
  undo?: () => void;
}

export interface GoLiveState {
  listening: boolean;
  startedAt: number;
  level: number;
  speaking: boolean;
  /** Pieces recorded and not yet in the report. */
  pending: number;
  note: GoNote | null;
}

/** Brings a finding GO just wrote into view, and marks it for a moment. */
function flash(ids: string[]) {
  setTimeout(() => {
    const els = ids
      .map((id) => document.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(id)}"]`))
      .filter((el): el is HTMLElement => !!el);
    if (!els.length) return;
    els[els.length - 1].scrollIntoView({ behavior: "smooth", block: "center" });
    for (const el of els) {
      el.classList.remove("go-flash");
      void el.offsetWidth; // restart the animation
      el.classList.add("go-flash");
      setTimeout(() => el.classList.remove("go-flash"), 2600);
    }
  }, 120);
}

/**
 * Live GO for the report on screen: one tap starts listening, and what is
 * said is written into the report piece by piece while the consultant goes
 * on talking. Every piece is kept on the phone until it is in the report,
 * so a dropped connection or a closed app loses nothing; every piece can be
 * taken back.
 */
export function useGo(report: SurveyReport, editReport: (fn: (r: SurveyReport) => SurveyReport) => void) {
  const [state, setState] = useState<GoLiveState>({
    listening: false, startedAt: 0, level: 0, speaking: false, pending: 0, note: null,
  });
  const patch = (p: Partial<GoLiveState>) => setState((s) => ({ ...s, ...p }));

  const userId = useRef<string | null>(null);
  const latest = useRef(report);
  latest.current = report;
  // The editor hands a new function on every render; the session must not
  // restart because of it, so it is read from here.
  const editRef = useRef(editReport);
  editRef.current = editReport;
  const mounted = useRef(true);
  const live = useRef<LiveHandle | null>(null);
  const starting = useRef(false);
  const releaseScreen = useRef<(() => void) | null>(null);
  /** What was said this session, piece by piece, with any question asked about it. */
  const said = useRef<string[]>([]);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const queued = useRef(new Set<string>());
  const reportId = report.id;
  const nounRef = useRef("ממצא");
  nounRef.current = itemsSectionFor(report.surveyType)?.noun ?? "ממצא";

  const deps = useRef<PipelineDeps>({
    getDraft,
    updateDraft,
    readAudio,
    deleteAudio,
    transcribe: (audio, opts) => goTranscribe(audio, opts),
    extract: (ctx, transcript, opts) => goExtract(ctx, transcript, opts),
    getReport: () => (mounted.current ? latest.current : null),
    previousFor: () => said.current.slice(-2).join("\n") || undefined,
    now: () => Date.now(),
    sleep,
  });

  const setPending = () => patch({ pending: queued.current.size });

  /** A piece understood: straight into the report, with a way back. */
  const write = useCallback(async (d: GoDraft) => {
    const p = d.proposals;
    const transcript = d.transcript ?? "";
    const questions = p?.questions ?? [];
    said.current.push(questions.length ? `${transcript}\n(נשאל: ${questions.join(" ")})` : transcript);

    if (!p || !hasProposals(p)) {
      await updateDraft(d.id, (x) => ({ ...x, status: "applied", appliedAt: Date.now() }));
      if (questions.length) patch({ note: { kind: "question", text: questions[0], at: Date.now() } });
      return;
    }
    const before = latest.current;
    const outcome = applyProposals(before, p, d.id);
    await updateDraft(d.id, (x) => ({ ...x, status: "applied", appliedAt: Date.now() }));
    editRef.current((r) => applyProposals(r, p, d.id).report);
    // Until the editor renders it, the next piece reads the report from here.
    latest.current = outcome.report;
    const undoFn = makeUndo(before, outcome.report);

    const beforeIds = new Set(before.items.map((it) => it.id));
    const touched = [
      ...outcome.report.items.filter((it) => !beforeIds.has(it.id)).map((it) => it.id),
      ...p.findings.filter((f) => f.include && f.op === "update" && f.targetId).map((f) => f.targetId!),
    ];
    flash(touched);

    let undone = false;
    patch({
      note: {
        kind: questions.length ? "question" : "done",
        text: questions.length ? questions[0] : describeOutcome(p, nounRef.current) || "נכתב בדוח",
        at: Date.now(),
        undo: () => {
          if (undone) return;
          undone = true;
          editRef.current(undoFn);
          patch({ note: { kind: "done", text: "בוטל", at: Date.now() } });
        },
      },
    });
  }, []);

  /** Runs one piece through, in order behind the ones before it. */
  const enqueue = useCallback((id: string) => {
    if (queued.current.has(id)) return;
    queued.current.add(id);
    setPending();
    queue.current = queue.current.then(async () => {
      try {
        const d = await processDraft(id, deps.current);
        if (!d) return;
        if (d.status === "review") {
          await write(d);
        } else if (d.status === "queued" && d.error) {
          patch({ note: { kind: "waiting", text: d.error.message, at: Date.now() } });
        } else if (d.status === "failed" && d.error) {
          // Nothing heard in a piece is not worth interrupting for.
          if (d.error.code === "no_speech" || d.error.code === "no_audio") {
            await updateDraft(id, (x) => ({ ...x, status: "discarded" }));
          } else {
            patch({ note: { kind: "error", text: d.error.message, at: Date.now() } });
          }
        }
      } catch (err) {
        console.error("[go] piece failed", err);
      } finally {
        queued.current.delete(id);
        if (mounted.current) setPending();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- everything it reads is a ref
  }, [write]);

  /** Pieces left from before — a lost connection, a closed app — sent now. */
  const resume = useCallback(async () => {
    const uid = userId.current ?? (userId.current = await currentUserId());
    if (!uid) return;
    const list = await draftsForReport(reportId, uid).catch(() => [] as GoDraft[]);
    for (const d of list) {
      if (queued.current.has(d.id)) continue;
      if (d.status === "recording" && live.current) continue; // being recorded now
      if (d.status === "recording") {
        await updateDraft(d.id, (x) => ({ ...x, status: x.chunks > 0 ? "queued" : "discarded" }));
      }
      const cur = await getDraft(d.id);
      if (!cur || cur.status === "discarded" || cur.status === "applied") continue;
      if (cur.status === "failed" && cur.error && ["no_speech", "no_audio"].includes(cur.error.code)) continue;
      if (cur.error?.retryAt && cur.error.retryAt > Date.now()) continue;
      enqueue(d.id);
    }
  }, [reportId, enqueue]);

  useEffect(() => {
    mounted.current = true;
    void currentUserId().then((u) => { userId.current = u; });
    void pruneDrafts().catch(() => {});
    void resume();
    const online = () => void resume();
    window.addEventListener("online", online);
    return () => {
      mounted.current = false;
      window.removeEventListener("online", online);
      // Leaving the report ends listening; what was said is kept.
      void live.current?.stop();
      live.current = null;
      releaseScreen.current?.();
    };
  }, [resume]);

  // ── Listening ──────────────────────────────────────────────────────────

  /** Called from the GO tap itself: iOS starts audio only inside one. */
  function start() {
    if (live.current || starting.current) return;
    const uid = userId.current;
    if (!uid) {
      toast.error("צריך להיות מחובר כדי להשתמש ב-GO.");
      return;
    }
    starting.current = true;
    said.current = [];
    startLive({
      beginSegment: async (mime) => {
        const id = uuid();
        await putDraft({
          id, userId: uid, reportId, createdAt: Date.now(), updatedAt: Date.now(),
          status: "recording", mime, durationSec: 0, chunks: 0, attempts: 0, live: true,
        });
        return id;
      },
      onChunk: (id, seq, data) => appendAudio(id, seq, data),
      endSegment: (id, { durationSec, speech }) => {
        void (async () => {
          if (!speech) {
            await deleteAudio(id).catch(() => {});
            await updateDraft(id, (x) => ({ ...x, status: "discarded" })).catch(() => {});
            return;
          }
          await updateDraft(id, (x) => ({ ...x, status: x.chunks > 0 ? "queued" : "discarded", durationSec }));
          enqueue(id);
        })();
      },
      onLevel: (level, speaking) => setState((s) => (s.listening ? { ...s, level, speaking } : s)),
      onInterrupted: () => {
        toast.message("המיקרופון נלקח (שיחה?) — GO נעצר. מה שנאמר נשמר.");
        void stop();
      },
    })
      .then((handle) => {
        starting.current = false;
        if (!mounted.current) {
          void handle.stop();
          return;
        }
        live.current = handle;
        patch({ listening: true, startedAt: Date.now(), level: 0, speaking: false, note: null });
        keepScreenOn().then((release) => {
          if (live.current) releaseScreen.current = release;
          else release();
        });
      })
      .catch((err) => {
        starting.current = false;
        toast.error(err instanceof Error ? err.message : "לא ניתן להתחיל להקשיב.", { duration: 8000 });
      });
  }

  async function stop() {
    const handle = live.current;
    live.current = null;
    patch({ listening: false, level: 0, speaking: false });
    releaseScreen.current?.();
    releaseScreen.current = null;
    await handle?.stop();
  }

  return {
    state,
    start,
    stop,
    dismiss: () => patch({ note: null }),
    retry: () => void resume(),
  };
}
