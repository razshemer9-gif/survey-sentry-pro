// Run: deno test --allow-env supabase/functions/go-assistant/provider_test.ts
import { complete, transcribe, ProviderError } from "./provider.ts";
const cfg = { baseUrl: "https://x.test/v1", apiKey: "k", sttModel: "whisper-large-v3", llmModel: "openai/gpt-oss-120b" };
function mock(responses: (() => Response)[]) {
  const calls: { url: string; body: BodyInit | null | undefined }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: init.body });
    const r = responses.shift();
    if (!r) throw new Error("no more");
    return r();
  }) as typeof fetch;
  return calls;
}
const ok = (body: unknown, headers: Record<string, string> = {}) => () => new Response(JSON.stringify(body), { status: 200, headers });
const err = (status: number, headers: Record<string, string> = {}) => () => new Response(JSON.stringify({ error: { message: "x" } }), { status, headers });
const assert = (c: boolean, m: string) => { if (!c) throw new Error(m); };

Deno.test("strict first, JSON mode if refused", async () => {
  const calls = mock([err(400), ok({ choices: [{ message: { content: '{"findings":[]}' } }], usage: { total_tokens: 9 } }, { "x-ratelimit-remaining-requests": "998" })]);
  const c = await complete(cfg, "s", "u", { type: "object" });
  assert(calls.length === 2, "two calls");
  assert(JSON.parse(calls[0].body as string).response_format.type === "json_schema", "strict first");
  assert(JSON.parse(calls[0].body as string).response_format.json_schema.strict === true, "strict true");
  assert(JSON.parse(calls[1].body as string).response_format.type === "json_object", "json mode second");
  assert(!c.structured && c.usage.total === 9 && c.rate.remainingRequests === 998, "result");
});
Deno.test("429 is not retried and carries retry-after", async () => {
  const calls = mock([err(429, { "retry-after": "17" })]);
  try { await complete(cfg, "s", "u", {}); throw new Error("should throw"); }
  catch (e) { assert(e instanceof ProviderError && e.code === "rate_limited" && e.rate.retryAfter === 17, "429 " + e); }
  assert(calls.length === 1, "one call");
});
Deno.test("5xx retried once", async () => {
  const calls = mock([err(503), ok({ choices: [{ message: { content: "{}" } }] })]);
  const c = await complete(cfg, "s", "u", {});
  assert(calls.length === 2 && c.structured, "retried");
});
Deno.test("transcribe sends Hebrew, verbose, model", async () => {
  const calls = mock([ok({ text: "שלום", segments: [{ text: "שלום", no_speech_prob: 0.01 }], duration: 3.2 })]);
  const t = await transcribe(cfg, new Blob(["a"], { type: "audio/mp4" }), "go.m4a");
  const f = calls[0].body as FormData;
  assert(f.get("language") === "he" && f.get("response_format") === "verbose_json" && f.get("model") === "whisper-large-v3", "form");
  assert(calls[0].url.endsWith("/audio/transcriptions") && t.duration === 3.2, "url");
});
