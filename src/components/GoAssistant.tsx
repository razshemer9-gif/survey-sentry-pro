import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle, AudioLines, Check, ChevronDown, CloudOff, ListChecks, Loader2, Mic, MessageCircleQuestion,
  RotateCcw, Square, Trash2, X,
} from "lucide-react";
import { toast } from "sonner";
import type { SurveyReport } from "@/lib/types";
import { getSurveyType } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useGo, type GoRecordingState } from "@/hooks/use-go";
import { goStatus } from "@/lib/go/api";
import { findingFieldsFor, goSupported, itemsSectionFor } from "@/lib/go/context";
import type { FindingValues, Proposals, ProposedField, ProposedFinding } from "@/lib/go/apply";
import { hasProposals } from "@/lib/go/apply";
import type { GoDraft } from "@/lib/go/drafts";
import { fullTranscript } from "@/lib/go/pipeline";
import { MAX_RECORDING_S, canRecord } from "@/lib/go/recorder";
import { keepScreenOn } from "@/lib/voice/speech";
import { VoiceAssistant } from "@/components/VoiceAssistant";

interface Props {
  report: SurveyReport;
  /** The editor's own change function, so what GO writes is saved like anything typed. */
  editReport: (fn: (r: SurveyReport) => SurveyReport) => void;
}

/** Asked once per session: whether the server side is set up. */
let statusCache: Promise<boolean | null> | null = null;
function serverReady(): Promise<boolean | null> {
  if (!statusCache) {
    statusCache = goStatus().then((s) => {
      if (s === null) statusCache = null; // offline: ask again next time
      return s ? s.configured : null;
    });
  }
  return statusCache;
}

/**
 * GO: say what you see, in your own words, and it is written into the report.
 *
 * The consultant records freely — where, what is wrong, the risk, the fix,
 * several findings in one go, corrections on the way. The recording is
 * transcribed and understood on the server, comes back as proposals, and
 * nothing enters the report until it has been read and approved here.
 *
 * The earlier GO — she asks, you answer — stays one tap away as "מילוי
 * מודרך", for when there is no connection or the AI is unavailable.
 */
export function GoAssistant({ report, editReport }: Props) {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState<boolean | null>(null);
  const guidedStart = useRef<(() => void) | null>(null);
  const go = useGo(report, editReport);
  const releaseScreen = useRef<(() => void) | null>(null);

  const awaiting = go.drafts.filter((d) => d.status === "review").length;
  const busy = go.drafts.some((d) => d.status === "transcribing" || d.status === "understanding");

  // A result that arrives while the panel is closed is announced once.
  const seenReview = useRef(new Set<string>());
  useEffect(() => {
    for (const d of go.drafts) {
      if (d.status !== "review" || seenReview.current.has(d.id)) continue;
      seenReview.current.add(d.id);
      if (!open) toast.success("GO: יש ממצאים לאישור.", { action: { label: "פתח", onClick: () => setOpen(true) } });
    }
  }, [go.drafts, open]);

  // The screen stays on while recording.
  useEffect(() => {
    if (!go.recording) return;
    let cancelled = false;
    keepScreenOn().then((release) => {
      if (cancelled) release();
      else releaseScreen.current = release;
    });
    return () => {
      cancelled = true;
      releaseScreen.current?.();
      releaseScreen.current = null;
    };
  }, [go.recording]);

  if (!goSupported(report.surveyType)) return null;

  function openPanel() {
    setOpen(true);
    void serverReady().then(setReady);
    void go.refresh();
  }

  function startGuided() {
    setOpen(false);
    guidedStart.current?.();
  }

  // Newest first: what was just recorded is what is looked for.
  const active = go.drafts.filter((d) => d.status !== "applied" && d.status !== "discarded").reverse();
  const sec = itemsSectionFor(report.surveyType);
  const noun = sec?.noun ?? "ממצא";

  return (
    <>
      <VoiceAssistant report={report} editReport={editReport} startRef={guidedStart} />

      <button
        type="button"
        onClick={openPanel}
        className="toolbar-action toolbar-go relative flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 font-extrabold tracking-wide transition-colors active:scale-95"
        aria-label={awaiting ? `GO — ${awaiting} ממתינים לאישור` : "GO — מילוי הדוח בדיבור"}
      >
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <AudioLines className="h-5 w-5" />}
        <span className="text-[15px] leading-none" dir="ltr">GO</span>
        {awaiting > 0 && (
          <span className="absolute -end-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-amber-400 px-1 text-[11px] font-black text-slate-900">
            {awaiting}
          </span>
        )}
      </button>

      {open && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[60] flex flex-col bg-[hsl(222_47%_8%)] text-white safe-top"
          role="dialog"
          aria-modal="true"
          aria-label="GO — מילוי הדוח בדיבור"
        >
          <div className="flex items-center gap-3 px-4 pb-2 pt-3">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-emerald-500/20 text-emerald-300">
              <AudioLines className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white/60">GO · מילוי בדיבור</div>
              <div className="truncate text-sm font-bold">{getSurveyType(report.surveyType).label}</div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              disabled={!!go.recording}
              className="grid h-10 w-10 place-items-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30"
              aria-label="סגור"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {go.recording ? (
            <RecordingView rec={go.recording} onDone={() => void go.finish()} onCancel={() => void go.cancelRecording()} />
          ) : (
            <>
              <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-3">
                {ready === false && (
                  <Notice tone="amber" icon={AlertTriangle}>
                    GO החכם עוד לא הוגדר בשרת. אפשר להשתמש בינתיים במילוי המודרך.
                  </Notice>
                )}
                {go.storageError && (
                  <Notice tone="red" icon={AlertTriangle}>
                    לא ניתן לשמור טיוטות בטלפון (אולי חסר מקום או מצב גלישה פרטית). הקלטות לא יישמרו אם החיבור ייפול.
                  </Notice>
                )}

                {active.map((d) => (
                  <DraftCard key={d.id} draft={d} report={report} go={go} noun={noun} onGuided={startGuided} />
                ))}

                {active.length === 0 && (
                  <div className="flex flex-1 flex-col items-center justify-center gap-5 py-6 text-center">
                    <RecordButton onClick={() => void go.startNew()} disabled={ready === false || !canRecord()} />
                    <div className="max-w-sm space-y-2">
                      <p className="text-lg font-bold">דבר חופשי, כמו שאתה רואה את זה</p>
                      <p className="text-sm leading-relaxed text-white/60">
                        איפה, מה המפגע, מה הסיכון ומה צריך לתקן. אפשר כמה {sec?.plural ?? "ממצאים"} בהקלטה אחת, ואפשר
                        לתקן את עצמך תוך כדי. שום דבר לא נכתב בדוח לפני שתאשר.
                      </p>
                      <p className="text-xs leading-relaxed text-white/40" style={{ unicodeBidi: "plaintext" }}>
                        לדוגמה: ״אני בקומה השנייה ליד המדרגות, המעקה רופף ויש סכנת נפילה, צריך לחזק את החיבורים שלו״
                      </p>
                    </div>
                    {!canRecord() && (
                      <p className="text-sm font-semibold text-amber-200">הדפדפן הזה לא תומך בהקלטה. אפשר להשתמש במילוי המודרך.</p>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 border-t border-white/10 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
                {active.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void go.startNew()}
                    disabled={ready === false || !canRecord()}
                    className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-3 text-base font-extrabold text-white active:bg-emerald-600 disabled:opacity-40"
                  >
                    <Mic className="h-5 w-5" />
                    הקלטה חדשה
                  </button>
                )}
                <button
                  type="button"
                  onClick={startGuided}
                  className={cn(
                    "flex items-center justify-center gap-2 rounded-2xl bg-white/10 px-4 py-3 text-sm font-bold hover:bg-white/15",
                    active.length === 0 && "flex-1",
                  )}
                >
                  <ListChecks className="h-4 w-4" />
                  מילוי מודרך
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );

}

// ── A draft ─────────────────────────────────────────────────────────────────

function DraftCard({ draft: d, report: r, go: g, noun, onGuided }: {
  draft: GoDraft; report: SurveyReport; go: ReturnType<typeof useGo>; noun: string; onGuided: () => void;
}) {
  if (d.status === "review" && d.proposals) {
    return <ReviewCard draft={d} report={r} go={g} noun={noun} />;
  }
  const working = d.status === "transcribing" || d.status === "understanding" || d.status === "recording";
  const waiting = d.status === "queued";
  const failed = d.status === "failed";
  const label = d.status === "transcribing"
    ? "מתמלל את ההקלטה…"
    : d.status === "understanding"
    ? "מבין וממלא את השדות…"
    : d.status === "recording"
    ? "שומר את ההקלטה…"
    : waiting
    ? d.error?.message ?? "ממתין לשליחה…"
    : d.error?.message ?? "העיבוד נכשל.";
  const configProblem = d.error?.code === "not_configured" || d.error?.code === "disabled" || d.error?.code === "quota";
  // Nothing to send again: the answer is a new recording.
  const nothingToRetry = d.error?.code === "no_speech" || d.error?.code === "no_audio";
  return (
    <div className={cn("rounded-2xl p-4", failed ? "border border-red-400/40 bg-red-500/10" : "bg-white/5")}>
      <div className="flex items-start gap-3">
        {working ? (
          <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-sky-300" />
        ) : waiting ? (
          <CloudOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
        ) : (
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-300" />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-[15px] font-semibold leading-snug">{label}</p>
          <p className="text-xs text-white/45">{timeLabel(d)}</p>
          {d.transcript && (
            <p className="line-clamp-3 text-sm text-white/60" style={{ unicodeBidi: "plaintext" }}>״{d.transcript}״</p>
          )}
        </div>
      </div>
      {!working && (
        <div className="mt-3 flex gap-2">
          {!configProblem && !nothingToRetry && (
            <button type="button" onClick={() => void g.retry(d.id)} className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-sm font-bold hover:bg-white/15">
              <RotateCcw className="h-4 w-4" /> נסה עכשיו
            </button>
          )}
          {configProblem && (
            <button type="button" onClick={onGuided} className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-sm font-bold hover:bg-white/15">
              <ListChecks className="h-4 w-4" /> מילוי מודרך
            </button>
          )}
          <button type="button" onClick={() => void g.discard(d.id)} className="ms-auto flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold text-red-200 hover:bg-red-500/15">
            <Trash2 className="h-4 w-4" /> מחק
          </button>
        </div>
      )}
    </div>
  );
}

// ── Recording ───────────────────────────────────────────────────────────────

function RecordButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="grid h-36 w-36 place-items-center rounded-full bg-emerald-500 text-white shadow-[0_0_0_10px_rgba(16,185,129,0.15)] active:scale-95 disabled:opacity-40"
      aria-label="התחל הקלטה"
    >
      <span className="flex flex-col items-center gap-1">
        <Mic className="h-12 w-12" />
        <span className="text-base font-extrabold">הקש ודבר</span>
      </span>
    </button>
  );
}

function RecordingView({ rec, onDone, onCancel }: { rec: GoRecordingState; onDone: () => void; onCancel: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const secs = Math.max(0, Math.floor((now - rec.startedAt) / 1000));
  const left = MAX_RECORDING_S - secs;
  const scale = 1 + Math.min(0.35, rec.level * 0.5);
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 px-6 text-center">
      <p className="text-sm font-semibold text-white/60">{rec.kind === "answer" ? "עונה לשאלה" : "מקליט"}</p>
      <div className="relative grid h-40 w-40 place-items-center">
        <span
          className="absolute inset-0 rounded-full bg-red-500/25 transition-transform duration-100"
          style={{ transform: `scale(${scale})` }}
          aria-hidden
        />
        <span className="relative grid h-28 w-28 place-items-center rounded-full bg-red-500">
          <Mic className="h-11 w-11" />
        </span>
      </div>
      <p className="text-4xl font-black tabular-nums" dir="ltr">{fmt(secs)}</p>
      <p className={cn("text-sm", left <= 20 ? "font-bold text-amber-200" : "text-white/50")}>
        {left <= 20 ? `עוד ${left} שניות` : "דבר בחופשיות. כשתסיים, הקש ״סיימתי״."}
      </p>
      <div className="flex w-full max-w-sm flex-col gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={onDone}
          className="flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-4 text-lg font-extrabold active:bg-emerald-600"
        >
          <Square className="h-5 w-5 fill-current" /> סיימתי
        </button>
        <button type="button" onClick={onCancel} className="rounded-2xl py-3 text-sm font-semibold text-white/60 hover:bg-white/10">
          בטל הקלטה
        </button>
      </div>
    </div>
  );
}

// ── Review ──────────────────────────────────────────────────────────────────

const FIELD_LABEL: Record<keyof FindingValues, string> = {
  location: "מיקום",
  title: "כותרת",
  description: "תיאור המצב",
  risk: "סיכון",
  recommendation: "המלצה לתיקון",
  priority: "קדימות",
  status: "סטטוס",
  cost: "עלות (₪)",
  documentation: "תיעוד בלבד",
};

function ReviewCard({ draft: d, report, go, noun }: {
  draft: GoDraft; report: SurveyReport; go: ReturnType<typeof useGo>; noun: string;
}) {
  const p = d.proposals!;
  const fields = findingFieldsFor(report.surveyType);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(d.transcript ?? "");
  const [approving, setApproving] = useState(false);
  const set = (next: Partial<Proposals>) => go.editProposals(d.id, { ...p, ...next });
  const setFinding = (i: number, f: ProposedFinding) => set({ findings: p.findings.map((x, j) => (j === i ? f : x)) });
  const setField = (i: number, f: ProposedField) => set({ fields: p.fields.map((x, j) => (j === i ? f : x)) });
  const included = p.findings.filter((f) => f.include).length + p.fields.filter((f) => f.include).length;
  const nothing = !hasProposals(p);

  return (
    <div className="space-y-3 rounded-2xl bg-white/5 p-3">
      <details className="group rounded-xl bg-black/20 px-3 py-2" open={nothing}>
        <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-bold text-white/60">
          <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
          מה ששמעתי · {timeLabel(d)}
        </summary>
        {editing ? (
          <div className="mt-2 space-y-2">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={5}
              className="w-full rounded-lg bg-white/10 p-2 text-base leading-relaxed text-white outline-none focus:ring-2 focus:ring-emerald-400"
              style={{ unicodeBidi: "plaintext" }}
            />
            <div className="flex gap-2">
              <button type="button" onClick={() => { setEditing(false); void go.reunderstand(d.id, text); }}
                disabled={!text.trim()}
                className="rounded-lg bg-emerald-500 px-3 py-2 text-sm font-bold disabled:opacity-40">
                עבד מחדש
              </button>
              <button type="button" onClick={() => { setEditing(false); setText(d.transcript ?? ""); }}
                className="rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold">ביטול</button>
            </div>
          </div>
        ) : (
          <div className="mt-2 space-y-2">
            <p className="whitespace-pre-line text-sm leading-relaxed text-white/75" style={{ unicodeBidi: "plaintext" }}>
              {fullTranscript(d)}
            </p>
            <button type="button" onClick={() => setEditing(true)} className="text-xs font-bold text-emerald-300 underline-offset-2 hover:underline">
              תקן את התמלול
            </button>
          </div>
        )}
      </details>

      {d.error?.code === "no_speech" && <Notice tone="amber" icon={AlertTriangle}>{d.error.message}</Notice>}

      {p.questions.length > 0 && (
        <div className="space-y-2 rounded-xl border border-amber-300/40 bg-amber-400/10 p-3">
          {p.questions.map((q, i) => (
            <p key={i} className="flex gap-2 text-[15px] font-semibold text-amber-100">
              <MessageCircleQuestion className="mt-0.5 h-4 w-4 shrink-0" />
              <span style={{ unicodeBidi: "plaintext" }}>{q}</span>
            </p>
          ))}
          <button type="button" onClick={() => void go.startAnswer(d)}
            className="flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-2 text-sm font-extrabold text-slate-900 active:bg-amber-500">
            <Mic className="h-4 w-4" /> ענה בקול
          </button>
          <p className="text-[11px] text-amber-100/60">אפשר גם לתקן ישירות בשדות למטה.</p>
        </div>
      )}

      {p.unplaced && (
        <p className="rounded-xl bg-white/5 px-3 py-2 text-xs text-white/60" style={{ unicodeBidi: "plaintext" }}>
          לא שובץ: {p.unplaced}
        </p>
      )}

      {nothing && p.questions.length === 0 && (
        <Notice tone="amber" icon={AlertTriangle}>
          לא מצאתי בהקלטה משהו לכתוב בדוח. אפשר לתקן את התמלול ולעבד מחדש, או להקליט שוב.
        </Notice>
      )}

      {p.findings.map((f, i) => (
        <FindingEditor key={f.key} f={f} fields={fields} noun={noun} onChange={(next) => setFinding(i, next)} />
      ))}

      {p.fields.length > 0 && (
        <div className="space-y-2 rounded-xl bg-black/20 p-3">
          <p className="text-xs font-bold text-white/60">פרטי הדוח</p>
          {p.fields.map((f, i) => (
            <FieldEditor key={f.key} f={f} onChange={(next) => setField(i, next)} />
          ))}
        </div>
      )}

      <div className="flex gap-2 pt-1">
        <button
          type="button"
          disabled={nothing || included === 0 || approving}
          onClick={async () => {
            setApproving(true);
            try {
              await go.approve(d.id);
            } finally {
              setApproving(false);
            }
          }}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-base font-extrabold active:bg-emerald-600 disabled:opacity-40"
        >
          {approving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}
          אשר וכתוב בדוח
        </button>
        <button type="button" onClick={() => void go.discard(d.id)}
          className="flex items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-red-200 hover:bg-red-500/15"
          aria-label="מחק טיוטה">
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function FindingEditor({ f, fields, noun, onChange }: {
  f: ProposedFinding; fields: string[]; noun: string; onChange: (f: ProposedFinding) => void;
}) {
  const v = f.values;
  const setV = (patch: Partial<FindingValues>) => onChange({ ...f, values: { ...v, ...patch } });
  // An update shows only what it changes; a new finding shows every field
  // the report prints, so what was not said can be filled in here.
  const update = f.op === "update";
  const has = (k: keyof FindingValues) => fields.includes(k) && (!update || (v[k] !== "" && v[k] !== false));
  const textKeys = (["location", "title", "description", "risk", "recommendation"] as const).filter(has);
  return (
    <div className={cn("space-y-2.5 rounded-xl border p-3 transition-opacity", f.include ? "border-white/15 bg-black/20" : "border-white/5 opacity-50")}>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={f.include} onChange={(e) => onChange({ ...f, include: e.target.checked })}
          className="h-5 w-5 accent-emerald-500" />
        <span className="text-sm font-extrabold">
          {f.op === "update" ? `עדכון ל${noun} ${f.targetNumber}` : `${noun} חדש`}
        </span>
        {f.op === "update" && (
          <span className="ms-auto text-[11px] text-white/45">{f.replaceText ? "מחליף את הטקסט" : "נוסף לטקסט הקיים"}</span>
        )}
      </label>
      {f.include && (
        <>
          {textKeys.map((k) => (
            <TextRow key={k} label={FIELD_LABEL[k]} value={v[k]} multiline={k === "description" || k === "recommendation"}
              onChange={(val) => setV({ [k]: val } as Partial<FindingValues>)} />
          ))}
          {has("priority") && !v.documentation && (
            <Segmented label="קדימות" value={v.priority}
              options={[["0", "0 · דחוף"], ["1", "1"], ["2", "2"], ["", "לא נקבע"]]}
              onChange={(val) => setV({ priority: val as FindingValues["priority"] })} />
          )}
          {has("status") && (
            <Segmented label="סטטוס" value={v.status}
              options={[["compliant", "תקין"], ["non_compliant", "לא תקין"], ["", "לא נקבע"]]}
              onChange={(val) => setV({ status: val as FindingValues["status"] })} />
          )}
          {has("cost") && (
            <TextRow label={FIELD_LABEL.cost} value={v.cost} inputMode="numeric" onChange={(val) => setV({ cost: val.replace(/[^\d]/g, "") })} />
          )}
          {has("documentation") && (
            <label className="flex items-center gap-2 text-sm text-white/75">
              <input type="checkbox" checked={v.documentation} onChange={(e) => setV({ documentation: e.target.checked })}
                className="h-4 w-4 accent-emerald-500" />
              תיעוד בלבד (לא ליקוי)
            </label>
          )}
        </>
      )}
    </div>
  );
}

function FieldEditor({ f, onChange }: { f: ProposedField; onChange: (f: ProposedField) => void }) {
  return (
    <div className={cn("space-y-1", !f.include && "opacity-50")}>
      <label className="flex items-center gap-2 text-xs font-bold text-white/70">
        <input type="checkbox" checked={f.include} onChange={(e) => onChange({ ...f, include: e.target.checked })}
          className="h-4 w-4 accent-emerald-500" />
        {f.label}
        {f.current && <span className="ms-auto font-normal text-white/40">היה: {f.current}</span>}
      </label>
      {f.include && (
        f.kind === "choice" || f.kind === "yesno" ? (
          <select value={f.value} onChange={(e) => onChange({ ...f, value: e.target.value })}
            className="w-full rounded-lg bg-white/10 px-2 py-2 text-base text-white outline-none">
            {(f.kind === "yesno" ? ["כן", "לא"] : f.options ?? []).map((o) => (
              <option key={o} value={o} className="text-slate-900">{o}</option>
            ))}
          </select>
        ) : f.kind === "date" ? (
          <input type="date" value={f.value} onChange={(e) => onChange({ ...f, value: e.target.value })}
            className="w-full rounded-lg bg-white/10 px-2 py-2 text-base text-white outline-none" dir="ltr" />
        ) : f.kind === "datetime" ? (
          <input type="datetime-local" value={f.value.includes("T") ? f.value : `${f.value}T23:59`}
            onChange={(e) => onChange({ ...f, value: e.target.value })}
            className="w-full rounded-lg bg-white/10 px-2 py-2 text-base text-white outline-none" dir="ltr" />
        ) : (
          <input value={f.value} onChange={(e) => onChange({ ...f, value: e.target.value })}
            inputMode={f.kind === "number" ? "numeric" : undefined}
            className="w-full rounded-lg bg-white/10 px-2 py-2 text-base text-white outline-none focus:ring-2 focus:ring-emerald-400"
            style={{ unicodeBidi: "plaintext" }} />
        )
      )}
    </div>
  );
}

function TextRow({ label, value, onChange, multiline, inputMode }: {
  label: string; value: string; onChange: (v: string) => void; multiline?: boolean; inputMode?: "numeric";
}) {
  const cls = "w-full rounded-lg bg-white/10 px-2.5 py-2 text-base leading-snug text-white outline-none placeholder:text-white/30 focus:ring-2 focus:ring-emerald-400";
  return (
    <label className="block space-y-1">
      <span className="text-xs font-bold text-white/55">{label}</span>
      {multiline ? (
        <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={Math.min(6, Math.max(2, Math.ceil(value.length / 38)))}
          placeholder="לא נאמר" className={cls} style={{ unicodeBidi: "plaintext" }} />
      ) : (
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="לא נאמר" inputMode={inputMode}
          className={cls} style={{ unicodeBidi: "plaintext" }} />
      )}
    </label>
  );
}

function Segmented({ label, value, options, onChange }: {
  label: string; value: string; options: [string, string][]; onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1">
      <span className="text-xs font-bold text-white/55">{label}</span>
      <div className="flex gap-1.5">
        {options.map(([val, text]) => (
          <button key={val || "none"} type="button" onClick={() => onChange(val)}
            className={cn("flex-1 rounded-lg py-2 text-sm font-bold",
              value === val ? "bg-emerald-500 text-white" : "bg-white/10 text-white/70 hover:bg-white/15")}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function Notice({ tone, icon: Icon, children }: { tone: "amber" | "red"; icon: typeof AlertTriangle; children: React.ReactNode }) {
  return (
    <div className={cn("flex gap-2 rounded-xl p-3 text-sm font-semibold leading-relaxed",
      tone === "amber" ? "border border-amber-300/40 bg-amber-400/10 text-amber-100" : "border border-red-400/40 bg-red-500/15 text-red-100")}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

function fmt(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function timeLabel(d: GoDraft): string {
  const t = new Date(d.createdAt);
  const hh = String(t.getHours()).padStart(2, "0");
  const mm = String(t.getMinutes()).padStart(2, "0");
  return `הקלטה מ-${hh}:${mm}${d.durationSec ? ` · ${fmt(d.durationSec)}` : ""}`;
}
