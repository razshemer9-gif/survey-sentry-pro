// The microphone, recorded — not the browser's speech recognition. A
// recording works in Safari and in the app opened from the home screen alike
// (where speech recognition is refused), and is written to the phone every
// few seconds while it is being made, so a crash or a call mid-sentence
// keeps what was said up to then.

export const MAX_RECORDING_S = 180;
const SLICE_MS = 3000;

export function canRecord(): boolean {
  return typeof window !== "undefined"
    && typeof MediaRecorder !== "undefined"
    && !!navigator.mediaDevices?.getUserMedia;
}

/** Safari records AAC in MP4; Chrome and Firefox record Opus in WebM. */
export function pickMime(isSupported: (t: string) => boolean = (t) => MediaRecorder.isTypeSupported(t)): string {
  for (const t of ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]) {
    try {
      if (isSupported(t)) return t;
    } catch {
      // isTypeSupported itself missing
    }
  }
  return "";
}

export interface RecordingHandle {
  mime: string;
  /** Stops and resolves once the last piece has been handed over. */
  stop(): Promise<{ durationSec: number }>;
  /** Stops without keeping anything. */
  cancel(): void;
}

export interface RecordingOptions {
  onChunk(seq: number, data: ArrayBuffer): Promise<void> | void;
  /** 0..1, a few times a second — enough to show that it hears. */
  onLevel?(level: number): void;
  /** The recording stopped by itself: the time limit, or the microphone was taken (a call). */
  onAutoStop?(reason: "limit" | "interrupted"): void;
}

export class MicError extends Error {
  constructor(public code: "denied" | "unavailable" | "unsupported", message: string) {
    super(message);
  }
}

export async function startRecording(opts: RecordingOptions): Promise<RecordingHandle> {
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
  const recorder = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 48_000 });
  const startedAt = Date.now();
  let seq = 0;
  let writes: Promise<unknown> = Promise.resolve();
  let finished = false;

  recorder.ondataavailable = (e) => {
    if (!e.data || e.data.size === 0) return;
    const n = seq++;
    // In order, one after another: the pieces only make a file in sequence.
    writes = writes.then(async () => opts.onChunk(n, await e.data.arrayBuffer())).catch((err) => {
      console.error("[go] could not keep a piece of the recording", err);
    });
  };

  // How loud — for the ring on screen. Optional: any failure here is silent.
  let levelTimer: ReturnType<typeof setInterval> | undefined;
  let audioCtx: AudioContext | undefined;
  if (opts.onLevel) {
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        audioCtx = new Ctx();
        // iOS starts it suspended when it is not created inside the tap itself.
        void audioCtx.resume().catch(() => {});
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 512;
        audioCtx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Uint8Array(analyser.fftSize);
        levelTimer = setInterval(() => {
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (const v of buf) sum += (v - 128) * (v - 128);
          opts.onLevel!(Math.min(1, Math.sqrt(sum / buf.length) / 40));
        }, 120);
      }
    } catch {
      // no meter, still a recording
    }
  }

  const release = () => {
    if (levelTimer) clearInterval(levelTimer);
    audioCtx?.close().catch(() => {});
    stream.getTracks().forEach((t) => t.stop());
  };

  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  const stop = async () => {
    if (!finished) {
      finished = true;
      clearTimeout(limitTimer);
      if (recorder.state !== "inactive") {
        try {
          recorder.requestData();
        } catch {
          // not recording any more
        }
        recorder.stop();
        await stopped;
      }
      release();
    }
    await writes;
    return { durationSec: Math.round((Date.now() - startedAt) / 1000) };
  };

  const limitTimer = setTimeout(() => {
    opts.onAutoStop?.("limit");
  }, MAX_RECORDING_S * 1000);

  stream.getAudioTracks().forEach((t) => {
    t.onended = () => {
      if (!finished) opts.onAutoStop?.("interrupted");
    };
  });

  recorder.start(SLICE_MS);

  return {
    mime: recorder.mimeType || mime,
    stop,
    cancel: () => {
      finished = true;
      clearTimeout(limitTimer);
      recorder.ondataavailable = null;
      try {
        if (recorder.state !== "inactive") recorder.stop();
      } catch {
        // already stopped
      }
      release();
    },
  };
}
