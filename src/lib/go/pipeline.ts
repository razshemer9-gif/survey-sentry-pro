// A draft's way from recording to proposals: transcribe, then understand.
// Each step is written to the draft before the next begins, so a step that
// fails is retried alone — a recording is never sent twice once its words
// are known.
//
// Retries are measured: a hiccup is tried again twice, a little later each
// time; the free plan's limit is waited out (when the wait is short) rather
// than hammered; anything else stops and waits for the consultant.

import type { SurveyReport } from "../types";
import { GoApiError } from "./api";
import { buildContext, GoContext, GoResult } from "./context";
import { toProposals } from "./apply";
import type { GoDraft } from "./drafts";

export interface PipelineDeps {
  getDraft(id: string): Promise<GoDraft | undefined>;
  updateDraft(id: string, fn: (d: GoDraft) => GoDraft): Promise<GoDraft | undefined>;
  readAudio(id: string, mime: string): Promise<Blob | null>;
  deleteAudio(id: string): Promise<void>;
  transcribe(audio: Blob, opts: { mime: string; durationSec: number; requestId: string }): Promise<string>;
  extract(context: GoContext, transcript: string, opts: { requestId: string }): Promise<GoResult>;
  /** The report as it is now — read at the moment the proposals are made. */
  getReport(): SurveyReport | null;
  /** What was said just before this piece, in a live session. */
  previousFor?(d: GoDraft): string | undefined;
  now(): number;
  sleep(ms: number): Promise<void>;
}

/** How long a "too many requests" is waited out here; longer, and it is left queued. */
export const AUTO_WAIT_LIMIT_S = 45;
const BACKOFF_MS = [2000, 6000];

const inFlight = new Set<string>();

/** Whether a draft is being worked on right now, in this tab. */
export function isProcessing(id: string): boolean {
  return inFlight.has(id);
}

/** The full text the model reads: the recording, then each spoken answer to its questions. */
export function fullTranscript(d: Pick<GoDraft, "transcript" | "answers">): string {
  const parts = [d.transcript ?? ""];
  for (const a of d.answers ?? []) if (a.trim()) parts.push(`(השלמה) ${a.trim()}`);
  return parts.filter(Boolean).join("\n");
}

/**
 * Only the words: guided GO reads them first, for a "דלג" or a "סיימתי"
 * that needs no model. The transcript is kept on the draft, so a later
 * processDraft goes straight on to understanding it.
 */
export async function transcribeDraft(id: string, deps: PipelineDeps): Promise<GoDraft | undefined> {
  const d = await deps.getDraft(id);
  if (!d || d.transcript !== undefined) return d;
  await deps.updateDraft(id, (x) => ({ ...x, status: "transcribing", error: undefined }));
  const audio = await deps.readAudio(id, d.mime);
  if (!audio || audio.size === 0) {
    return deps.updateDraft(id, (x) => ({ ...x, status: "failed", transcript: "", error: { code: "no_audio", message: "ההקלטה ריקה." } }));
  }
  try {
    const text = await deps.transcribe(audio, { mime: d.mime, durationSec: d.durationSec, requestId: `${id}:t` });
    const next = await deps.updateDraft(id, (x) => ({ ...x, transcript: text, status: text ? "understanding" : "failed",
      error: text ? undefined : { code: "no_speech", message: "לא נשמע דיבור." } }));
    await deps.deleteAudio(id);
    return next;
  } catch (err) {
    const e = err instanceof GoApiError ? err : new GoApiError("unknown", err instanceof Error ? err.message : String(err));
    // Kept with its audio, to be sent later like any piece.
    return deps.updateDraft(id, (x) => ({ ...x, status: "queued", error: { code: e.code, message: e.message, ...(e.retryAfter ? { retryAt: deps.now() + e.retryAfter * 1000 } : {}) } }));
  }
}

/**
 * Moves a draft as far as it can go. Returns the draft as it was left.
 * Running it twice at once for one draft does nothing the second time.
 */
export async function processDraft(id: string, deps: PipelineDeps): Promise<GoDraft | undefined> {
  if (inFlight.has(id)) return deps.getDraft(id);
  inFlight.add(id);
  try {
    let d = await deps.getDraft(id);
    if (!d) return undefined;
    if (d.status === "applied" || d.status === "discarded" || d.status === "recording" || d.status === "review") return d;

    let attempt = 0;
    for (;;) {
      try {
        // ── Words ────────────────────────────────────────────────────────
        if (d.transcript === undefined) {
          d = (await deps.updateDraft(id, (x) => ({ ...x, status: "transcribing", error: undefined })))!;
          const audio = await deps.readAudio(id, d.mime);
          if (!audio || audio.size === 0) {
            return await deps.updateDraft(id, (x) => ({
              ...x, status: "failed", error: { code: "no_audio", message: "ההקלטה ריקה. אפשר להקליט שוב." },
            }));
          }
          const text = await deps.transcribe(audio, { mime: d.mime, durationSec: d.durationSec, requestId: `${id}:t` });
          if (!text) {
            await deps.deleteAudio(id);
            return await deps.updateDraft(id, (x) => ({
              ...x, status: "failed", transcript: "",
              error: { code: "no_speech", message: "לא נשמע דיבור בהקלטה. אפשר להקליט שוב, קרוב יותר לטלפון." },
            }));
          }
          d = (await deps.updateDraft(id, (x) => ({ ...x, transcript: text, status: "understanding" })))!;
          // The words are safe in the draft: the audio is no longer needed.
          await deps.deleteAudio(id);
        }

        // ── A spoken answer to the model's question ──────────────────────
        if (d.pendingAnswer) {
          const pa = d.pendingAnswer;
          d = (await deps.updateDraft(id, (x) => ({ ...x, status: "transcribing", error: undefined })))!;
          const audio = await deps.readAudio(pa.audioId, pa.mime);
          const text = audio && audio.size ? await deps.transcribe(audio, { mime: pa.mime, durationSec: pa.durationSec, requestId: `${pa.audioId}:t` }) : "";
          d = (await deps.updateDraft(id, (x) => ({
            ...x,
            pendingAnswer: undefined,
            answers: text ? [...(x.answers ?? []), text] : x.answers,
          })))!;
          await deps.deleteAudio(pa.audioId);
          if (!text && d.result) {
            // Nothing heard: back to the proposals as they were.
            return await deps.updateDraft(id, (x) => ({
              ...x, status: "review", error: { code: "no_speech", message: "לא נשמעה תשובה. אפשר לנסות שוב." },
            }));
          }
        }

        // ── Meaning ──────────────────────────────────────────────────────
        const report = deps.getReport();
        if (!report) {
          return await deps.updateDraft(id, (x) => ({
            ...x, status: "queued", error: { code: "no_report", message: "הדוח לא פתוח. הטיוטה תעובד כשהוא ייפתח." },
          }));
        }
        const transcript = fullTranscript(d);
        if (!transcript.trim()) {
          return await deps.updateDraft(id, (x) => ({
            ...x, status: "failed", error: { code: "no_speech", message: "לא נשמע דיבור בהקלטה." },
          }));
        }
        d = (await deps.updateDraft(id, (x) => ({ ...x, status: "understanding", error: undefined })))!;
        const answersCount = d.answers?.length ?? 0;
        const previous = deps.previousFor?.(d);
        const context: GoContext = { ...buildContext(report), ...(previous ? { previous } : {}) };
        const result = await deps.extract(context, transcript, { requestId: `${id}:x${answersCount}` });
        const proposals = toProposals(result, deps.getReport() ?? report);
        return await deps.updateDraft(id, (x) => ({
          ...x, status: "review", result, proposals, error: undefined, attempts: x.attempts + 1,
        }));
      } catch (err) {
        const e = err instanceof GoApiError ? err : new GoApiError("unknown", err instanceof Error ? err.message : String(err));
        if (e.code === "offline") {
          return await deps.updateDraft(id, (x) => ({ ...x, status: "queued", error: { code: e.code, message: e.message } }));
        }
        if (e.code === "rate_limited") {
          const wait = Math.max(1, e.retryAfter ?? 20);
          if (wait <= AUTO_WAIT_LIMIT_S && attempt < 2) {
            attempt++;
            await deps.updateDraft(id, (x) => ({
              ...x, status: "queued",
              error: { code: e.code, message: `השירות עמוס. ממשיך בעוד ${Math.ceil(wait)} שניות…`, retryAt: deps.now() + wait * 1000 },
            }));
            await deps.sleep(wait * 1000);
            d = (await deps.getDraft(id))!;
            if (!d || d.status === "discarded") return d;
            continue;
          }
          return await deps.updateDraft(id, (x) => ({
            ...x, status: "queued",
            error: { code: e.code, message: "הגענו למגבלת השימוש של השירות החינמי. הטיוטה שמורה — אפשר לנסות שוב מאוחר יותר.", retryAt: deps.now() + wait * 1000 },
          }));
        }
        if ((e.code === "provider" || e.code === "timeout" || e.code === "unknown") && attempt < BACKOFF_MS.length) {
          await deps.sleep(BACKOFF_MS[attempt]);
          attempt++;
          d = (await deps.getDraft(id))!;
          if (!d || d.status === "discarded") return d;
          continue;
        }
        return await deps.updateDraft(id, (x) => ({
          ...x, status: "failed", error: { code: e.code, message: e.message },
        }));
      }
    }
  } finally {
    inFlight.delete(id);
  }
}
