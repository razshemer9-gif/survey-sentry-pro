/**
 * The event form as a wizard (owner, 7.12.2026; TEST first).
 *
 * One category per screen, a sub-screen where a category would not fit; the
 * back and next buttons stay in one place at the bottom, above the keyboard
 * on a phone; a thin progress line by category. Every move between screens
 * saves (and the form saves a second after typing stops anyway); the screen
 * last seen is kept on the phone and in the address, so leaving and coming
 * back returns to the same point. Only what applies is asked (the products
 * ordered, the answers given). The last screen is a summary with a jump back
 * to every category, and the send (worker) or start-of-work (owner) button.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check as CheckIcon, CircleDashed, Loader2, MapPinned, Send, X } from "lucide-react";
import { toast } from "sonner";
import { Hint } from "@/components/ds";
import {
  getProject, listFiles, listParties, listPartyIds, missingEssentials, setStatus, type FacilityType, type Party, type PartyRole,
  type Project, type ProjectFile,
} from "@/lib/projects/api";
import { wantsBinder, wantsPlan } from "@/lib/projects/eventForm";
import {
  CATEGORY_TITLE, categoriesOf, categoryStatus, markKindsOf, nearestStep, saveStep, savedStep, stepStatus, wizardSteps,
  type Category, type Step, type StepId,
} from "@/lib/projects/wizard";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { formOf, type FormValue } from "./DetailsForm";
import { EventForm, type EfSection, type EventPart } from "./EventForm";
import { AddOther, draftKey, PartyRow, SaveBadge, StartWork, stable, useAutosave } from "./EventProject";
import { BaseSection, DocsSection, InstructionsSection, unsentCount, useAutoUpload } from "./FilesSection";
import { CTA, errorText, Problem, QUIET, Spinner, useProjectsAccess } from "./shared";
import { StorageFields, type StoragePart } from "./StorageForm";
import { BusinessFields, type BusinessPart } from "./BusinessForm";
import { SiteMapper } from "./SiteMapper";
import { sheetFiles } from "@/lib/projects/siteMap";
import { kindsOf } from "@/lib/projects/siteMarks";

/** The height of what is visible: on a phone it shrinks when the keyboard opens, so the buttons stay above it. */
function useVisibleViewport() {
  const read = () => {
    const v = typeof window !== "undefined" ? window.visualViewport : null;
    return { height: v ? v.height : typeof window !== "undefined" ? window.innerHeight : 800, top: v ? v.offsetTop : 0 };
  };
  const [vp, setVp] = useState(read);
  useEffect(() => {
    const v = window.visualViewport;
    const on = () => setVp(read());
    v?.addEventListener("resize", on);
    v?.addEventListener("scroll", on);
    window.addEventListener("resize", on);
    return () => { v?.removeEventListener("resize", on); v?.removeEventListener("scroll", on); window.removeEventListener("resize", on); };
  }, []);
  return vp;
}

export default function EventWizard() {
  const { id = "" } = useParams();
  const access = useProjectsAccess();
  const { user } = useAuth();
  const project = useQuery({ queryKey: ["projects", "one", id], queryFn: () => getProject(id), enabled: !!id });
  const p = project.data ?? null;
  const isOwner = !!access.data?.isOwner;
  const isRequester = !!p && !!user && p.created_by === user.id;
  const canEdit = !!p && ((isOwner && !["closed", "cancelled"].includes(p.status)) || (isRequester && p.status === "draft"));

  if (project.isLoading || access.isLoading) return <Spinner />;
  if (project.error) return <div className="p-4"><Problem error={project.error} /></div>;
  if (!p) return <p className="py-10 text-center text-sm text-muted-foreground" dir="rtl">הפרויקט לא נמצא או שאין גישה אליו.</p>;
  if (!canEdit) return <ReadOnly id={p.id} />;
  return <Wizard p={p} isOwner={isOwner} isRequester={isRequester} />;
}

function ReadOnly({ id }: { id: string }) {
  const navigate = useNavigate();
  useEffect(() => { navigate(`/projects/${id}`, { replace: true }); }, [id, navigate]);
  return <Spinner />;
}

function Wizard({ p, isOwner, isRequester }: { p: Project; isOwner: boolean; isRequester: boolean }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState<FormValue>(() => formOf(p));
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["projects"] }); };
  const { state, flush } = useAutosave(p, form, refresh);
  const vp = useVisibleViewport();

  const files = useQuery({ queryKey: ["projects", "files", p.id, p.row_version], queryFn: () => listFiles(p.id) });
  const parties = useQuery({ queryKey: ["projects", "parties", p.id], queryFn: () => listParties(p.id) });
  const fileList = useMemo(() => files.data ?? [], [files.data]);
  // Files added on these screens go up to the office by themselves (transit), screen by screen.
  useAutoUpload(p, fileList, refresh);

  // Changes on this phone the server never got (a lost connection): offered back once.
  const [restore, setRestore] = useState<FormValue | null>(() => {
    try {
      const raw = localStorage.getItem(draftKey(p.id));
      if (!raw) return null;
      const saved = JSON.parse(raw) as { at: number; form: FormValue };
      return stable(saved.form) !== stable(formOf(p)) && saved.at > Date.parse(p.updated_at) ? saved.form : null;
    } catch { return null; }
  });

  const steps = useMemo(() => wizardSteps(form.event, form.base.expected_attendance), [form.event, form.base.expected_attendance]);
  const prevSteps = useRef<Step[]>(steps);
  const asked = params.get("step") ?? savedStep(p.id) ?? steps[0].id;
  const current = nearestStep(steps, prevSteps.current, asked);
  useEffect(() => { prevSteps.current = steps; }, [steps]);
  const index = steps.findIndex((s) => s.id === current);
  const step = steps[index];
  const from = params.get("from");

  useEffect(() => { saveStep(p.id, current); }, [p.id, current]);

  const [moving, setMoving] = useState(false);
  /** The marking screen: null closed, "" open on no element, else the element chosen. */
  const [marking, setMarking] = useState<string | null>(null);
  const { user } = useAuth();
  const [textDirty, setTextDirty] = useState(false);
  const main = useRef<HTMLDivElement>(null);

  async function go(to: StepId | "page", fromSummary = false) {
    if (textDirty && !window.confirm("יש הוראות בכתב שעוד לא נשמרו. לעבור בלי לשמור אותן?")) return;
    // A box being typed in saves when it loses focus (the officials): let it go first.
    (document.activeElement as HTMLElement | null)?.blur?.();
    setMoving(true);
    try {
      await flush();
    } finally {
      setMoving(false);
    }
    setTextDirty(false);
    if (to === "page") { navigate(`/projects/${p.id}`); return; }
    const next = new URLSearchParams({ step: to });
    if (fromSummary) next.set("from", "summary");
    else if (from && to !== "summary") next.set("from", from);
    setParams(next, { replace: false });
    if (main.current) main.current.scrollTop = 0;
  }

  const back = index > 0 ? steps[index - 1].id : null;
  const next = index < steps.length - 1 ? steps[index + 1].id : null;
  const cats = categoriesOf(steps);
  const catIndex = cats.indexOf(step.cat);
  const inCat = steps.filter((s) => s.cat === step.cat);
  const posInCat = inCat.findIndex((s) => s.id === step.id);
  const x = { parties: parties.data, files: fileList };

  return (
    <div
      className="fixed inset-x-0 flex flex-col bg-background"
      style={{ top: vp.top, height: vp.height }}
      dir="rtl"
    >
      {/* Head: close, where we are, saving */}
      <header className="shrink-0 border-b border-border/60 bg-card/95 px-3 pt-[max(env(safe-area-inset-top),0.5rem)] pb-2 backdrop-blur">
        <div className="flex items-center gap-2">
          <button
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted"
            aria-label="סגירת הטופס"
            onClick={() => void go("page")}
          >
            <X className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-bold leading-tight">{CATEGORY_TITLE[step.cat]}</p>
            <p className="truncate text-xs text-muted-foreground">
              {inCat.length > 1 ? `${step.title} · ${posInCat + 1} מתוך ${inCat.length}` : p.title}
            </p>
          </div>
          <SaveBadge state={state} />
        </div>
        <Progress cats={cats} at={catIndex} />
      </header>

      {/* The screen */}
      <main ref={main} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div key={step.id} className="ds-stack mx-auto max-w-xl px-4 py-4 animate-in fade-in duration-200">
          {restore && (
            <div className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-500/40 dark:bg-amber-500/10">
              <p>יש בטלפון שינויים שלא הגיעו לשרת.</p>
              <div className="grid grid-cols-2 gap-2">
                <button className={QUIET} onClick={() => { setForm(restore); setRestore(null); }}>שחזור השינויים</button>
                <button className={QUIET} onClick={() => { localStorage.removeItem(draftKey(p.id)); setRestore(null); }}>התעלמות</button>
              </div>
            </div>
          )}
          {step.title !== CATEGORY_TITLE[step.cat] && !step.id.startsWith("party:") && <h2 className="text-[17px] font-bold">{step.title}</h2>}
          <StepBody
            onMark={setMarking}
            step={step}
            p={p}
            form={form}
            setForm={setForm}
            isOwner={isOwner}
            canSeeIds={isOwner || isRequester}
            files={fileList}
            parties={parties}
            onChanged={refresh}
            onTextDirty={setTextDirty}
          />
          {marking !== null && (
            <SiteMapper project={p} userId={user?.id} files={fileList} startKind={marking || null}
              onClose={() => setMarking(null)} onSaved={refresh} />
          )}
          {step.id === "summary" && (
            <Summary p={p} steps={steps} form={form} x={x} unsent={unsentCount(fileList)} isOwner={isOwner} onJump={(to) => void go(to, true)} />
          )}
        </div>
      </main>

      {/* Back / next: always in the same place */}
      <footer className="shrink-0 border-t border-border/60 bg-card/95 px-3 pt-2 pb-[max(env(safe-area-inset-bottom),0.5rem)] backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center gap-2">
          <button
            className="flex h-12 min-w-[6.5rem] items-center justify-center gap-1.5 rounded-2xl border border-border bg-background px-4 text-[15px] font-bold disabled:opacity-40"
            disabled={!back || moving}
            onClick={() => back && void go(back)}
          >
            <ArrowRight className="h-4 w-4" /> הקודם
          </button>
          {from === "summary" && step.id !== "summary" ? (
            <button
              className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-primary px-4 text-[15px] font-bold text-primary-foreground disabled:opacity-60"
              disabled={moving}
              onClick={() => void go("summary")}
            >
              {moving && <Loader2 className="h-4 w-4 animate-spin" />} חזרה לסיכום
            </button>
          ) : from === "page" && step.id !== "summary" ? (
            <button
              className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-primary px-4 text-[15px] font-bold text-primary-foreground disabled:opacity-60"
              disabled={moving}
              onClick={() => void go("page")}
            >
              {moving && <Loader2 className="h-4 w-4 animate-spin" />} שמירה וחזרה
            </button>
          ) : next ? (
            <button
              className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-primary px-4 text-[15px] font-bold text-primary-foreground disabled:opacity-60"
              disabled={moving}
              onClick={() => void go(next)}
            >
              {moving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {next === "summary" ? "לסיכום" : "הבא"} <ArrowLeft className="h-4 w-4" />
            </button>
          ) : step.id === "summary" ? (
            <Finish p={p} isOwner={isOwner} isRequester={isRequester} unsent={unsentCount(fileList)} onChanged={refresh} onDone={() => void go("page")} />
          ) : (
            <span className="flex-1" />
          )}
        </div>
      </footer>
    </div>
  );
}

/** A thin line per category: done before, the current one strong, the rest faint. */
function Progress({ cats, at }: { cats: Category[]; at: number }) {
  return (
    <div className="mt-2 flex gap-1" role="progressbar" aria-valuemin={1} aria-valuemax={cats.length} aria-valuenow={at + 1}
      aria-label={`שלב ${at + 1} מתוך ${cats.length}`}>
      {cats.map((c, i) => (
        <span key={c} className={cn("h-1 flex-1 rounded-full transition-colors", i < at ? "bg-primary/60" : i === at ? "bg-primary" : "bg-muted")} />
      ))}
    </div>
  );
}

const SECTION_OF: Partial<Record<StepId, EfSection>> = {
  general: "event", program: "event", services: "services", site_visit: "site_visit", dates: "event", hours: "event", audience: "event", entry: "event", facilities: "elements",
  activities: "activities", gates: "crowd", power: "power", surroundings: "surroundings", licensing: "licensing",
  standards: "licensing", placements: "plan", notes: "notes",
};

function StepBody(props: Parameters<typeof StepFields>[0] & { onMark: (kind: string) => void }) {
  const { step, p, files, onMark } = props;
  const all = kindsOf(p.type_code);
  const kinds = markKindsOf(step.id).map((id) => all.find((k) => k.id === id)).filter((k) => !!k);
  const hasSheet = sheetFiles(files).length > 0;
  return (
    <>
      {step.id === "base" && (
        <button className={CTA} onClick={() => onMark("")}>
          <MapPinned className="h-5 w-5" /> {hasSheet ? "סימון על תוכנית הבסיס" : "אין תוכנית? תצלום לפי כתובת או מיקום"}
        </button>
      )}
      <StepFields {...props} />
      {kinds.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-primary/30 bg-primary/5 p-3">
          <p className="text-[13px] font-bold">איפה זה בשטח? סמנו על תוכנית הבסיס</p>
          <div className="flex flex-wrap gap-2">
            {kinds.map((k) => (
              <button key={k.id} onClick={() => onMark(k.id)}
                className="flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-[13px] font-bold">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: k.color }} />
                <MapPinned className="h-4 w-4" /> {k.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function StepFields({ step, p, form, setForm, isOwner, canSeeIds, files, parties, onChanged, onTextDirty }: {
  step: Step; p: Project; form: FormValue; setForm: (f: FormValue) => void; isOwner: boolean; canSeeIds: boolean;
  files: ProjectFile[];
  parties: UseQueryResult<Party[]>;
  onChanged: () => void; onTextDirty: (dirty: boolean) => void;
}) {
  const id = step.id;
  if (id.startsWith("st_")) {
    return <div className="ds-fields"><StorageFields value={form} onChange={setForm} part={id.slice(3) as StoragePart} /></div>;
  }
  if (id.startsWith("bl_")) {
    return <div className="ds-fields"><BusinessFields value={form} onChange={setForm} part={id.slice(3) as BusinessPart} /></div>;
  }
  const section = SECTION_OF[id] ?? (id.startsWith("el:") ? "elements" : undefined);
  if (section) {
    const part: EventPart | undefined =
      section === "event" ? (id as EventPart)
        : id === "facilities" ? "picker"
        : id === "licensing" ? "lic_items"
        : id === "standards" ? "lic_standards"
        : id.startsWith("el:") ? (id.slice(3) as EventPart) : undefined;
    return <div className="ds-fields"><EventForm value={form} onChange={setForm} isOwner={isOwner} sections={[section]} part={part} /></div>;
  }
  if (id.startsWith("party:") || id === "party_other") {
    return <Officials step={step} p={p} canSeeIds={canSeeIds} parties={parties} onChanged={onChanged} />;
  }
  if (id === "base") return <BaseSection project={p} files={files} canAdd onChanged={onChanged} />;
  if (id === "instructions") {
    return <InstructionsSection project={p} files={files} canAdd canEditText onChanged={onChanged} onTextDirty={onTextDirty} />;
  }
  if (id === "docs") return <DocsSection project={p} files={files} canAdd onChanged={onChanged} />;
  return null;
}

function Officials({ step, p, canSeeIds, parties, onChanged }: {
  step: Step; p: Project; canSeeIds: boolean;
  parties: UseQueryResult<Party[]>;
  onChanged: () => void;
}) {
  const list = parties.data ?? [];
  const ids = useQuery({
    queryKey: ["projects", "party_ids", p.id, list.map((x) => x.id).join(",")],
    queryFn: () => listPartyIds(list.map((x) => x.id)),
    enabled: parties.isSuccess && canSeeIds,
  });
  if (!parties.isSuccess || (canSeeIds && !ids.isSuccess && list.length > 0)) return <Spinner />;
  const changed = () => { void parties.refetch(); onChanged(); };
  if (step.id === "party_other") {
    const others = list.filter((x) => x.role === "other");
    return (
      <div className="space-y-3">
        <Hint>עוד מישהו שאחראי על משהו באירוע? אפשר לדלג.</Hint>
        {others.map((x) => <PartyRow key={x.id} p={p} initial={x} role="other" canSeeIds={false} onChanged={changed} />)}
        <AddOther p={p} onAdded={changed} />
      </div>
    );
  }
  const role = step.id.slice(6) as PartyRole;
  const row = list.find((x) => x.role === role);
  const idNumber = ids.data?.find((x) => x.party_id === row?.id)?.id_number;
  return (
    <div className="space-y-2">
      <PartyRow key={row?.id ?? role} p={p} initial={row} role={role} idNumber={idNumber} canSeeIds={canSeeIds} onChanged={changed} />
      <Hint>לא יודעים עכשיו? "לא ידוע" מותר; לפני האישור הסופי צריך להשלים.</Hint>
    </div>
  );
}

const useMissing = (p: Project) => {
  const q = useQuery({ queryKey: ["projects", "missing", p.id, p.row_version], queryFn: () => missingEssentials(p.id) });
  // Unknown (still loading) counts as "not ready": never unlock a button on a guess.
  return q.data ?? (q.isSuccess ? [] : null);
};

function Summary({ p, steps, form, x, unsent, isOwner, onJump }: {
  p: Project; steps: Step[]; form: FormValue; x: Parameters<typeof stepStatus>[3]; unsent: number; isOwner: boolean;
  onJump: (to: StepId) => void;
}) {
  const list = useMissing(p);
  const cats = categoriesOf(steps).filter((c) => c !== "summary");
  const d = form.event;
  const products = d.form === "storage" ? "תוכנית בטיחות למערכת אגירה"
    : d.form === "business" ? "תוכנית בטיחות לרישוי עסקים"
    : [wantsPlan(d) && "תוכנית בטיחות", wantsBinder(d) && "אוגדן בטיחות"].filter(Boolean).join(" + ");
  return (
    <div className="space-y-3">
      <p className="text-sm"><span className="text-muted-foreground">הוזמן: </span><b>{products || "לא נבחר"}</b></p>
      <Hint>לחיצה על נושא פותחת אותו לעריכה.</Hint>
      <ul className="grid grid-cols-2 gap-2">
        {cats.map((c) => {
          const st = categoryStatus(c, steps, d, form.base, x);
          const first = steps.find((s) => s.cat === c)!.id;
          const note = st.state === "partial" ? "חלקי" : st.state === "empty" ? "לא הוזן" : st.state === "optional" ? "לא חובה" : "הושלם";
          return (
            <li key={c}>
              <button
                className="flex h-full min-h-[3.25rem] w-full items-center gap-2 rounded-2xl border border-border/70 bg-card px-2.5 py-1.5 text-start active:bg-muted"
                onClick={() => onJump(first)}
                aria-label={`${CATEGORY_TITLE[c]}: ${note}${st.unknown ? `, לא ידוע ${st.unknown}` : ""}`}
              >
                <StateIcon state={st.state} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold leading-tight">{CATEGORY_TITLE[c]}</span>
                  <span className={cn("block text-[11px] font-bold leading-tight",
                    st.state === "empty" ? "text-red-600" : st.state === "partial" ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>
                    {note}{st.unknown > 0 && <span className="text-amber-700 dark:text-amber-300"> · לא ידוע {st.unknown}</span>}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {list && list.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200" role="status">
          <p className="font-bold">{isOwner ? "חסר לפני תחילת עבודה:" : "חסר לפני שליחה:"}</p>
          <ul className="mt-1 list-disc space-y-0.5 ps-5">{list.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}
      {unsent > 0 && <Hint>{unsent === 1 ? "קובץ אחד עוד לא הועבר" : `${unsent} קבצים עוד לא הועברו`} למשרד. אחרי השליחה, בעמוד הפרויקט: "העברת הקבצים למשרד".</Hint>}
    </div>
  );
}

/** The last move, in the footer: send for review (the worker), approve the start of work (the owner). */
function Finish({ p, isOwner, isRequester, unsent, onChanged, onDone }: {
  p: Project; isOwner: boolean; isRequester: boolean; unsent: number; onChanged: () => void; onDone: () => void;
}) {
  const list = useMissing(p);
  const [busy, setBusy] = useState(false);
  if (isOwner) return <div className="flex-1"><StartWork p={p} missing={list} unsent={unsent} onChanged={() => { onChanged(); }} /></div>;
  if (!(isRequester && p.status === "draft")) {
    return <button className="flex h-12 flex-1 items-center justify-center rounded-2xl bg-primary px-4 text-[15px] font-bold text-primary-foreground" onClick={onDone}>לעמוד הפרויקט</button>;
  }

  async function send() {
    setBusy(true);
    try {
      await setStatus(p, "submitted");
      toast.success("הפרויקט נשלח לבדיקה");
      onChanged();
      onDone();
    } catch (err) {
      toast.error(errorText(err));
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <button className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-primary px-4 text-[15px] font-bold text-primary-foreground disabled:opacity-50"
      disabled={busy || list === null || list.length > 0} onClick={send}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} שליחה לבדיקה
    </button>
  );
}

function StateIcon({ state }: { state: string }) {
  if (state === "done") return <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-600 text-white"><CheckIcon className="h-3 w-3" /></span>;
  if (state === "partial") return <span className="h-5 w-5 shrink-0 rounded-full border-2 border-amber-500 bg-[linear-gradient(90deg,transparent_50%,theme(colors.amber.500)_50%)]" />;
  if (state === "optional") return <CircleDashed className="h-5 w-5 shrink-0 text-muted-foreground" />;
  return <span className="h-5 w-5 shrink-0 rounded-full border-2 border-red-400" />;
}
