import { useEffect, useState } from "react";
import picture from "./gag.png";

/**
 * A one-time joke for one account (owner, 14.12.2026). Loaded only through
 * ./gate, which decides who and until when. Safe to delete with the folder.
 *
 * The picture fills the screen with sound for six seconds, then the verdict.
 *
 * The sound is drawn ahead of time into a WAV and played by an <audio>
 * element, not live through Web Audio: on an iPhone, Web Audio is silenced by
 * the ringer switch and an <audio> element is not, and the first version was
 * heard by nobody because of it. A browser will not start sound before the
 * person has touched the page, so when it refuses, the first touch starts both
 * the sound and the six seconds. The touch is taken on release (pointerup,
 * touchend, click) — Safari does not count the press itself as a touch that
 * may start sound. With no touch at all the count starts by itself.
 */

const SHOW_MS = 6000;
const WAIT_FOR_TOUCH_MS = 8000;

/** Six seconds of synthesized moaning: a voiced source through "ah" formants. */
function drawSound(ctx: BaseAudioContext): void {
  const out = ctx.createDynamicsCompressor();
  const master = ctx.createGain();
  master.gain.value = 1.6;
  master.connect(out);
  out.connect(ctx.destination);

  const t0 = 0.02;
  const count = 7;
  const step = SHOW_MS / 1000 / count;

  for (let i = 0; i < count; i++) {
    const start = t0 + i * step;
    const len = step * 0.88;
    const rise = i / (count - 1); // each one higher and louder than the last
    const base = 210 + rise * 150 + (i % 2) * 25;

    const voice = ctx.createOscillator();
    voice.type = "sawtooth";
    voice.frequency.setValueAtTime(base * 0.85, start);
    voice.frequency.linearRampToValueAtTime(base * 1.3, start + len * 0.45);
    voice.frequency.linearRampToValueAtTime(base * 0.8, start + len);

    const vibrato = ctx.createOscillator();
    vibrato.frequency.value = 6;
    const depth = ctx.createGain();
    depth.gain.value = 9;
    vibrato.connect(depth);
    depth.connect(voice.frequency);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(0.5 + rise * 0.5, start + len * 0.3);
    env.gain.exponentialRampToValueAtTime(0.0001, start + len);

    // "ah" sliding toward "oh"
    const formants: [number, number, number][] = [[850, 600, 1], [1200, 900, 0.6], [2800, 2600, 0.25]];
    for (const [from, to, level] of formants) {
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.Q.value = 7;
      f.frequency.setValueAtTime(from, start);
      f.frequency.linearRampToValueAtTime(to, start + len);
      const g = ctx.createGain();
      g.gain.value = level;
      voice.connect(f);
      f.connect(g);
      g.connect(env);
    }

    // breath
    const noiseBuf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let n = 0; n < data.length; n++) data[n] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const breath = ctx.createBiquadFilter();
    breath.type = "bandpass";
    breath.frequency.value = 1800;
    breath.Q.value = 0.8;
    const breathGain = ctx.createGain();
    breathGain.gain.value = 0.12;
    noise.connect(breath);
    breath.connect(breathGain);
    breathGain.connect(env);

    env.connect(master);
    for (const n of [voice, vibrato, noise]) {
      n.start(start);
      n.stop(start + len + 0.05);
    }
  }

}

/** A mono AudioBuffer as a 16-bit WAV file. */
function toWav(buffer: AudioBuffer): Blob {
  const samples = buffer.getChannelData(0);
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, t: string) => { for (let i = 0; i < t.length; i++) view.setUint8(at + i, t.charCodeAt(i)); };
  text(0, "RIFF"); view.setUint32(4, 36 + samples.length * 2, true); text(8, "WAVE");
  text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, buffer.sampleRate, true); view.setUint32(28, buffer.sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, "data"); view.setUint32(40, samples.length * 2, true);
  // Brought up to full scale and pushed past it into a soft clip: it is
  // meant to be loud, and a phone speaker is small.
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  const scale = peak > 0 ? 0.98 / peak : 1;
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, Math.round(Math.tanh(samples[i] * scale * 3) * 32767), true);
  return new Blob([view], { type: "audio/wav" });
}

async function renderSoundUrl(): Promise<string | null> {
  try {
    const Offline = window.OfflineAudioContext
      ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    if (!Offline) return null;
    const rate = 44100;
    const ctx = new Offline(1, Math.ceil(rate * (SHOW_MS / 1000 + 0.2)), rate);
    drawSound(ctx);
    return URL.createObjectURL(toWav(await ctx.startRendering()));
  } catch {
    return null;
  }
}

export default function OneTimeGag({ seenKey }: { seenKey: string }) {
  const [phase, setPhase] = useState<"picture" | "verdict" | "gone">("picture");

  useEffect(() => {
    // Once means once: spent the moment it is shown, not when it ends.
    try { localStorage.setItem(seenKey, "1"); } catch { /* shown anyway */ }

    let over = false;
    let counting = false;
    let endTimer: number | undefined;
    let giveUp: number | undefined;
    let url: string | null = null;
    const audio = new Audio();
    audio.preload = "auto";
    audio.volume = 1;
    const RELEASES = ["pointerup", "touchend", "click", "keydown"] as const;

    const begin = () => {
      if (counting || over) return;
      counting = true;
      for (const e of RELEASES) window.removeEventListener(e, onTouch, true);
      endTimer = window.setTimeout(() => {
        audio.pause();
        setPhase("verdict");
      }, SHOW_MS);
    };

    // Inside the touch itself, with nothing awaited before play(): a browser
    // only lets sound start from within the handler.
    function onTouch() {
      if (counting || over) return;
      audio.play().then(begin, begin);
    }

    void renderSoundUrl().then((made) => {
      if (over) { if (made) URL.revokeObjectURL(made); return; }
      url = made;
      if (!made) return begin();
      audio.src = made;
      // Allowed without a touch on some devices (an installed app, a desktop).
      audio.play().then(begin, () => {
        for (const e of RELEASES) window.addEventListener(e, onTouch, true);
        giveUp = window.setTimeout(begin, WAIT_FOR_TOUCH_MS);
      });
    });

    return () => {
      over = true;
      for (const e of RELEASES) window.removeEventListener(e, onTouch, true);
      window.clearTimeout(giveUp);
      window.clearTimeout(endTimer);
      audio.pause();
      if (url) URL.revokeObjectURL(url);
    };
  }, [seenKey]);

  if (phase === "gone") return null;

  return (
    <div
      dir="rtl"
      style={{
        position: "fixed", inset: 0, zIndex: 2147483647, background: "#000",
        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      }}
    >
      {phase === "picture" ? (
        <img src={picture} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
      ) : (
        <>
          <div
            style={{
              color: "#fff", fontWeight: 900, textAlign: "center", lineHeight: 1.05,
              fontSize: "clamp(64px, 19vw, 260px)", padding: "0 4vw",
            }}
          >
            אין שום שינוי
          </div>
          <button
            type="button"
            onClick={() => setPhase("gone")}
            style={{
              marginTop: "6vh", padding: "14px 36px", fontSize: 20, fontWeight: 700,
              borderRadius: 12, border: "2px solid #fff", background: "transparent", color: "#fff",
            }}
          >
            סגור
          </button>
        </>
      )}
    </div>
  );
}
