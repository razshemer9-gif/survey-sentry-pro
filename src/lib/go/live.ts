// Live GO: one tap starts listening, and the report fills in while the
// consultant talks. The microphone runs for the whole session; the
// recording is cut at the speaker's own pauses into short pieces, and each
// piece — a complete audio file of its own — is written to the phone, then
// sent, transcribed, understood and written into the report while the next
// one is being spoken.
//
// Pieces are cut in silence (a pause of a second and a bit after some
// speech), so no word is split between two. A stretch with no speech at all
// is thrown away rather than sent: noise costs quota and makes Whisper
// imagine words.

import { MicError, canRecord, pickMime } from "./recorder";

// ── Where to cut ────────────────────────────────────────────────────────────

export const SEGMENT = {
  /** A pause this long after speech ends a piece. */
  pauseMs: 1300,
  /** At least this much speech before a pause counts. */
  minVoicedMs: 700,
  /** And at least this long a piece, so "אממ… המעקה" is not two. */
  minSegmentMs: 2500,
  /** A long monologue is cut at its next short breath… */
  softMaxMs: 40_000,
  softPauseMs: 500,
  /** …and in any case here. */
  hardMaxMs: 60_000,
  /** Silence this long with no speech is dropped and listening goes on. */
  idleDropMs: 30_000,
};

export type SegmentDecision = "cut" | "drop" | null;

/**
 * Hears whether someone is talking, from the loudness a few times a second.
 * The quiet of the place (a car, a street, an empty hall) is learnt as it
 * goes, so "speech" means louder than here, not louder than a fixed number.
 */
export type SegmentConfig = typeof SEGMENT;

export class Segmenter {
  private cfg: SegmentConfig;
  private floor = 0.03;
  /** The first moments set the place's own quiet: a car, a street, a hall. */
  private calibrateUntil: number;
  private calibration: number[] = [];
  private segStart: number;
  private voicedMs = 0;
  private lastVoiceAt = 0;
  private lastAt: number;
  speaking = false;

  constructor(now: number, cfg: Partial<SegmentConfig> = {}) {
    this.cfg = { ...SEGMENT, ...cfg };
    this.segStart = now;
    this.lastAt = now;
    this.calibrateUntil = now + 600;
  }

  threshold(): number {
    return Math.max(0.07, this.floor * 2.2);
  }

  /** A new piece has begun. */
  reset(now: number) {
    this.segStart = now;
    this.lastAt = now;
    this.voicedMs = 0;
    this.lastVoiceAt = 0;
    this.speaking = false;
  }

  hasSpeech(): boolean {
    return this.voicedMs >= this.cfg.minVoicedMs;
  }

  feed(level: number, now: number): SegmentDecision {
    const dt = Math.max(0, Math.min(500, now - this.lastAt));
    this.lastAt = now;
    if (now <= this.calibrateUntil) {
      // A low share of what was heard, not the average: someone who starts
      // talking at once still has gaps between words. Capped, so a phone
      // started mid-sentence still hears the sentence.
      this.calibration.push(level);
      const sorted = [...this.calibration].sort((a, b) => a - b);
      this.floor = Math.min(0.15, sorted[Math.floor(sorted.length * 0.2)]);
      return null;
    }
    const voiced = level > this.threshold();
    if (voiced) {
      this.voicedMs += dt;
      this.lastVoiceAt = now;
    }
    // The floor follows the quiet quickly and the loud slowly: speech comes
    // and goes, so it barely moves it; a noise that stays, it learns.
    this.floor = Math.min(0.25, level < this.floor ? this.floor * 0.9 + level * 0.1 : this.floor * 0.995 + level * 0.005);
    this.speaking = voiced || (this.lastVoiceAt > 0 && now - this.lastVoiceAt < 400);

    const length = now - this.segStart;
    const quietFor = this.lastVoiceAt ? now - this.lastVoiceAt : length;
    const c = this.cfg;
    if (!this.hasSpeech()) {
      return length >= c.idleDropMs ? "drop" : null;
    }
    if (length >= c.hardMaxMs) return "cut";
    if (length >= c.minSegmentMs && quietFor >= c.pauseMs) return "cut";
    if (length >= c.softMaxMs && quietFor >= c.softPauseMs) return "cut";
    return null;
  }
}

// ── The microphone ──────────────────────────────────────────────────────────

export interface LiveOptions {
  /** One made inside a tap, for iOS; without it one is made here. */
  audioCtx?: AudioContext;
  /** A new piece is starting: returns the id it is stored under. */
  beginSegment(mime: string): Promise<string>;
  onChunk(id: string, seq: number, data: ArrayBuffer): Promise<void> | void;
  /** A piece is complete. `speech` false means it held only silence. */
  endSegment(id: string, info: { durationSec: number; speech: boolean }): void;
  onLevel?(level: number, speaking: boolean): void;
  /** The microphone was taken away (a call, another app). */
  onInterrupted?(): void;
}

export interface LiveHandle {
  mime: string;
  /** Ends the session; the piece being spoken is kept and sent. */
  stop(): Promise<void>;
}

/** Fallback when loudness cannot be read: fixed-length pieces. */
const BLIND_SEGMENT_MS = 20_000;

export async function startLive(opts: LiveOptions): Promise<LiveHandle> {
  if (!canRecord()) throw new MicError("unsupported", "הדפדפן הזה לא תומך בהקלטה. באייפון עדכן את iOS ונסה שוב.");

  // Created before the first await, so it starts inside the tap (iOS).
  const ownCtx = !opts.audioCtx;
  let audioCtx: AudioContext | undefined = opts.audioCtx;
  if (!audioCtx) {
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      audioCtx = Ctx ? new Ctx() : undefined;
    } catch {
      audioCtx = undefined;
    }
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
  } catch (err) {
    if (ownCtx) audioCtx?.close().catch(() => {});
    const name = err instanceof DOMException ? err.name : "";
    if (name === "NotAllowedError" || name === "SecurityError") {
      throw new MicError("denied", "אין הרשאה למיקרופון. באייפון: הגדרות > ספארי > מיקרופון > לאפשר, ואז לנסות שוב.");
    }
    throw new MicError("unavailable", "המיקרופון לא זמין כרגע (אולי בשימוש באפליקציה אחרת).");
  }

  const mime = pickMime();
  let analyser: AnalyserNode | undefined;
  if (audioCtx) {
    try {
      void audioCtx.resume().catch(() => {});
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      audioCtx.createMediaStreamSource(stream).connect(analyser);
    } catch {
      analyser = undefined;
    }
  }

  interface Piece {
    id: string;
    recorder: MediaRecorder;
    startedAt: number;
    seq: number;
    writes: Promise<unknown>;
    stopped: Promise<void>;
  }

  const segmenter = new Segmenter(Date.now());
  let current: Piece | null = null;
  let ending = false;
  let finished = false;

  async function begin(): Promise<void> {
    const id = await opts.beginSegment(mime);
    const recorder = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 48_000 });
    const piece: Piece = {
      id, recorder, startedAt: Date.now(), seq: 0, writes: Promise.resolve(),
      stopped: new Promise<void>((resolve) => { recorder.onstop = () => resolve(); }),
    };
    recorder.ondataavailable = (e) => {
      if (!e.data || e.data.size === 0) return;
      const n = piece.seq++;
      // In order: the pieces of a file only make a file in sequence.
      piece.writes = piece.writes
        .then(async () => opts.onChunk(id, n, await e.data.arrayBuffer()))
        .catch((err) => console.error("[go] could not keep a piece of the recording", err));
    };
    recorder.start(2000);
    current = piece;
    segmenter.reset(piece.startedAt);
  }

  async function end(speech: boolean, next: boolean): Promise<void> {
    const piece = current;
    if (!piece || ending) return;
    ending = true;
    current = null;
    try {
      if (piece.recorder.state !== "inactive") piece.recorder.stop();
      // The next piece starts at once — this one ended in a pause — while
      // the last of this one is still being written.
      const starting = next && !finished ? begin() : Promise.resolve();
      await piece.stopped;
      await piece.writes;
      opts.endSegment(piece.id, { durationSec: Math.round((Date.now() - piece.startedAt) / 1000), speech });
      await starting;
    } finally {
      ending = false;
    }
  }

  const buf = analyser ? new Uint8Array(analyser.fftSize) : null;
  const tick = setInterval(() => {
    if (!current || ending) return;
    const now = Date.now();
    if (!analyser || !buf) {
      if (now - current.startedAt >= BLIND_SEGMENT_MS) void end(true, true);
      return;
    }
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += (v - 128) * (v - 128);
    const level = Math.min(1, Math.sqrt(sum / buf.length) / 40);
    const decision = segmenter.feed(level, now);
    opts.onLevel?.(level, segmenter.speaking);
    if (decision === "cut") void end(true, true);
    else if (decision === "drop") void end(false, true);
  }, 100);

  const release = () => {
    clearInterval(tick);
    audioCtx?.close().catch(() => {});  // a context handed in is not needed after this either
    stream.getTracks().forEach((t) => t.stop());
  };

  stream.getAudioTracks().forEach((t) => {
    t.onended = () => {
      if (!finished) opts.onInterrupted?.();
    };
  });

  await begin();

  return {
    mime,
    stop: async () => {
      if (finished) return;
      finished = true;
      clearInterval(tick);
      // Without a loudness meter every piece is assumed to hold speech.
      const speech = analyser ? segmenter.hasSpeech() : true;
      while (ending) await new Promise((r) => setTimeout(r, 30));
      await end(speech, false);
      release();
    },
  };
}

// ── One answer ──────────────────────────────────────────────────────────────

/**
 * An answer to one question: wait for speech, take it until the speaker
 * pauses, and let go of the microphone. Guided GO opens the microphone only
 * while it listens — on an iPhone, sound played while the microphone is open
 * comes out of the earpiece, too quietly to hear her questions.
 */
export const ANSWER: Partial<SegmentConfig> = {
  pauseMs: 1700,
  minSegmentMs: 1200,
  minVoicedMs: 400,
  /** Nothing said for this long: no answer. */
  idleDropMs: 9000,
};

export interface AnswerOptions {
  /** Created inside the GO tap, so it runs on iOS. Optional: without it, a fixed-length listen. */
  audioCtx?: AudioContext;
  beginSegment(mime: string): Promise<string>;
  onChunk(id: string, seq: number, data: ArrayBuffer): Promise<void> | void;
  onLevel?(level: number, speaking: boolean): void;
  /** Ends the listen now; what was said so far is kept. */
  signal?: AbortSignal;
  /** Longer patience, after "רגע". */
  idleMs?: number;
}

export interface Answer {
  id: string;
  durationSec: number;
  /** False when nothing was said. */
  speech: boolean;
  /** Ended from outside (skip, stop). */
  aborted: boolean;
}

export async function listenOnce(opts: AnswerOptions): Promise<Answer> {
  if (!canRecord()) throw new MicError("unsupported", "הדפדפן הזה לא תומך בהקלטה. באייפון עדכן את iOS ונסה שוב.");
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "NotAllowedError" || name === "SecurityError") {
      throw new MicError("denied", "אין הרשאה למיקרופון. באייפון: הגדרות > ספארי > מיקרופון > לאפשר, ואז לנסות שוב.");
    }
    throw new MicError("unavailable", "המיקרופון לא זמין כרגע (אולי בשימוש באפליקציה אחרת).");
  }

  const mime = pickMime();
  let source: MediaStreamAudioSourceNode | undefined;
  let analyser: AnalyserNode | undefined;
  try {
    if (opts.audioCtx) {
      void opts.audioCtx.resume().catch(() => {});
      analyser = opts.audioCtx.createAnalyser();
      analyser.fftSize = 512;
      source = opts.audioCtx.createMediaStreamSource(stream);
      source.connect(analyser);
    }
  } catch {
    analyser = undefined;
  }

  const id = await opts.beginSegment(mime);
  const recorder = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 48_000 });
  let seq = 0;
  let writes: Promise<unknown> = Promise.resolve();
  const stopped = new Promise<void>((resolve) => { recorder.onstop = () => resolve(); });
  recorder.ondataavailable = (e) => {
    if (!e.data || e.data.size === 0) return;
    const n = seq++;
    writes = writes
      .then(async () => opts.onChunk(id, n, await e.data.arrayBuffer()))
      .catch((err) => console.error("[go] could not keep a piece of the answer", err));
  };
  const startedAt = Date.now();
  recorder.start(1000);

  const segmenter = new Segmenter(startedAt, { ...ANSWER, ...(opts.idleMs ? { idleDropMs: opts.idleMs } : {}) });
  const buf = analyser ? new Uint8Array(analyser.fftSize) : null;

  const outcome = await new Promise<{ speech: boolean; aborted: boolean }>((resolve) => {
    let done = false;
    const finish = (r: { speech: boolean; aborted: boolean }) => {
      if (done) return;
      done = true;
      clearInterval(tick);
      opts.signal?.removeEventListener("abort", onAbort);
      resolve(r);
    };
    const onAbort = () => finish({ speech: analyser ? segmenter.hasSpeech() : true, aborted: true });
    opts.signal?.addEventListener("abort", onAbort);
    const tick = setInterval(() => {
      const now = Date.now();
      if (!analyser || !buf) {
        if (now - startedAt >= 12_000) finish({ speech: true, aborted: false });
        return;
      }
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += (v - 128) * (v - 128);
      const level = Math.min(1, Math.sqrt(sum / buf.length) / 40);
      const decision = segmenter.feed(level, now);
      opts.onLevel?.(level, segmenter.speaking);
      if (decision === "cut") finish({ speech: true, aborted: false });
      else if (decision === "drop") finish({ speech: false, aborted: false });
    }, 100);
    stream.getAudioTracks().forEach((t) => { t.onended = () => finish({ speech: segmenter.hasSpeech(), aborted: true }); });
    if (opts.signal?.aborted) onAbort();
  });

  try {
    if (recorder.state !== "inactive") recorder.stop();
    await stopped;
  } catch {
    // already stopped
  }
  await writes;
  try { source?.disconnect(); } catch { /* gone */ }
  stream.getTracks().forEach((t) => t.stop());
  return { id, durationSec: Math.round((Date.now() - startedAt) / 1000), ...outcome };
}
