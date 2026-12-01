import { useEffect, useRef, useState } from "react";
import { AlertTriangle, AudioLines, Check, CloudOff, Loader2, MessageCircleQuestion, RotateCcw, Square, Undo2, X } from "lucide-react";
import type { SurveyReport } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useGo } from "@/hooks/use-go";
import { goStatus } from "@/lib/go/api";
import { goSupported } from "@/lib/go/context";
import { canRecord } from "@/lib/go/recorder";
import { VoiceAssistant } from "@/components/VoiceAssistant";

interface Props {
  report: SurveyReport;
  /** The editor's own change function, so what GO writes is saved like anything typed. */
  editReport: (fn: (r: SurveyReport) => SurveyReport) => void;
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

/** How long a "written" line stays up once listening has stopped. */
const NOTE_MS = 8000;

/**
 * GO: tap, and talk. The report stays on screen and fills in while you
 * speak — each pause sends what was just said, and a moment later it is in
 * the report, the finding brought into view and marked. The button blinks
 * while it listens; a tap stops it. Anything written can be taken back from
 * the strip at the bottom, and edited in the report like anything typed.
 *
 * Where the AI cannot run (no recording in this browser, not set up on the
 * server), the tap starts the guided questions instead.
 */
export function GoAssistant({ report, editReport }: Props) {
  const go = useGo(report, editReport);
  const guidedStart = useRef<(() => void) | null>(null);
  const [ready, setReady] = useState<boolean | null>(null);
  const [now, setNow] = useState(Date.now());
  const { listening, pending, note, level, speaking, startedAt } = go.state;

  useEffect(() => {
    void serverReady().then(setReady);
  }, []);

  // A clock for the timer and for letting the strip go quiet.
  useEffect(() => {
    if (!listening && !note && !pending) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [listening, note, pending]);

  if (!goSupported(report.surveyType)) return null;

  function onTap() {
    if (listening) {
      void go.stop();
      return;
    }
    if (!canRecord() || ready === false) {
      guidedStart.current?.();
      return;
    }
    go.start();
  }

  const working = pending > 0;
  const noteAlive = !!note && (listening || working || note.kind !== "done" || now - note.at < NOTE_MS);
  const showStrip = listening || working || noteAlive;
  const secs = listening ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;

  return (
    <>
      <VoiceAssistant report={report} editReport={editReport} startRef={guidedStart} />

      <button
        type="button"
        onClick={onTap}
        className={cn(
          "toolbar-action relative flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 font-extrabold tracking-wide transition-colors active:scale-95",
          "toolbar-go", listening && "go-listening",
        )}
        aria-label={listening ? "GO מקשיב — הקש לעצירה" : "GO — מילוי הדוח בדיבור"}
        aria-pressed={listening}
      >
        {listening && (
          <span
            className="pointer-events-none absolute inset-0 rounded-full bg-white/25 transition-transform duration-100"
            style={{ transform: `scale(${1 + (speaking ? Math.min(0.35, level * 0.6) : 0.04)})` }}
            aria-hidden
          />
        )}
        {listening ? (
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
          className="fixed inset-x-3 z-50 mx-auto flex max-w-lg items-center gap-2.5 rounded-2xl px-3 py-2.5 text-white shadow-elev backdrop-blur"
          style={{ bottom: "calc(env(safe-area-inset-bottom) + 84px)", background: "hsl(222 47% 10% / 0.95)" }}
        >
          <StripIcon listening={listening} speaking={speaking} working={working} kind={noteAlive ? note!.kind : undefined} />
          <div className="min-w-0 flex-1">
            <p
              className={cn(
                "truncate text-[14px] font-semibold leading-snug",
                noteAlive && note!.kind === "question" && "text-amber-200",
                noteAlive && note!.kind === "error" && "text-red-200",
              )}
              style={{ unicodeBidi: "plaintext" }}
            >
              {noteAlive ? note!.text : working ? "ממלא את הדוח…" : speaking ? "שומע…" : "מקשיב — דבר חופשי"}
            </p>
            {listening && (
              <p className="text-[11px] text-white/50">
                <span dir="ltr" className="tabular-nums">{fmt(secs)}</span>
                {working ? ` · ממלא ${pending > 1 ? `${pending} קטעים` : "קטע"}…` : ""}
              </p>
            )}
          </div>
          {noteAlive && note!.undo && (
            <button
              type="button"
              onClick={note!.undo}
              className="flex shrink-0 items-center gap-1 rounded-xl bg-white/10 px-2.5 py-1.5 text-xs font-bold hover:bg-white/15"
            >
              <Undo2 className="h-3.5 w-3.5" /> בטל
            </button>
          )}
          {noteAlive && (note!.kind === "waiting" || note!.kind === "error") && !listening && (
            <button
              type="button"
              onClick={go.retry}
              className="flex shrink-0 items-center gap-1 rounded-xl bg-white/10 px-2.5 py-1.5 text-xs font-bold hover:bg-white/15"
            >
              <RotateCcw className="h-3.5 w-3.5" /> שוב
            </button>
          )}
          {listening ? (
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
      )}
    </>
  );
}

function StripIcon({ listening, speaking, working, kind }: { listening: boolean; speaking: boolean; working: boolean; kind?: string }) {
  if (kind === "question") return <MessageCircleQuestion className="h-5 w-5 shrink-0 text-amber-300" />;
  if (kind === "error") return <AlertTriangle className="h-5 w-5 shrink-0 text-red-300" />;
  if (kind === "waiting") return <CloudOff className="h-5 w-5 shrink-0 text-amber-300" />;
  if (working) return <Loader2 className="h-5 w-5 shrink-0 animate-spin text-sky-300" />;
  if (listening) {
    return (
      <span className="relative grid h-5 w-5 shrink-0 place-items-center">
        <span className={cn("absolute inset-0 rounded-full bg-red-500/50", speaking && "animate-ping")} />
        <span className="relative h-2.5 w-2.5 rounded-full bg-red-500" />
      </span>
    );
  }
  return <Check className="h-5 w-5 shrink-0 text-emerald-300" />;
}

function fmt(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
