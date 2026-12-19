// GO, server side: the only place the AI provider's key exists.
//
// The app is a static site, so a key in it is a key anyone can read. The
// phone sends its recording and its transcript here; this function checks who
// is asking, keeps each account within its share of the free plan, talks to
// the provider, checks the answer, and writes one usage row per call (counts
// only — never the words).
//
//   POST {action:"status"}                       → is GO set up
//   POST multipart action=transcribe, audio=…    → { text, duration }
//   POST {action:"extract", context, transcript} → { result }
//   POST {action:"intake", form, text}           → { result }   (the projects chat)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  SYSTEM_PROMPT,
  buildUserMessage,
  cleanTranscript,
  parseModelJson,
  resultSchema,
  sanitizeContext,
  validateResult,
} from "./logic.ts";
import {
  INTAKE_SYSTEM_PROMPT,
  buildIntakeMessage,
  cleanMessage,
  intakeSchema,
  sanitizeIntakeContext,
  validateIntake,
} from "./intake.ts";
import { ProviderError, RateInfo, complete, providerConfig, transcribe } from "./provider.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json", ...extra },
  });

type Code =
  | "unauthorized" | "not_configured" | "disabled" | "bad_request" | "too_large"
  | "quota" | "rate_limited" | "provider" | "timeout";

const fail = (status: number, code: Code, error: string, retryAfter?: number) =>
  json({ error, code, ...(retryAfter ? { retryAfter } : {}) }, status, retryAfter ? { "Retry-After": String(retryAfter) } : {});

const MAX_AUDIO_BYTES = 20 * 1024 * 1024; // the free plan takes 25 MB
const MAX_AUDIO_SECONDS = 330;

const envInt = (name: string, fallback: number) => {
  const n = Number.parseInt(Deno.env.get(name) ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail(405, "bad_request", "method not allowed");

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  // ── Who is asking ──────────────────────────────────────────────────────
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return fail(401, "unauthorized", "לא מחובר");
  const { data: caller, error: callerErr } = await admin.auth.getUser(token);
  if (callerErr || !caller?.user) return fail(401, "unauthorized", "לא מחובר");
  const userId = caller.user.id;

  // ── What they asked for ────────────────────────────────────────────────
  const isMultipart = (req.headers.get("content-type") ?? "").includes("multipart/form-data");
  let form: FormData | null = null;
  let body: Record<string, unknown> = {};
  try {
    if (isMultipart) form = await req.formData();
    else body = await req.json();
  } catch {
    return fail(400, "bad_request", "בקשה לא תקינה");
  }
  const action = String(form?.get("action") ?? body.action ?? "");
  const requestId = String(form?.get("requestId") ?? body.requestId ?? "").slice(0, 80) || null;

  const enabled = (Deno.env.get("GO_ENABLED") ?? "true").toLowerCase() !== "false";
  const cfg = providerConfig();

  if (action === "status") {
    return json({ configured: !!cfg && enabled, enabled, sttModel: cfg?.sttModel ?? null, llmModel: cfg?.llmModel ?? null });
  }
  if (!enabled) return fail(503, "disabled", "GO כבוי כרגע על ידי מנהל המערכת.");
  if (!cfg) return fail(503, "not_configured", "GO עדיין לא הוגדר: חסר מפתח API בשרת.");

  // ── This account's share of the day ────────────────────────────────────
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { data: today } = await admin
    .from("go_usage")
    .select("kind, audio_seconds, status")
    .eq("user_id", userId)
    .gte("created_at", since)
    .eq("status", "ok");
  const used = { extracts: 0, audio: 0 };
  for (const r of today ?? []) {
    if (r.kind === "extract") used.extracts++;
    if (r.kind === "transcribe") used.audio += Number(r.audio_seconds) || 0;
  }

  const started = Date.now();
  const log = async (row: {
    kind: "transcribe" | "extract";
    status: "ok" | "rate_limited" | "error";
    model: string;
    audio_seconds?: number | null;
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    rate?: RateInfo;
    error_code?: string | null;
    structured?: boolean | null;
  }) => {
    const { error } = await admin.from("go_usage").insert({
      user_id: userId,
      kind: row.kind,
      status: row.status,
      model: row.model,
      request_id: requestId,
      audio_seconds: row.audio_seconds ?? null,
      prompt_tokens: row.prompt_tokens ?? null,
      completion_tokens: row.completion_tokens ?? null,
      total_tokens: row.total_tokens ?? null,
      remaining_requests: row.rate?.remainingRequests ?? null,
      remaining_tokens: row.rate?.remainingTokens ?? null,
      limit_requests: row.rate?.limitRequests ?? null,
      limit_tokens: row.rate?.limitTokens ?? null,
      latency_ms: Date.now() - started,
      error_code: row.error_code ?? null,
      structured: row.structured ?? null,
    });
    if (error) console.error("[go] usage log failed", error.message);
  };

  const providerFailure = async (kind: "transcribe" | "extract", model: string, err: unknown) => {
    if (err instanceof ProviderError) {
      await log({ kind, model, status: err.code === "rate_limited" ? "rate_limited" : "error", rate: err.rate, error_code: err.code });
      if (err.code === "rate_limited") {
        const wait = Math.max(1, Math.ceil(err.rate.retryAfter ?? 20));
        return fail(429, "rate_limited", "הגענו למגבלת השימוש של השירות החינמי. ננסה שוב בעוד רגע.", wait);
      }
      if (err.code === "timeout") return fail(504, "timeout", "השירות לא ענה בזמן. ננסה שוב.");
      console.error(`[go] ${kind} provider error`, err.message);
      return fail(502, "provider", "שירות ה-AI החזיר שגיאה. ננסה שוב.");
    }
    console.error(`[go] ${kind} failed`, err);
    await log({ kind, model, status: "error", error_code: "internal" });
    return fail(502, "provider", "משהו השתבש בעיבוד. ההקלטה נשמרה בטלפון.");
  };

  // ── Transcribe ─────────────────────────────────────────────────────────
  if (action === "transcribe") {
    const audio = form?.get("audio");
    if (!(audio instanceof File) || audio.size === 0) return fail(400, "bad_request", "לא התקבלה הקלטה");
    if (audio.size > MAX_AUDIO_BYTES) return fail(413, "too_large", "ההקלטה ארוכה מדי");
    const claimed = Number(form?.get("durationSec") ?? 0);
    if (claimed > MAX_AUDIO_SECONDS) return fail(413, "too_large", "ההקלטה ארוכה מדי");
    const dailyAudio = envInt("GO_USER_DAILY_AUDIO_SECONDS", 3600);
    if (used.audio + Math.max(10, claimed || 0) > dailyAudio) {
      return fail(429, "quota", "הגעת למכסת ההקלטות היומית שלך ב-GO. אפשר להמשיך למלא ידנית.", 3600);
    }
    try {
      const t = await transcribe(cfg, audio, audio.name || "go.m4a");
      const text = cleanTranscript(t.text, t.segments);
      // Billed by the provider as at least ten seconds.
      const seconds = Math.max(10, Math.round(t.duration ?? claimed ?? 0));
      await log({ kind: "transcribe", model: cfg.sttModel, status: "ok", audio_seconds: seconds, rate: t.rate });
      return json({ text, duration: t.duration });
    } catch (err) {
      return providerFailure("transcribe", cfg.sttModel, err);
    }
  }

  // ── Understand ─────────────────────────────────────────────────────────
  if (action === "extract") {
    const ctx = sanitizeContext(body.context);
    const transcript = typeof body.transcript === "string" ? body.transcript.trim() : "";
    if (!ctx || !transcript) return fail(400, "bad_request", "בקשה לא תקינה");
    const dailyExtracts = envInt("GO_USER_DAILY_EXTRACTS", 150);
    if (used.extracts >= dailyExtracts) {
      return fail(429, "quota", "הגעת למכסת העיבודים היומית שלך ב-GO. אפשר להמשיך למלא ידנית.", 3600);
    }
    try {
      const c = await complete(cfg, SYSTEM_PROMPT, buildUserMessage(ctx, transcript), resultSchema(ctx));
      const parsed = parseModelJson(c.content);
      if (parsed === null) {
        await log({
          kind: "extract", model: cfg.llmModel, status: "error", error_code: "unparseable",
          prompt_tokens: c.usage.prompt, completion_tokens: c.usage.completion, total_tokens: c.usage.total, rate: c.rate,
        });
        return fail(502, "provider", "התשובה מה-AI לא הייתה תקינה. ננסה שוב.");
      }
      const result = validateResult(parsed, ctx);
      await log({
        kind: "extract", model: cfg.llmModel, status: "ok", structured: c.structured,
        prompt_tokens: c.usage.prompt, completion_tokens: c.usage.completion, total_tokens: c.usage.total, rate: c.rate,
      });
      return json({ result });
    } catch (err) {
      return providerFailure("extract", cfg.llmModel, err);
    }
  }

  // ── The projects chat: a typed message, into the form's fields ─────────
  // Counted with the extracts above: one share of the day for both.
  if (action === "intake") {
    const ctx = sanitizeIntakeContext(body.form);
    const message = cleanMessage(body.text);
    if (!ctx || !message) return fail(400, "bad_request", "בקשה לא תקינה");
    const dailyExtracts = envInt("GO_USER_DAILY_EXTRACTS", 150);
    if (used.extracts >= dailyExtracts) {
      return fail(429, "quota", "הגעת למכסת העיבודים היומית. ההודעה נשמרה, ואפשר למלא את הפרטים בטופס.", 3600);
    }
    try {
      const c = await complete(cfg, INTAKE_SYSTEM_PROMPT, buildIntakeMessage(ctx, message), intakeSchema(ctx));
      const parsed = parseModelJson(c.content);
      if (parsed === null) {
        await log({
          kind: "extract", model: cfg.llmModel, status: "error", error_code: "unparseable",
          prompt_tokens: c.usage.prompt, completion_tokens: c.usage.completion, total_tokens: c.usage.total, rate: c.rate,
        });
        return fail(502, "provider", "התשובה מה-AI לא הייתה תקינה. ההודעה נשמרה.");
      }
      const result = validateIntake(parsed, ctx);
      await log({
        kind: "extract", model: cfg.llmModel, status: "ok", structured: c.structured,
        prompt_tokens: c.usage.prompt, completion_tokens: c.usage.completion, total_tokens: c.usage.total, rate: c.rate,
      });
      return json({ result });
    } catch (err) {
      return providerFailure("extract", cfg.llmModel, err);
    }
  }

  return fail(400, "bad_request", "פעולה לא מוכרת");
});
