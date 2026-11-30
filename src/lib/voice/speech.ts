// The phone's own voice and ear: speechSynthesis to talk, SpeechRecognition
// to listen. Both are free and built into the browser, and both have quirks
// on iOS that this file absorbs:
//
// - Speech has to start inside a tap once; after that it may be started
//   from code. The GO button is that tap.
// - Listening may be refused outside a tap (and, from an icon on the home
//   screen, may not be available at all). A refusal comes back as "blocked",
//   and the assistant then asks for a tap on the screen before each answer.
// - The end of an utterance is not always reported, so listening finishes on
//   its own clock: a pause after speech, or a long silence before it.

import { mergeTranscriptSegments } from "./hebrew";
import { PhotoMeta, readJpegExif } from "./photo-visits";

// ── Talking ─────────────────────────────────────────────────────────────────

let voices: SpeechSynthesisVoice[] = [];

function loadVoices() {
  try {
    voices = window.speechSynthesis?.getVoices() ?? [];
  } catch {
    voices = [];
  }
}

if (typeof window !== "undefined" && "speechSynthesis" in window) {
  loadVoices();
  window.speechSynthesis.addEventListener?.("voiceschanged", loadVoices);
}

/**
 * A Hebrew woman's voice: Carmit on Apple devices, Google's Hebrew voice on
 * Android, Hila on Windows — the enhanced version where the phone has one.
 */
export function pickHebrewVoice(list: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const hebrew = list.filter((v) => /^(he|iw)([-_]|$)/i.test(v.lang));
  if (!hebrew.length) return null;
  const score = (v: SpeechSynthesisVoice) => {
    const n = v.name.toLowerCase();
    let s = 0;
    if (/carmit|כרמית|hila|הילה|female|woman/.test(n)) s += 5;
    if (/premium|enhanced|משופר|natural|neural/.test(n)) s += 3;
    if (/google/.test(n)) s += 2;
    if (/(^|[^e])male|asaf|אסף|avri|אברי/.test(n)) s -= 10;
    if (v.localService) s += 1;
    return s;
  };
  return [...hebrew].sort((a, b) => score(b) - score(a))[0];
}

export function canSpeak(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
}

/**
 * Says the text and resolves when she has finished. Must be called without
 * an await in front of it from the GO tap the first time, or iOS stays
 * silent.
 */
export function speak(text: string, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (!canSpeak() || signal?.aborted) return resolve();
    const synth = window.speechSynthesis;
    if (!voices.length) loadVoices();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "he-IL";
    const voice = pickHebrewVoice(voices);
    if (voice) u.voice = voice;
    u.rate = 1.02;
    u.pitch = 1.08;

    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startedAt = Date.now();
    const finish = () => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve();
    };
    const onAbort = () => {
      synth.cancel();
      finish();
    };
    u.onend = finish;
    u.onerror = finish;
    // Some engines never report the end. Past a generous estimate, wait only
    // while she is still audibly speaking, and never for ever.
    const check = () => {
      if (synth.speaking && Date.now() - startedAt < 45_000) timer = setTimeout(check, 400);
      else finish();
    };
    timer = setTimeout(check, 1500 + text.length * 90);
    signal?.addEventListener("abort", onAbort);
    synth.speak(u);
  });
}

/** Cuts her off mid-sentence — a button pressed while she talks. */
export function stopSpeaking() {
  try {
    window.speechSynthesis?.cancel();
  } catch {
    // nothing to stop
  }
}

// ── Listening ───────────────────────────────────────────────────────────────

interface RecognitionAlternative { transcript: string }
interface RecognitionResult { isFinal: boolean; length: number; [i: number]: RecognitionAlternative }
interface RecognitionEvent { resultIndex: number; results: { length: number; [i: number]: RecognitionResult } }
interface RecognitionErrorEvent { error: string; message?: string }

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  onaudiostart: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function canListen(): boolean {
  return recognitionCtor() !== null;
}

/** Opened from an icon on the home screen rather than in Safari. */
export function isStandaloneApp(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia?.("(display-mode: standalone)").matches === true;
}

export type ListenOutcome =
  | { kind: "speech"; text: string }
  | { kind: "silence" }
  /** Refused — on iOS usually because it was not started by a tap. */
  | { kind: "blocked" }
  | { kind: "unavailable"; message: string }
  | { kind: "cancelled" };

export interface ListenHandle {
  done: Promise<ListenOutcome>;
  /** Stop and throw away what was heard. */
  cancel(): void;
  /** Stop now and keep what was heard — "סיימתי". */
  finishNow(): void;
}

export interface ListenOptions {
  /** A sentence is coming (a description), so a pause is not yet the end. */
  long: boolean;
  onText?: (text: string) => void;
  onListening?: () => void;
}

const UNAVAILABLE: Record<string, string> = {
  "audio-capture": "המיקרופון לא זמין.",
  "network": "זיהוי הדיבור צריך חיבור לאינטרנט.",
  "language-not-supported": "זיהוי דיבור בעברית לא נתמך במכשיר הזה.",
};

export function listen(opts: ListenOptions): ListenHandle {
  const Ctor = recognitionCtor();
  if (!Ctor) {
    return {
      done: Promise.resolve({ kind: "unavailable", message: "זיהוי דיבור לא נתמך כאן." }),
      cancel: () => {},
      finishNow: () => {},
    };
  }

  const noSpeechMs = opts.long ? 10_000 : 8_000;
  const endSilenceMs = opts.long ? 2_600 : 1_700;
  const maxMs = opts.long ? 90_000 : 30_000;
  const startWatchdogMs = 5_000;
  const t0 = Date.now();

  let resolveDone!: (o: ListenOutcome) => void;
  const done = new Promise<ListenOutcome>((r) => { resolveDone = r; });
  let settled = false;
  let text = "";
  let lastChange = t0;
  let started = false;
  let restarts = 0;
  let rec: Recognition | null = null;

  const settle = (o: ListenOutcome) => {
    if (settled) return;
    settled = true;
    clearInterval(tick);
    const r = rec;
    rec = null;
    if (r) {
      r.onresult = r.onerror = r.onend = r.onstart = r.onaudiostart = null;
      try { r.abort(); } catch { /* already stopped */ }
    }
    resolveDone(o);
  };
  const heardOrSilence = (): ListenOutcome => (text ? { kind: "speech", text } : { kind: "silence" });

  const begin = () => {
    const r = new Ctor();
    rec = r;
    r.lang = "he-IL";
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;
    // Each recogniser reports its own pieces; earlier ones are kept in `base`.
    const base = text;
    r.onstart = r.onaudiostart = () => {
      if (!started) {
        started = true;
        opts.onListening?.();
      }
    };
    r.onresult = (e) => {
      started = true;
      const segments: string[] = [];
      for (let i = 0; i < e.results.length; i++) segments.push(e.results[i]?.[0]?.transcript ?? "");
      const now = mergeTranscriptSegments(segments);
      const next = base ? `${base} ${now}`.trim() : now;
      if (next !== text) {
        text = next;
        lastChange = Date.now();
        opts.onText?.(text);
      }
    };
    r.onerror = (e) => {
      if (settled) return;
      if (e.error === "not-allowed" || e.error === "service-not-allowed") return settle({ kind: "blocked" });
      if (UNAVAILABLE[e.error]) return settle(text ? { kind: "speech", text } : { kind: "unavailable", message: UNAVAILABLE[e.error] });
      if (e.error === "no-speech" || e.error === "aborted") return; // onend follows
    };
    r.onend = () => {
      if (settled || rec !== r) return;
      // Ended before a word was said and well before our own deadline: iOS
      // stops on a short pause. Start again, a few times, while there is time.
      if (!text && Date.now() - t0 < noSpeechMs - 1000 && restarts < 3) {
        restarts++;
        setTimeout(() => {
          if (settled) return;
          try { begin(); } catch { settle({ kind: "blocked" }); }
        }, 120);
        return;
      }
      settle(heardOrSilence());
    };
    r.start();
  };

  const tick = setInterval(() => {
    if (settled) return;
    const now = Date.now();
    if (!started && now - t0 > startWatchdogMs) return settle({ kind: "blocked" });
    if (text && now - lastChange > endSilenceMs) return settle({ kind: "speech", text });
    if (!text && now - t0 > noSpeechMs) return settle({ kind: "silence" });
    if (now - t0 > maxMs) return settle(heardOrSilence());
  }, 200);

  try {
    begin();
  } catch {
    settle({ kind: "blocked" });
  }

  return {
    done,
    cancel: () => settle({ kind: "cancelled" }),
    finishNow: () => settle(heardOrSilence()),
  };
}

// ── The rest ────────────────────────────────────────────────────────────────

/** Keeps the screen awake while she talks; returns the release. */
export async function keepScreenOn(): Promise<() => void> {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> } };
    const lock = await nav.wakeLock?.request("screen");
    return () => { lock?.release().catch(() => {}); };
  } catch {
    return () => {};
  }
}

/** When and where a picked photo was taken, from its EXIF block. */
export async function readPhotoMeta(file: File): Promise<PhotoMeta> {
  let meta: PhotoMeta = {};
  try {
    if (/jpe?g/i.test(file.type) || /\.jpe?g$/i.test(file.name)) {
      meta = readJpegExif(await file.slice(0, 256 * 1024).arrayBuffer());
    }
  } catch {
    meta = {};
  }
  // No EXIF time: the file's own date, unless it is just the moment of picking.
  if (meta.takenAt === undefined && file.lastModified && Math.abs(Date.now() - file.lastModified) > 120_000) {
    meta = { ...meta, takenAt: file.lastModified };
  }
  return meta;
}
