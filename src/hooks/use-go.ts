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
import {
  GuideState,
  Question,
  askedContext,
  classify,
  followupsFor,
  newGuideState,
  nextQuestion,
  satisfied,
  writeLocal,
} from "@/lib/go/guide";
import { LiveHandle, listenOnce, startLive } from "@/lib/go/live";
import { processDraft, transcribeDraft, type PipelineDeps } from "@/lib/go/pipeline";
import { voiceScriptFor } from "@/lib/voice/script";
import { keepScreenOn, speak, stopSpeaking } from "@/lib/voice/speech";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface GoNote {
  kind: "done" | "question" | "error" | "waiting";
  text: string;
  at: number;
  /** Puts the report back as it was before this piece. */
  undo?: () => void;
}

export type GoMode = "idle" | "guided" | "free";
export type GoPhase = "speaking" | "listening" | "working" | "idle";

export interface GoLiveState {
  mode: GoMode;
  phase: GoPhase;
  /** What she is asking now (guided). */
  question: string | null;
  startedAt: number;
  level: number;
  speaking: boolean;
  /** Pieces recorded and not yet in the report. */
  pending: number;
  note: GoNote | null;
}

/**
 * Brings a finding GO just wrote into view, and marks it for a moment.
 *
 * The editor shows one step at a time, so the findings may not be on screen
 * when one is written: the editor is told (see `onFindings`) and turns to
 * them, and this looks again for a moment until they are there.
 */
function flash(ids: string[], tries = 8) {
  setTimeout(() => {
    const els = ids
      .map((id) => document.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(id)}"]`))
      .filter((el): el is HTMLElement => !!el);
    if (!els.length) {
      if (ids.length && tries > 1) flash(ids, tries - 1);
      return;
    }
    els[els.length - 1].scrollIntoView({ behavior: "smooth", block: "center" });
    for (const el of els) {
      el.classList.remove("go-flash");
      void el.offsetWidth; // restart the animation
      el.classList.add("go-flash");
      setTimeout(() => el.classList.remove("go-flash"), 2600);
    }
  }, 120);
}

const GREETING = "בוא נמלא את הדוח. אפשר לענות במילים שלך, ולהגיד דלג או סיום.";
const HELP = "אפשר לענות במילים שלך, גם יותר ממה ששאלתי. דלג עובר לשאלה הבאה, שוב חוזר על השאלה, וסיום עוצר.";
const NO_SIGNAL = "אין קליטה כרגע. אני ממשיכה להקשיב בלי שאלות, והכל ייכנס לדוח כשהחיבור יחזור.";

interface Written {
  before: SurveyReport;
  after: SurveyReport;
  added: string[];
  statusSaid: boolean;
  questions: string[];
}

/**
 * GO for the report on screen. A tap starts a conversation: she reads out
 * what the report still needs, heading by heading, and what is answered —
 * in the consultant's own words, as much or as little as he likes — is
 * written into the report while the editor stays on screen. Every answer is
 * kept on the phone until it is in the report, and every one can be taken
 * back. Without a connection, she says so and goes on just listening; what
 * was said goes in when the connection returns.
 */
export function useGo(
  report: SurveyReport,
  editReport: (fn: (r: SurveyReport) => SurveyReport) => void,
  /** The findings GO has just written or is asking about, for the editor to put on screen. */
  onFindings?: (ids: string[]) => void,
) {
  const [state, setState] = useState<GoLiveState>({
    mode: "idle", phase: "idle", question: null, startedAt: 0, level: 0, speaking: false, pending: 0, note: null,
  });
  const patch = (p: Partial<GoLiveState>) => setState((s) => ({ ...s, ...p }));

  const userId = useRef<string | null>(null);
  const latest = useRef(report);
  latest.current = report;
  // The editor hands a new function on every render; the session must not
  // restart because of it, so it is read from here.
  const editRef = useRef(editReport);
  editRef.current = editReport;
  const showRef = useRef(onFindings);
  showRef.current = onFindings;
  /** Puts the findings on screen and marks them. */
  const show = useCallback((ids: string[]) => {
    if (!ids.length) return;
    showRef.current?.(ids);
    flash(ids);
  }, []);
  const nounRef = useRef("ממצא");
  nounRef.current = itemsSectionFor(report.surveyType)?.noun ?? "ממצא";
  const mounted = useRef(true);
  const session = useRef<AbortController | null>(null);
  const turn = useRef<AbortController | null>(null);
  const skipNow = useRef(false);
  const live = useRef<LiveHandle | null>(null);
  const releaseScreen = useRef<(() => void) | null>(null);
  /** What was said this session, piece by piece. */
  const said = useRef<string[]>([]);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const queued = useRef(new Set<string>());
  const reportId = report.id;

  const deps = useRef<PipelineDeps>({
    getDraft,
    updateDraft,
    readAudio,
    deleteAudio,
    transcribe: (audio, opts) => goTranscribe(audio, opts),
    extract: (ctx, transcript, opts) => goExtract(ctx, transcript, opts),
    getReport: () => (mounted.current ? latest.current : null),
    previousFor: (d) => [...said.current.slice(-2), d.asked ?? ""].filter(Boolean).join("\n") || undefined,
    now: () => Date.now(),
    sleep,
  });

  const setPending = () => patch({ pending: queued.current.size });

  /** A piece understood: straight into the report, with a way back. */
  const write = useCallback(async (d: GoDraft): Promise<Written> => {
    const p = d.proposals;
    const transcript = d.transcript ?? "";
    const questions = p?.questions ?? [];
    if (transcript) said.current.push(transcript);
    if (!p || !hasProposals(p)) {
      await updateDraft(d.id, (x) => ({ ...x, status: "applied", appliedAt: Date.now() }));
      return { before: latest.current, after: latest.current, added: [], statusSaid: false, questions };
    }
    const before = latest.current;
    const outcome = applyProposals(before, p, d.id);
    await updateDraft(d.id, (x) => ({ ...x, status: "applied", appliedAt: Date.now() }));
    editRef.current((r) => applyProposals(r, p, d.id).report);
    // Until the editor renders it, the next piece reads the report from here.
    latest.current = outcome.report;
    const undoFn = makeUndo(before, outcome.report);

    const beforeIds = new Set(before.items.map((it) => it.id));
    const added = outcome.report.items.filter((it) => !beforeIds.has(it.id)).map((it) => it.id);
    show([...added, ...p.findings.filter((f) => f.include && f.op === "update" && f.targetId).map((f) => f.targetId!)]);

    let undone = false;
    patch({
      note: {
        kind: "done",
        text: describeOutcome(p, nounRef.current) || "נכתב בדוח",
        at: Date.now(),
        undo: () => {
          if (undone) return;
          undone = true;
          editRef.current(undoFn);
          patch({ note: { kind: "done", text: "בוטל", at: Date.now() } });
        },
      },
    });
    return {
      before, after: outcome.report, added,
      statusSaid: p.findings.some((f) => f.include && f.values.status !== ""),
      questions,
    };
  }, [show]);

  /** Runs one piece through, in order behind the ones before it (free listening, and leftovers). */
  const enqueue = useCallback((id: string) => {
    if (queued.current.has(id)) return;
    queued.current.add(id);
    setPending();
    queue.current = queue.current.then(async () => {
      try {
        const d = await processDraft(id, deps.current);
        if (!d) return;
        if (d.status === "review") {
          const w = await write(d);
          if (w.questions.length) patch({ note: { kind: "question", text: w.questions[0], at: Date.now() } });
        } else if (d.status === "queued" && d.error) {
          patch({ note: { kind: "waiting", text: d.error.message, at: Date.now() } });
        } else if (d.status === "failed" && d.error) {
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
      // A session running now owns its own pieces.
      if (session.current && (d.status === "recording" || d.status === "transcribing" || d.status === "understanding")) continue;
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
      // Leaving the report ends GO; what was said is kept.
      session.current?.abort();
      turn.current?.abort();
      stopSpeaking();
      void live.current?.stop();
      live.current = null;
      releaseScreen.current?.();
    };
  }, [resume]);

  // ── Shared ─────────────────────────────────────────────────────────────

  async function newDraft(mime: string, asked?: string): Promise<string> {
    const id = uuid();
    await putDraft({
      id, userId: userId.current!, reportId, createdAt: Date.now(), updatedAt: Date.now(),
      status: "recording", mime, durationSec: 0, chunks: 0, attempts: 0, live: true, ...(asked ? { asked } : {}),
    });
    return id;
  }

  async function discard(id: string) {
    await deleteAudio(id).catch(() => {});
    await updateDraft(id, (x) => ({ ...x, status: "discarded" })).catch(() => {});
  }

  async function queueDraft(id: string, durationSec: number) {
    await updateDraft(id, (x) => ({ ...x, status: x.chunks > 0 ? "queued" : "discarded", durationSec }));
  }

  function ended() {
    session.current = null;
    turn.current = null;
    releaseScreen.current?.();
    releaseScreen.current = null;
    if (mounted.current) patch({ mode: "idle", phase: "idle", question: null, level: 0, speaking: false });
  }

  // ── Just listening ─────────────────────────────────────────────────────

  /** Listens on, cutting at pauses, with no questions: when she cannot be answered (no connection). */
  async function startFree(audioCtx?: AudioContext) {
    patch({ mode: "free", phase: "listening", question: null });
    try {
      const handle = await startLive({
        audioCtx,
        beginSegment: (mime) => newDraft(mime),
        onChunk: (id, seq, data) => appendAudio(id, seq, data),
        endSegment: (id, { durationSec, speech }) => {
          void (async () => {
            if (!speech) return discard(id);
            await queueDraft(id, durationSec);
            enqueue(id);
          })();
        },
        onLevel: (level, speaking) => setState((s) => (s.mode === "free" ? { ...s, level, speaking } : s)),
        onInterrupted: () => {
          toast.message("המיקרופון נלקח (שיחה?) — GO נעצר. מה שנאמר נשמר.");
          void stop();
        },
      });
      if (!mounted.current || !session.current) {
        void handle.stop();
        return;
      }
      live.current = handle;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "לא ניתן להתחיל להקשיב.", { duration: 8000 });
      ended();
    }
  }

  // ── The conversation ───────────────────────────────────────────────────

  async function converse(ac: AbortController, audioCtx: AudioContext | undefined): Promise<"ended" | "free"> {
    const steps = voiceScriptFor(latest.current.surveyType) ?? [];
    const st: GuideState = newGuideState();
    const misses = new Map<string, number>();
    let clarify: string | null = null;
    let prefix = `${GREETING} `;
    let relisten = false;
    let waitLong = false;

    const say = async (text: string) => {
      if (ac.signal.aborted || !text) return;
      patch({ phase: "speaking" });
      await speak(text, ac.signal);
    };
    const pass = (q: Question) => {
      if (q.kind === "items") st.itemsDone.add(q.key);
      else st.skipped.add(q.key);
    };
    const miss = (q: Question, again: string): string => {
      const m = (misses.get(q.key) ?? 0) + 1;
      misses.set(q.key, m);
      if (m < 2) return again;
      // Twice without an answer it can use: on to the next, without a fuss.
      pass(q);
      return "";
    };

    while (!ac.signal.aborted) {
      const isClarify = !!clarify;
      const q: Question | null = clarify
        ? { kind: "clarify", key: "clarify", text: clarify }
        : nextQuestion(latest.current, steps, st);
      clarify = null;
      if (!q) {
        await say(`${prefix}סיימנו. כל מה שאמרת נכתב בדוח.`);
        return "ended";
      }
      if (!relisten) {
        st.asked.set(q.key, (st.asked.get(q.key) ?? 0) + 1);
        if (q.kind === "followup" && q.field === "priority") st.explainedPriority = true;
        patch({ question: q.text });
        // The first time, this runs inside the GO tap: iOS lets her speak only then.
        await say(prefix + q.text);
      }
      prefix = "";
      relisten = false;
      if (ac.signal.aborted) break;
      if (skipNow.current) {
        skipNow.current = false;
        pass(q);
        continue;
      }

      // ── The answer ───────────────────────────────────────────────────
      const t = new AbortController();
      turn.current = t;
      const onStop = () => t.abort();
      ac.signal.addEventListener("abort", onStop);
      patch({ phase: "listening", level: 0, speaking: false });
      let ans;
      try {
        ans = await listenOnce({
          audioCtx,
          beginSegment: (mime) => newDraft(mime, askedContext(q, nounRef.current)),
          onChunk: (id, seq, data) => appendAudio(id, seq, data),
          onLevel: (level, speaking) => setState((s) => (s.phase === "listening" ? { ...s, level, speaking } : s)),
          signal: t.signal,
          idleMs: waitLong ? 30_000 : undefined,
        });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "לא ניתן להקשיב.", { duration: 8000 });
        break;
      } finally {
        ac.signal.removeEventListener("abort", onStop);
        turn.current = null;
      }
      waitLong = false;

      if (skipNow.current) {
        skipNow.current = false;
        await discard(ans.id);
        pass(q);
        continue;
      }
      if (ac.signal.aborted) {
        // Stopped mid-answer: what was said still goes in.
        if (ans.speech) {
          await queueDraft(ans.id, ans.durationSec);
          enqueue(ans.id);
        } else await discard(ans.id);
        break;
      }
      if (!ans.speech) {
        await discard(ans.id);
        prefix = miss(q, "לא שמעתי. ");
        continue;
      }

      await queueDraft(ans.id, ans.durationSec);
      patch({ phase: "working" });
      const heard = await transcribeDraft(ans.id, deps.current);
      if (ac.signal.aborted) {
        if (heard?.status === "understanding" || heard?.status === "queued") enqueue(ans.id);
        break;
      }
      if (!heard || heard.status === "queued") {
        // No connection, or the provider's limit: answers cannot be heard now.
        if (heard) enqueue(ans.id);
        await say(NO_SIGNAL);
        return ac.signal.aborted ? "ended" : "free";
      }
      if (heard.status === "failed" || !heard.transcript) {
        await discard(ans.id);
        prefix = miss(q, "לא שמעתי. ");
        continue;
      }

      const a = classify(heard.transcript, q);
      if (a.kind === "command" || a.kind === "done" || a.kind === "gate") await discard(ans.id);
      if (a.kind === "command") {
        if (a.command === "stop") {
          await say("עצרתי. מה שאמרת נשמר.");
          return "ended";
        }
        if (a.command === "skip") {
          pass(q);
          prefix = "דילגתי. ";
        } else if (a.command === "wait") {
          await say("בסדר, אני מחכה.");
          relisten = true;
          waitLong = true;
        } else if (a.command === "help") {
          prefix = `${HELP} `;
        }
        continue;
      }
      if (a.kind === "done") {
        st.itemsDone.add(q.key);
        continue;
      }
      if (a.kind === "gate") {
        st.gates.set(q.key, a.yes);
        continue;
      }
      if (a.kind === "local" && q.kind === "followup") {
        const before = latest.current;
        const after = writeLocal(before, q.itemId, a.field, a.value);
        await updateDraft(ans.id, (x) => ({ ...x, status: "applied", appliedAt: Date.now() }));
        editRef.current((r) => writeLocal(r, q.itemId, a.field, a.value));
        latest.current = after;
        show([q.itemId]);
        st.answered.add(q.key);
        const undoFn = makeUndo(before, after);
        let undone = false;
        patch({
          note: {
            kind: "done", text: `${nounRef.current} ${q.number}: ${heard.transcript}`, at: Date.now(),
            undo: () => {
              if (undone) return;
              undone = true;
              editRef.current(undoFn);
              patch({ note: { kind: "done", text: "בוטל", at: Date.now() } });
            },
          },
        });
        prefix = "רשמתי. ";
        continue;
      }

      // Words for the model.
      const d = await processDraft(ans.id, deps.current);
      if (!d || d.status === "queued") {
        if (d) enqueue(ans.id);
        if (ac.signal.aborted) break;
        await say(NO_SIGNAL);
        return ac.signal.aborted ? "ended" : "free";
      }
      if (d.status !== "review") {
        prefix = miss(q, "משהו השתבש. ");
        continue;
      }
      const w = await write(d);
      for (const id of w.added) st.followups.push(...followupsFor(w.after, id, w.statusSaid));
      const wrote = w.after !== w.before;
      if (w.questions.length) {
        clarify = w.questions[0];
        prefix = wrote ? "רשמתי. " : "";
        continue;
      }
      if (!isClarify && !satisfied(q, w.before, w.after)) {
        prefix = (wrote ? "רשמתי. " : "") + miss(q, "לא הבנתי. ");
        continue;
      }
      if (q.kind === "followup") st.answered.add(q.key);
      prefix = wrote ? "רשמתי. " : "";
    }
    return "ended";
  }

  /** Called from the GO tap itself: iOS starts audio only inside one. */
  function start() {
    if (session.current) return;
    if (!userId.current) {
      toast.error("צריך להיות מחובר כדי להשתמש ב-GO.");
      return;
    }
    // Created now, inside the tap, so it runs on iOS.
    let audioCtx: AudioContext | undefined;
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      audioCtx = Ctx ? new Ctx() : undefined;
    } catch {
      audioCtx = undefined;
    }
    const ac = new AbortController();
    session.current = ac;
    skipNow.current = false;
    said.current = [];
    setState((s) => ({ ...s, mode: "guided", phase: "speaking", startedAt: Date.now(), note: null, question: null }));
    keepScreenOn().then((release) => {
      if (session.current === ac) releaseScreen.current = release;
      else release();
    });
    converse(ac, audioCtx)
      .then(async (how) => {
        if (how === "free" && session.current === ac && mounted.current) {
          await startFree(audioCtx);
          return;
        }
        audioCtx?.close().catch(() => {});
        if (session.current === ac) ended();
      })
      .catch((err) => {
        console.error("[go] conversation failed", err);
        toast.error("משהו השתבש ב-GO. מה שנאמר נשמר.");
        audioCtx?.close().catch(() => {});
        ended();
      });
  }

  async function stop() {
    session.current?.abort();
    turn.current?.abort();
    stopSpeaking();
    const handle = live.current;
    live.current = null;
    ended();
    await handle?.stop();
  }

  /** Passes over the question she is asking. */
  function skip() {
    skipNow.current = true;
    stopSpeaking();
    turn.current?.abort();
  }

  return {
    state,
    start,
    stop,
    skip,
    dismiss: () => patch({ note: null }),
    retry: () => void resume(),
  };
}
