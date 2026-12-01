// The phone's side of the go-assistant Edge Function. The provider's key is
// there, never here: the phone sends its own sign-in token and nothing else.

import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "../supabase";
import type { GoContext, GoResult } from "./context";

export type GoErrorCode =
  | "offline" | "unauthorized" | "not_configured" | "disabled" | "bad_request" | "too_large"
  | "quota" | "rate_limited" | "provider" | "timeout" | "no_speech" | "unknown";

export class GoApiError extends Error {
  constructor(public code: GoErrorCode, message: string, public retryAfter?: number) {
    super(message);
  }
  /** Worth trying again by itself, without the consultant doing anything. */
  get transient(): boolean {
    return this.code === "offline" || this.code === "provider" || this.code === "timeout" || this.code === "rate_limited";
  }
}

const FUNCTION = "go-assistant";

async function toError(err: unknown): Promise<GoApiError> {
  if (err instanceof FunctionsHttpError) {
    const res = err.context as Response;
    let body: { error?: string; code?: GoErrorCode; retryAfter?: number } = {};
    try {
      body = await res.clone().json();
    } catch {
      // not JSON: a gateway page
    }
    const retryHeader = Number(res.headers.get("Retry-After"));
    const retryAfter = body.retryAfter ?? (Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : undefined);
    const code: GoErrorCode = body.code
      ?? (res.status === 401 ? "unauthorized" : res.status === 429 ? "rate_limited" : res.status >= 500 ? "provider" : "unknown");
    return new GoApiError(code, body.error ?? `שגיאה ${res.status}`, retryAfter);
  }
  if (err instanceof FunctionsFetchError || (typeof navigator !== "undefined" && !navigator.onLine)) {
    return new GoApiError("offline", "אין חיבור לאינטרנט. ההקלטה שמורה בטלפון ותישלח כשהחיבור יחזור.");
  }
  if (err instanceof Error && err.name === "AbortError") return new GoApiError("timeout", "הבקשה ארכה יותר מדי.");
  return new GoApiError("unknown", err instanceof Error ? err.message : String(err));
}

async function call<T>(body: FormData | Record<string, unknown>, timeout: number, signal?: AbortSignal): Promise<T> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new GoApiError("offline", "אין חיבור לאינטרנט. ההקלטה שמורה בטלפון ותישלח כשהחיבור יחזור.");
  }
  try {
    const { data, error } = await supabase.functions.invoke(FUNCTION, { body, timeout, signal });
    if (error) throw error;
    return data as T;
  } catch (err) {
    throw err instanceof GoApiError ? err : await toError(err);
  }
}

export interface GoStatus {
  configured: boolean;
  enabled: boolean;
}

/** Whether GO's server side is set up. Null when it could not be asked (offline). */
export async function goStatus(): Promise<GoStatus | null> {
  try {
    return await call<GoStatus>({ action: "status" }, 8000);
  } catch {
    return null;
  }
}

export function audioFilename(mime: string): string {
  if (mime.includes("webm")) return "go.webm";
  if (mime.includes("ogg")) return "go.ogg";
  if (mime.includes("wav")) return "go.wav";
  return "go.m4a";
}

export async function goTranscribe(
  audio: Blob,
  opts: { mime: string; durationSec: number; requestId: string; signal?: AbortSignal },
): Promise<string> {
  const form = new FormData();
  form.append("action", "transcribe");
  form.append("requestId", opts.requestId);
  form.append("durationSec", String(Math.round(opts.durationSec)));
  form.append("audio", new File([audio], audioFilename(opts.mime), { type: opts.mime || "audio/mp4" }));
  const data = await call<{ text: string }>(form, 120_000, opts.signal);
  return (data?.text ?? "").trim();
}

export async function goExtract(
  context: GoContext,
  transcript: string,
  opts: { requestId: string; signal?: AbortSignal },
): Promise<GoResult> {
  const data = await call<{ result: GoResult }>(
    { action: "extract", requestId: opts.requestId, context, transcript },
    90_000,
    opts.signal,
  );
  if (!data?.result) throw new GoApiError("provider", "לא התקבלה תשובה מה-AI.");
  return data.result;
}

export interface GoUsageSummary {
  since: string;
  transcriptions: number;
  audio_seconds: number;
  extractions: number;
  tokens: number;
  rate_limited: number;
  errors: number;
  avg_extract_ms: number | null;
  last_extract: { at: string; remaining_requests: number | null; remaining_tokens: number | null; limit_requests: number | null; limit_tokens: number | null } | null;
  last_transcribe: { at: string; remaining_requests: number | null; limit_requests: number | null } | null;
  by_user: { user_id: string; name: string | null; extractions: number; audio_seconds: number; tokens: number }[];
}

/** Owners and admins: the last day's use of GO. */
export async function goUsageSummary(hours = 24): Promise<GoUsageSummary> {
  const { data, error } = await supabase.rpc("go_usage_summary", { p_hours: hours });
  if (error) throw new Error(error.message);
  return data as GoUsageSummary;
}
