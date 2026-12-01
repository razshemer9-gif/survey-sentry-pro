import { MutableRefObject, useEffect, useRef, useState } from "react";
import { AudioLines, Check, Hand, Images, Loader2, Mic, SkipForward, Undo2, X } from "lucide-react";
import { v4 as uuid } from "uuid";
import { toast } from "sonner";
import type { SurveyReport } from "@/lib/types";
import { fileToCompressedDataUrl } from "@/lib/image";
import { cn } from "@/lib/utils";
import { ConversationIO, GREETING, Heard, PickedPhoto, runConversation } from "@/lib/voice/conversation";
import type { VoiceCommand } from "@/lib/voice/hebrew";
import { voiceScriptFor } from "@/lib/voice/script";
import {
  ListenHandle,
  canListen,
  canSpeak,
  isStandaloneApp,
  keepScreenOn,
  listen,
  readPhotoMeta,
  speak,
  stopSpeaking,
} from "@/lib/voice/speech";

type Phase = "speaking" | "listening" | "tap" | "photos" | "processing" | "finished";

interface Screen {
  phase: Phase;
  label: string;
  prompt: string;
  photo?: string;
  heard: string;
  /** The last answer as the phone wrote it — shown, so a misheard word is seen as one. */
  lastHeard?: string;
  log: { label: string; value: string }[];
  notice?: string;
  error?: string;
}

interface PendingHear {
  resolve: (h: Heard) => void;
  long: boolean;
  handle?: ListenHandle;
}

interface Props {
  report: SurveyReport;
  /** The editor's own change function, so every answer is saved like a typed one. */
  editReport: (fn: (r: SurveyReport) => SurveyReport) => void;
  /**
   * When set, the toolbar button is not drawn and the conversation is started
   * from elsewhere (GO's "מילוי מודרך") by calling this — inside the tap, as
   * iOS requires.
   */
  startRef?: MutableRefObject<(() => void) | null>;
}

const LISTEN_AFTER_SPEECH_MS = 600;

const EMPTY: Screen = { phase: "speaking", label: "GO", prompt: GREETING, heard: "", log: [] };

/**
 * GO: a voice that walks through the report, question by question, and
 * writes the answers in — so a report can be filled in on the road without
 * typing. The button sits in the editor's toolbar; the conversation takes
 * the whole screen while it runs.
 */
export function VoiceAssistant({ report, editReport, startRef }: Props) {
  const [open, setOpen] = useState(false);
  const [screen, setScreen] = useState<Screen>(EMPTY);

  const latest = useRef(report);
  latest.current = report;
  const working = useRef<SurveyReport>(report);
  const abort = useRef<AbortController | null>(null);
  const pendingHear = useRef<PendingHear | null>(null);
  const pendingPhotos = useRef<((p: PickedPhoto[] | null) => void) | null>(null);
  const queuedCommand = useRef<VoiceCommand | null>(null);
  const tapMode = useRef(false);
  const releaseScreen = useRef<() => void>(() => {});
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const patch = (p: Partial<Screen>) => setScreen((s) => ({ ...s, ...p }));

  // Leaving the editor ends the conversation.
  useEffect(() => () => {
    abort.current?.abort();
    stopSpeaking();
    releaseScreen.current();
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  if (!voiceScriptFor(report.surveyType)) return null;

  /** Lets go of whatever the conversation is waiting on, so it can unwind. */
  function releaseWaits() {
    const hear = pendingHear.current;
    pendingHear.current = null;
    hear?.handle?.cancel();
    hear?.resolve({ kind: "command", command: "stop" });
    const photos = pendingPhotos.current;
    pendingPhotos.current = null;
    photos?.(null);
  }

  function stopAll() {
    abort.current?.abort();
    stopSpeaking();
    releaseWaits();
  }

  function close() {
    stopAll();
    setOpen(false);
  }

  function fail(message: string) {
    stopAll();
    patch({ phase: "finished", error: message });
  }

  /** Starts the microphone for the question being asked. From a tap when `fromTap`. */
  function beginListening(fromTap: boolean) {
    const pending = pendingHear.current;
    if (!pending || pending.handle) return;
    patch({ phase: "listening", heard: "", notice: undefined });
    const handle = listen({ long: pending.long, onText: (t) => patch({ heard: t }) });
    pending.handle = handle;
    handle.done.then(async (outcome) => {
      if (pendingHear.current !== pending) return; // answered by a button meanwhile
      switch (outcome.kind) {
        case "speech":
          pendingHear.current = null;
          patch({ lastHeard: outcome.text });
          pending.resolve({ kind: "speech", text: outcome.text });
          return;
        case "silence":
          pendingHear.current = null;
          pending.resolve({ kind: "silence" });
          return;
        case "cancelled":
          return;
        case "unavailable":
          fail(outcome.message);
          return;
        case "blocked":
          if (fromTap) {
            fail(
              isStandaloneApp()
                ? "המכשיר חוסם את זיהוי הדיבור כשהאפליקציה פתוחה מהאייקון במסך הבית. פתח אותה בספארי ונסה שוב."
                : "המכשיר חוסם את זיהוי הדיבור. בדוק שלספארי יש הרשאה למיקרופון ולזיהוי דיבור (הגדרות > ספארי).",
            );
            return;
          }
          // Hands-free listening was refused: from here on, a tap starts it.
          pending.handle = undefined;
          tapMode.current = true;
          patch({ phase: "speaking", notice: "כדי לענות: הקש על המסך, ואז דבר." });
          await speak("כדי לענות, הקש על המסך ואז דבר.", abort.current?.signal);
          if (pendingHear.current === pending) patch({ phase: "tap" });
          return;
      }
    });
  }

  function command(c: VoiceCommand) {
    if (c === "stop") {
      close();
      return;
    }
    // Waiting on the gallery: skipping (or going back) means no photos.
    if (pendingPhotos.current) {
      onPhotos(null);
      return;
    }
    const pending = pendingHear.current;
    if (pending) {
      pendingHear.current = null;
      pending.handle?.cancel();
      pending.resolve({ kind: "command", command: c });
      return;
    }
    // She is still talking: the button answers the question she is asking.
    queuedCommand.current = c;
    stopSpeaking();
  }

  async function onPhotos(files: FileList | null) {
    const resolve = pendingPhotos.current;
    if (!resolve) return;
    pendingPhotos.current = null;
    const list = Array.from(files ?? []);
    if (!list.length) return resolve(null);
    patch({ phase: "processing" });
    const metas = await Promise.all(list.map(readPhotoMeta));
    resolve(list.map((file, i) => ({ meta: metas[i], load: () => fileToCompressedDataUrl(file) })));
  }

  /** Runs inside the GO tap: iOS lets her speak only if the first word starts there. */
  function start() {
    const steps = voiceScriptFor(latest.current.surveyType);
    if (!steps) return;
    if (!canSpeak()) {
      toast.error("הדפדפן הזה לא תומך בדיבור.");
      return;
    }
    if (!canListen()) {
      toast.error(
        isStandaloneApp()
          ? "זיהוי דיבור לא זמין כשהאפליקציה פתוחה מהאייקון במסך הבית. פתח אותה בספארי ולחץ שוב על GO."
          : "זיהוי דיבור לא זמין בדפדפן הזה. באייפון הוא עובד בספארי.",
        { duration: 9000 },
      );
      return;
    }
    if (closeTimer.current) clearTimeout(closeTimer.current);
    const ac = new AbortController();
    abort.current = ac;
    working.current = latest.current;
    tapMode.current = false;
    queuedCommand.current = null;
    setScreen(EMPTY);
    setOpen(true);
    keepScreenOn().then((release) => {
      if (ac.signal.aborted) release();
      else releaseScreen.current = release;
    });

    const io: ConversationIO = {
      say: (text) => {
        patch({ phase: "speaking" });
        return speak(text, ac.signal);
      },
      hear: ({ long }) =>
        new Promise<Heard>((resolve) => {
          if (ac.signal.aborted) return resolve({ kind: "command", command: "stop" });
          const queued = queuedCommand.current;
          if (queued) {
            queuedCommand.current = null;
            return resolve({ kind: "command", command: queued });
          }
          pendingHear.current = { resolve, long };
          if (tapMode.current) patch({ phase: "tap", heard: "" });
          // A moment's pause first: over a car's Bluetooth her last words are
          // still playing when she has "finished", and the microphone would
          // take them for the answer.
          else setTimeout(() => beginListening(false), LISTEN_AFTER_SPEECH_MS);
        }),
      pickPhotos: () =>
        new Promise<PickedPhoto[] | null>((resolve) => {
          if (ac.signal.aborted) return resolve(null);
          pendingPhotos.current = resolve;
          patch({ phase: "photos" });
        }),
      show: (s) => patch({ label: s.label, prompt: s.prompt, photo: s.photo }),
      wrote: (label, value) =>
        setScreen((s) => ({ ...s, log: [...s.log, { label, value }].slice(-4) })),
    };

    runConversation(steps, io, {
      getReport: () => working.current,
      apply: (fn) => {
        working.current = fn(working.current);
        editReport(fn);
      },
      newId: () => uuid(),
      now: () => new Date(),
      signal: ac.signal,
    })
      .then((result) => {
        if (ac.signal.aborted && result === "stopped") return;
        patch({ phase: "finished" });
        closeTimer.current = setTimeout(() => setOpen(false), 1500);
      })
      .catch((err) => {
        console.error("[voice] conversation failed", err);
        fail("משהו השתבש בעוזרת הקולית. מה שנאמר עד עכשיו נשמר.");
      })
      .finally(() => {
        releaseScreen.current();
        releaseScreen.current = () => {};
      });
  }

  if (startRef) startRef.current = start;

  const phase = screen.phase;
  const listening = phase === "listening";

  return (
    <>
      {!startRef && <button
        type="button"
        onClick={start}
        className="toolbar-action toolbar-go flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 font-extrabold tracking-wide transition-colors active:scale-95"
        aria-label="GO — מילוי הדוח בקול"
      >
        <AudioLines className="h-5 w-5" />
        <span className="text-[15px] leading-none" dir="ltr">GO</span>
      </button>}

      {open && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[60] flex flex-col bg-[hsl(222_47%_8%)] text-white safe-top"
          role="dialog"
          aria-modal="true"
          aria-label="מילוי הדוח בקול"
        >
          <div className="flex items-center gap-3 px-4 pb-2 pt-3">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-emerald-500/20 text-emerald-300">
              <AudioLines className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white/60">GO · מילוי בקול</div>
              <div className="truncate text-sm font-bold">{screen.label}</div>
            </div>
            <button
              type="button"
              onClick={close}
              className="grid h-10 w-10 place-items-center rounded-full bg-white/10 hover:bg-white/20"
              aria-label="סגור"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-3">
            <p className="text-[26px] font-extrabold leading-snug" style={{ unicodeBidi: "plaintext" }}>
              {screen.prompt}
            </p>

            {screen.photo && (
              <img src={screen.photo} alt="" className="max-h-[34vh] w-full rounded-2xl bg-black/40 object-contain" />
            )}

            {screen.error ? (
              <div className="rounded-2xl border border-red-400/40 bg-red-500/15 p-4 text-[15px] font-semibold leading-relaxed text-red-100">
                {screen.error}
              </div>
            ) : phase === "tap" ? (
              <button
                type="button"
                onClick={() => beginListening(true)}
                className="flex min-h-[38vh] flex-1 flex-col items-center justify-center gap-3 rounded-3xl border-2 border-emerald-400/60 bg-emerald-500/15 text-emerald-100 active:bg-emerald-500/25"
              >
                <Hand className="h-12 w-12" />
                <span className="text-2xl font-extrabold">הקש ודבר</span>
              </button>
            ) : phase === "photos" ? (
              <div className="flex flex-col gap-3">
                <label className="flex min-h-[22vh] cursor-pointer flex-col items-center justify-center gap-3 rounded-3xl border-2 border-sky-400/60 bg-sky-500/15 text-sky-100 active:bg-sky-500/25">
                  <Images className="h-12 w-12" />
                  <span className="text-2xl font-extrabold">בחר תמונות</span>
                  <span className="px-6 text-center text-xs text-sky-100/80">
                    בחלון הגלריה, ב"אפשרויות", השאר את "מיקום" פעיל — כך אסנן לפי המקום.
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      onPhotos(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => onPhotos(null)}
                  className="rounded-2xl bg-white/10 py-3 text-base font-bold hover:bg-white/15"
                >
                  בלי תמונות
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-3 rounded-2xl bg-white/5 px-4 py-3">
                {phase === "listening" ? (
                  <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-full bg-emerald-500 text-white">
                    <span className="absolute inset-0 animate-ping rounded-full bg-emerald-500/50" />
                    <Mic className="relative h-5 w-5" />
                  </span>
                ) : phase === "processing" ? (
                  <Loader2 className="h-6 w-6 shrink-0 animate-spin text-sky-300" />
                ) : phase === "finished" ? (
                  <Check className="h-6 w-6 shrink-0 text-emerald-300" />
                ) : (
                  <AudioLines className="h-6 w-6 shrink-0 animate-pulse text-emerald-300" />
                )}
                <div className="min-w-0 flex-1 text-[17px] leading-snug" style={{ unicodeBidi: "plaintext" }}>
                  {phase === "listening"
                    ? screen.heard || <span className="text-white/50">מקשיבה…</span>
                    : phase === "processing"
                    ? "קוראת את התמונות…"
                    : phase === "finished"
                    ? "סיימנו. הכל נשמר בדוח."
                    : <span className="text-white/50">מדברת…</span>}
                </div>
              </div>
            )}

            {screen.lastHeard && phase !== "listening" && !screen.error && (
              <p className="text-sm text-white/55" style={{ unicodeBidi: "plaintext" }}>
                שמעתי: ״{screen.lastHeard}״
              </p>
            )}

            {screen.notice && !screen.error && (
              <p className="text-sm font-semibold text-amber-200">{screen.notice}</p>
            )}

            {screen.log.length > 0 && (
              <ul className="space-y-1.5">
                {screen.log.map((l, i) => (
                  <li key={i} className="rounded-xl bg-white/5 px-3 py-2 text-xs leading-relaxed text-white/75">
                    <span className="font-bold text-white/90">{l.label}: </span>
                    <span style={{ unicodeBidi: "plaintext" }}>{l.value}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {!screen.error && phase !== "finished" ? (
            <div className="grid grid-cols-4 gap-2 border-t border-white/10 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
              <ControlButton onClick={() => command("back")} icon={<Undo2 className="h-5 w-5" />} label="חזור" />
              <ControlButton onClick={() => command("skip")} icon={<SkipForward className="h-5 w-5" />} label="דלג" />
              <ControlButton
                onClick={() => pendingHear.current?.handle?.finishNow()}
                icon={<Check className="h-5 w-5" />}
                label="סיימתי"
                disabled={!listening}
              />
              <ControlButton onClick={close} icon={<X className="h-5 w-5" />} label="סיום" tone="danger" />
            </div>
          ) : (
            <div className="border-t border-white/10 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
              <button type="button" onClick={close} className="w-full rounded-2xl bg-white/10 py-3 text-base font-bold hover:bg-white/15">
                סגור
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function ControlButton({
  onClick,
  icon,
  label,
  disabled,
  tone,
}: {
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  disabled?: boolean;
  tone?: "danger";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex flex-col items-center gap-1 rounded-2xl py-2.5 text-xs font-bold transition-colors disabled:opacity-35",
        tone === "danger" ? "bg-red-500/15 text-red-200 hover:bg-red-500/25" : "bg-white/10 hover:bg-white/15",
      )}
    >
      {icon}
      {label}
    </button>
  );
}
