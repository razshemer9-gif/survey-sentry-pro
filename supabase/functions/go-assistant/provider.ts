// The AI provider, behind two calls: transcribe and complete. Groq today;
// another OpenAI-compatible provider is a matter of the three settings below
// (GO_AI_BASE_URL, GO_STT_MODEL, GO_LLM_MODEL) and the key — index.ts does
// not know which one it is talking to.

import { WHISPER_PROMPT, WhisperSegment } from "./logic.ts";

export interface ProviderConfig {
  baseUrl: string;
  apiKey: string;
  sttModel: string;
  llmModel: string;
}

export function providerConfig(): ProviderConfig | null {
  const apiKey = Deno.env.get("GROQ_API_KEY") ?? Deno.env.get("GO_AI_API_KEY") ?? "";
  if (!apiKey) return null;
  return {
    baseUrl: (Deno.env.get("GO_AI_BASE_URL") ?? "https://api.groq.com/openai/v1").replace(/\/+$/, ""),
    apiKey,
    sttModel: Deno.env.get("GO_STT_MODEL") ?? "whisper-large-v3",
    llmModel: Deno.env.get("GO_LLM_MODEL") ?? "openai/gpt-oss-120b",
  };
}

/** What the provider said about its limits, from the response headers. */
export interface RateInfo {
  remainingRequests: number | null;
  remainingTokens: number | null;
  limitRequests: number | null;
  limitTokens: number | null;
  retryAfter: number | null;
}

export class ProviderError extends Error {
  constructor(
    public status: number,
    public code: "rate_limited" | "bad_request" | "provider" | "timeout",
    message: string,
    public rate: RateInfo,
  ) {
    super(message);
  }
}

function num(h: Headers, name: string): number | null {
  const v = h.get(name);
  if (v === null) return null;
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

export function rateInfo(h: Headers): RateInfo {
  return {
    remainingRequests: num(h, "x-ratelimit-remaining-requests"),
    remainingTokens: num(h, "x-ratelimit-remaining-tokens"),
    limitRequests: num(h, "x-ratelimit-limit-requests"),
    limitTokens: num(h, "x-ratelimit-limit-tokens"),
    retryAfter: num(h, "retry-after"),
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One request, with one quiet retry for a server-side hiccup (5xx or a
 * dropped connection). A 429 is never retried here: the phone decides when to
 * try again, so a busy minute does not turn into a burst of requests.
 */
async function send(url: string, init: RequestInit, timeoutMs: number): Promise<{ res: Response; rate: RateInfo }> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: ac.signal });
      clearTimeout(timer);
      const rate = rateInfo(res.headers);
      if (res.status >= 500 && attempt === 0) {
        await res.body?.cancel();
        await sleep(800);
        continue;
      }
      return { res, rate };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt === 0) {
        await sleep(800);
        continue;
      }
    }
  }
  const aborted = lastErr instanceof DOMException && lastErr.name === "AbortError";
  throw new ProviderError(504, aborted ? "timeout" : "provider", String(lastErr), {
    remainingRequests: null, remainingTokens: null, limitRequests: null, limitTokens: null, retryAfter: null,
  });
}

async function failure(res: Response, rate: RateInfo): Promise<ProviderError> {
  let detail = "";
  try {
    const body = await res.json();
    detail = body?.error?.message ?? JSON.stringify(body).slice(0, 300);
  } catch {
    detail = res.statusText;
  }
  if (res.status === 429) return new ProviderError(429, "rate_limited", detail, rate);
  if (res.status === 400 || res.status === 413 || res.status === 422) return new ProviderError(res.status, "bad_request", detail, rate);
  return new ProviderError(502, "provider", `${res.status}: ${detail}`, rate);
}

export interface Transcription {
  text: string;
  segments?: WhisperSegment[];
  duration: number | null;
  rate: RateInfo;
}

export async function transcribe(cfg: ProviderConfig, audio: Blob, filename: string): Promise<Transcription> {
  const form = new FormData();
  form.append("file", audio, filename);
  form.append("model", cfg.sttModel);
  form.append("language", "he");
  form.append("temperature", "0");
  form.append("response_format", "verbose_json");
  form.append("prompt", WHISPER_PROMPT);
  const { res, rate } = await send(`${cfg.baseUrl}/audio/transcriptions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.apiKey}` },
    body: form,
  }, 90_000);
  if (!res.ok) throw await failure(res, rate);
  const body = await res.json();
  return {
    text: typeof body.text === "string" ? body.text : "",
    segments: Array.isArray(body.segments) ? body.segments : undefined,
    duration: typeof body.duration === "number" ? body.duration : null,
    rate,
  };
}

export interface Completion {
  content: string;
  usage: { prompt: number; completion: number; total: number };
  rate: RateInfo;
  structured: boolean;
}

/**
 * The model's answer as JSON text. Strict structured output first — the
 * answer cannot leave the schema — and, if the provider refuses that request,
 * plain JSON mode with the same checks applied afterwards.
 */
export async function complete(
  cfg: ProviderConfig,
  system: string,
  user: string,
  schema: Record<string, unknown>,
): Promise<Completion> {
  const base = {
    model: cfg.llmModel,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    temperature: 0.1,
    max_completion_tokens: 2500,
  };
  const attempts: Record<string, unknown>[] = [
    {
      ...base,
      reasoning_effort: "low",
      include_reasoning: false,
      response_format: { type: "json_schema", json_schema: { name: "go_result", strict: true, schema } },
    },
    {
      ...base,
      messages: [
        { role: "system", content: `${system}\n\nAnswer with one JSON object only, matching this JSON schema:\n${JSON.stringify(schema)}` },
        { role: "user", content: user },
      ],
      response_format: { type: "json_object" },
    },
  ];

  let last: ProviderError | null = null;
  for (let i = 0; i < attempts.length; i++) {
    const { res, rate } = await send(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(attempts[i]),
    }, 60_000);
    if (!res.ok) {
      last = await failure(res, rate);
      // Only a refused request shape is worth asking again differently.
      if (last.code === "bad_request" && i < attempts.length - 1) continue;
      throw last;
    }
    const body = await res.json();
    const u = body?.usage ?? {};
    return {
      content: body?.choices?.[0]?.message?.content ?? "",
      usage: {
        prompt: Number(u.prompt_tokens) || 0,
        completion: Number(u.completion_tokens) || 0,
        total: Number(u.total_tokens) || 0,
      },
      rate,
      structured: i === 0,
    };
  }
  throw last ?? new ProviderError(502, "provider", "no answer", rateInfo(new Headers()));
}
