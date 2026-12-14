import { useEffect, useRef, useState } from "react";
import picture from "./gag.png";
import { GAG_SEEN_KEY } from "./key";

/**
 * A one-time joke for one account (owner, 14.12.2026). Loaded only through
 * ./gate, which decides who and until when. Safe to delete with the folder.
 *
 * The picture fills the screen with sound for six seconds, then the verdict.
 * A browser will not start sound before the first touch, so when it refuses,
 * the first touch starts both the sound and the six seconds; with no touch at
 * all the count starts by itself after a short wait.
 */

const SHOW_MS = 6000;
const WAIT_FOR_TOUCH_MS = 8000;

/** Six seconds of synthesized moaning: a voiced source through "ah" formants. */
function startSound(ctx: AudioContext): () => void {
  const out = ctx.createDynamicsCompressor();
  const master = ctx.createGain();
  master.gain.value = 1.6;
  master.connect(out);
  out.connect(ctx.destination);

  const nodes: AudioScheduledSourceNode[] = [];
  const t0 = ctx.currentTime + 0.05;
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
      nodes.push(n);
    }
  }

  return () => {
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.value = 0;
    for (const n of nodes) { try { n.stop(); } catch { /* already ended */ } }
    void ctx.close();
  };
}

export default function OneTimeGag() {
  const [phase, setPhase] = useState<"picture" | "verdict" | "gone">("picture");
  const stopSound = useRef<(() => void) | null>(null);

  useEffect(() => {
    // Once means once: spent the moment it is shown, not when it ends.
    try { localStorage.setItem(GAG_SEEN_KEY, "1"); } catch { /* shown anyway */ }

    let counting = false;
    let endTimer: number | undefined;
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    const ctx = Ctx ? new Ctx() : null;

    const begin = (withSound: boolean) => {
      if (counting) return;
      counting = true;
      if (withSound && ctx) stopSound.current = startSound(ctx);
      endTimer = window.setTimeout(() => {
        stopSound.current?.();
        stopSound.current = null;
        setPhase("verdict");
      }, SHOW_MS);
    };

    const onTouch = () => {
      if (!ctx) return begin(false);
      void ctx.resume().then(() => begin(true), () => begin(false));
    };

    if (ctx?.state === "running") begin(true);
    else {
      window.addEventListener("pointerdown", onTouch, true);
      window.addEventListener("keydown", onTouch, true);
    }
    const giveUp = window.setTimeout(() => begin(ctx?.state === "running"), WAIT_FOR_TOUCH_MS);

    return () => {
      window.removeEventListener("pointerdown", onTouch, true);
      window.removeEventListener("keydown", onTouch, true);
      window.clearTimeout(giveUp);
      window.clearTimeout(endTimer);
      stopSound.current?.();
      if (!counting) void ctx?.close();
    };
  }, []);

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
