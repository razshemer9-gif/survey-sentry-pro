import { useEffect, useState } from "react";
import picture from "./gag.png";
import sound from "./gag.mp3";

/**
 * A one-time joke for one account (owner, 14.12.2026). Loaded only through
 * ./gate, which decides who and until when. Safe to delete with the folder.
 *
 * The picture fills the screen with sound for six seconds, then the verdict.
 *
 * The sound is a recording the owner supplied, cut to the six seconds and
 * made louder, played by an <audio> element and not through Web Audio: on an
 * iPhone, Web Audio is silenced by the ringer switch and an <audio> element
 * is not. A browser will not start sound before the person has touched the
 * page, so when it refuses, the first touch starts both the sound and the six
 * seconds. The touch is taken on release (pointerup, touchend, click) —
 * Safari does not count the press itself as a touch that may start sound.
 * With no touch at all the count starts by itself.
 */

const SHOW_MS = 6000;
const WAIT_FOR_TOUCH_MS = 8000;

export default function OneTimeGag({ seenKey }: { seenKey: string }) {
  const [phase, setPhase] = useState<"picture" | "verdict" | "gone">("picture");

  useEffect(() => {
    // Once means once: spent the moment it is shown, not when it ends.
    try { localStorage.setItem(seenKey, "1"); } catch { /* shown anyway */ }

    let over = false;
    let counting = false;
    let endTimer: number | undefined;
    let giveUp: number | undefined;
    const audio = new Audio(sound);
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

    // Allowed without a touch on some devices (an installed app, a desktop).
    audio.play().then(begin, () => {
      if (over) return;
      for (const e of RELEASES) window.addEventListener(e, onTouch, true);
      giveUp = window.setTimeout(begin, WAIT_FOR_TOUCH_MS);
    });

    return () => {
      over = true;
      for (const e of RELEASES) window.removeEventListener(e, onTouch, true);
      window.clearTimeout(giveUp);
      window.clearTimeout(endTimer);
      audio.pause();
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
