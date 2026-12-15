import { useEffect, useRef, useState } from "react";
import { AlertTriangle, AudioLines, Check, CloudOff, Loader2, Mic, RotateCcw, SkipForward, Square, Undo2, X } from "lucide-react";
import type { SurveyReport } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useGo, type GoPhase } from "@/hooks/use-go";
import { goStatus } from "@/lib/go/api";
import { goSupported } from "@/lib/go/context";
import { canRecord } from "@/lib/go/recorder";
import { canSpeak } from "@/lib/voice/speech";
import { VoiceAssistant } from "@/components/VoiceAssistant";

interface Props {
  report: SurveyReport;
  /** The editor's own change function, so what GO writes is saved like anything typed. */
  editReport: (fn: (r: SurveyReport) => SurveyReport) => void;
  /** The findings GO has just written, so the editor can bring them on screen. */
  onFindings?: (ids: string[]) => void;
}

/** Asked once per session: whether the server side is set up. Null: could not ask (offline). */
let statusCache: Promise<boolean | null> | null = null;
function serverReady(): Promise<boolean | null> {
  if (!statusCache) {
    statusCache = goStatus().then((s) => {
      if (s === null) statusCache = null;
      return s ? s.configured : null;
    });
  }
  return statusCache;
}

/** How long a "written" line stays up once GO has stopped. */
const NOTE_MS = 8000;

/**
 * GO: tap, and she reads out what the report still needs, heading by
 * heading; answer in your own words and it is written in while the report
 * stays on screen. The button blinks while GO is on; a tap stops it. The
 * strip at the bottom shows what she is asking, what was just written (with
 * a way back), and a button to pass over a question.
 *
 * Where the AI cannot run (no recording in this browser, not set up on the
 * server), the tap starts the older guided questions instead.
 */
export function GoAssistant({ report, editReport, onFindings }: Props) {
  const go = useGo(report, editReport, onFindings);
  const guidedStart = useRef<(() => void) | null>(null);
  const [ready, setReady] = useState<boolean | null>(null);
  const [now, setNow] = useState(Date.now());
  const { mode, phase, question, pending, note, level, speaking, startedAt } = go.state;
  const on = mode !== "idle";

  useEffect(() => {
    void serverReady().then(setReady);
  }, []);

  // A clock for the timer and for letting the strip go quiet.
  useEffect(() => {
    if (!on && !note && !pending) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [on, note, pending]);

  if (!goSupported(report.surveyType)) return null;

  function onTap() {
    if (on) {
      void go.stop();
      return;
    }
    if (!canRecord() || !canSpeak() || ready === false) {
      guidedStart.current?.();
      return;
    }
    go.start();
  }

  const working = pending > 0 || phase === "working";
  const noteAlive = !!note && (on || working || note.kind !== "done" || now - note.at < NOTE_MS);
  const showStrip = on || working || noteAlive;
  const secs = on ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
  const headline = mode === "guided" && question
    ? question
    : mode === "free"
    ? (speaking ? "שומע…" : "מקשיב — דבר חופשי")
    : noteAlive ? note!.text : working ? "ממלא את הדוח…" : "";

  return (
    <>
      <VoiceAssistant report={report} editReport={editReport} startRef={guidedStart} />

      <button
        type="button"
        onClick={onTap}
        className={cn(
          "toolbar-action toolbar-go relative flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 font-extrabold tracking-wide transition-colors active:scale-95",
          on && "go-listening",
        )}
        aria-label={on ? "GO פעיל — הקש לעצירה" : "GO — מילוי הדוח בדיבור"}
        aria-pressed={on}
      >
        {on && phase === "listening" && (
          <span
            className="pointer-events-none absolute inset-0 rounded-full bg-white/25 transition-transform duration-100"
            style={{ transform: `scale(${1 + (speaking ? Math.min(0.35, level * 0.6) : 0.04)})` }}
            aria-hidden
          />
        )}
        {on ? (
          <Square className="relative h-4 w-4 fill-current" />
        ) : working ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : (
          <AudioLines className="h-5 w-5" />
        )}
        <span className="relative text-[15px] leading-none" dir="ltr">GO</span>
      </button>

      {showStrip && (
        <div
          dir="rtl"
          role="status"
          aria-live="polite"
          className="fixed inset-x-3 z-50 mx-auto max-w-lg rounded-2xl px-3 py-2.5 text-white shadow-elev backdrop-blur"
          style={{ bottom: "calc(env(safe-area-inset-bottom) + 84px)", background: "hsl(222 47% 10% / 0.95)" }}
        >
          <div className="flex items-center gap-2.5">
            <PhaseIcon on={on} phase={phase} speaking={speaking} working={working} kind={!on && noteAlive ? note!.kind : undefined} />
            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  "text-[15px] font-bold leading-snug",
                  mode === "guided" ? "line-clamp-2" : "truncate",
                  !on && noteAlive && note!.kind === "error" && "text-red-200",
                  !on && noteAlive && note!.kind === "waiting" && "text-amber-200",
                )}
                style={{ unicodeBidi: "plaintext" }}
              >
                {headline}
              </p>
              {on && (
                <p className="text-[11px] text-white/50">
                  {phaseLabel(phase, mode)}
                  {" · "}
                  <span dir="ltr" className="tabular-nums">{fmt(secs)}</span>
                </p>
              )}
            </div>
            {mode === "guided" && (
              <button
                type="button"
                onClick={go.skip}
                className="flex shrink-0 items-center gap-1 rounded-xl bg-white/10 px-2.5 py-1.5 text-xs font-bold hover:bg-white/15"
              >
                <SkipForward className="h-3.5 w-3.5" /> דלג
              </button>
            )}
            {!on && noteAlive && (note!.kind === "waiting" || note!.kind === "error") && (
              <button
                type="button"
                onClick={go.retry}
                className="flex shrink-0 items-center gap-1 rounded-xl bg-white/10 px-2.5 py-1.5 text-xs font-bold hover:bg-white/15"
              >
                <RotateCcw className="h-3.5 w-3.5" /> שוב
              </button>
            )}
            {on ? (
              <button
                type="button"
                onClick={() => void go.stop()}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-red-500 active:bg-red-600"
                aria-label="עצור"
              >
                <Square className="h-4 w-4 fill-current" />
              </button>
            ) : (
              !working && (
                <button type="button" onClick={go.dismiss} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/60 hover:bg-white/10" aria-label="סגור">
                  <X className="h-4 w-4" />
                </button>
              )
            )}
          </div>

          {/* What was just written, while GO goes on: with a way back. */}
          {on && noteAlive && note!.kind === "done" && (
            <div className="mt-2 flex items-center gap-2 border-t border-white/10 pt-2">
              <Check className="h-4 w-4 shrink-0 text-emerald-300" />
              <p className="min-w-0 flex-1 truncate text-xs text-white/75" style={{ unicodeBidi: "plaintext" }}>{note!.text}</p>
              {note!.undo && (
                <button type="button" onClick={note!.undo} className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-white/80 hover:bg-white/10">
                  <Undo2 className="h-3.5 w-3.5" /> בטל
                </button>
              )}
            </div>
          )}
          {!on && noteAlive && note!.kind === "done" && note!.undo && (
            <button type="button" onClick={note!.undo} className="mt-1.5 flex items-center gap-1 text-xs font-bold text-white/70 hover:text-white">
              <Undo2 className="h-3.5 w-3.5" /> בטל את מה שנכתב אחרון
            </button>
          )}
        </div>
      )}
    </>
  );
}

function phaseLabel(phase: GoPhase, mode: string): string {
  if (mode === "free") return "מקשיב בלי שאלות";
  if (phase === "speaking") return "מדברת";
  if (phase === "listening") return "מקשיב — ענה במילים שלך";
  if (phase === "working") return "רושם בדוח";
  return "";
}

function PhaseIcon({ on, phase, speaking, working, kind }: {
  on: boolean; phase: GoPhase; speaking: boolean; working: boolean; kind?: string;
}) {
  if (!on) {
    if (kind === "error") return <AlertTriangle className="h-5 w-5 shrink-0 text-red-300" />;
    if (kind === "waiting") return <CloudOff className="h-5 w-5 shrink-0 text-amber-300" />;
    if (working) return <Loader2 className="h-5 w-5 shrink-0 animate-spin text-sky-300" />;
    return <Check className="h-5 w-5 shrink-0 text-emerald-300" />;
  }
  if (phase === "speaking") return <AudioLines className="h-5 w-5 shrink-0 animate-pulse text-emerald-300" />;
  if (phase === "working") return <Loader2 className="h-5 w-5 shrink-0 animate-spin text-sky-300" />;
  return (
    <span className="relative grid h-5 w-5 shrink-0 place-items-center">
      <span className={cn("absolute inset-0 rounded-full bg-red-500/50", speaking && "animate-ping")} />
      <Mic className="relative h-3.5 w-3.5 text-red-300" />
    </span>
  );
}

function fmt(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
