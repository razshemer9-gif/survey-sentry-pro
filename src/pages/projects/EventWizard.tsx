/**
 * The event form as a wizard (owner, 7.12.2026; TEST first).
 *
 * One category per screen, a sub-screen where a category would not fit; the
 * back and next buttons stay in one place at the bottom, above the keyboard
 * on a phone; a thin progress line by category. Every move between screens
 * saves (and the form saves a second after typing stops anyway); the screen
 * last seen is kept on the phone and in the address, so leaving and coming
 * back returns to the same point. Only what applies is asked (the products
 * ordered, the answers given). The last screen ends with "סיום": back to the
 * project's page, which is the summary (what is missing, the send button;
 * owner, 18.12.2026: as few screens as possible). The map and base plan come right after the place, and open the
 * site map ("המיקום שלי עכשיו"). Tapping the head opens the list of all screens, each with how complete it is, so
 * whoever fills it starts from what they know (owner, 19.12.2026: the details do not come in order).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check as CheckIcon, ChevronDown, Loader2, X } from "lucide-react";
import { Hint } from "@/components/ds";
import {
  getProject, listFiles, listParties, listPartyIds, type Party, type PartyRole, type Project, type ProjectFile,
} from "@/lib/projects/api";
import {
  CATEGORY_TITLE, categoriesOf, nearestStep, saveStep, savedStep, stepStatus, wizardSteps, type Category, type Status, type Step, type StepId,
} from "@/lib/projects/wizard";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { formOf, type FormValue } from "./DetailsForm";
import { EventForm, type EfSection, type EventPart } from "./EventForm";
import { AddOther, draftKey, PartyRow, SaveBadge, stable, useAutosave } from "./EventProject";
import { BaseSection, DocsSection, InstructionsSection, useAutoUpload } from "./FilesSection";
import { MapButton } from "./ProjectLayout";
import { Problem, QUIET, Spinner, useProjectsAccess } from "./shared";
import { SiteMapper } from "./SiteMapper";
import { savedMaps } from "@/lib/projects/siteSaved";
import { StorageFields, type StoragePart } from "./StorageForm";
import { BusinessFields, type BusinessPart } from "./BusinessForm";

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
  return <Wizard p={p} isOwner={isOwner} isRequester={isRequester} userId={user?.id} />;
}

function ReadOnly({ id }: { id: string }) {
  const navigate = useNavigate();
  useEffect(() => { navigate(`/projects/${id}`, { replace: true }); }, [id, navigate]);
  return <Spinner />;
}

function Wizard({ p, isOwner, isRequester, userId }: { p: Project; isOwner: boolean; isRequester: boolean; userId?: string }) {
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
  // "summary": a screen that is gone (owner, 18.12.2026); whoever stood there goes on from the last one.
  const raw = params.get("step") ?? savedStep(p.id) ?? steps[0].id;
  const asked = raw === "summary" ? steps[steps.length - 1].id : raw;
  const current = nearestStep(steps, prevSteps.current, asked);
  useEffect(() => { prevSteps.current = steps; }, [steps]);
  const index = steps.findIndex((s) => s.id === current);
  const step = steps[index];
  const from = params.get("from");

  useEffect(() => { saveStep(p.id, current); }, [p.id, current]);

  const [moving, setMoving] = useState(false);
  const [textDirty, setTextDirty] = useState(false);
  // The site map, open: on whatever is newest, or on one saved map by its photo.
  const [map, setMap] = useState<{ resume?: string } | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const main = useRef<HTMLDivElement>(null);
  const statusOf = (sid: StepId) => stepStatus(sid, form.event, form.base, { parties: parties.data, files: fileList });

  async function go(to: StepId | "page") {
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
    if (to === "page") {
      // Opened from a screen of the project's page (the form's "עריכה"): back to that very screen.
      if (from === "page" && ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) navigate(-1);
      else navigate(`/projects/${p.id}`);
      return;
    }
    const next = new URLSearchParams({ step: to });
    if (from) next.set("from", from);
    setParams(next, { replace: false });
    if (main.current) main.current.scrollTop = 0;
  }

  const back = index > 0 ? steps[index - 1].id : null;
  const next = index < steps.length - 1 ? steps[index + 1].id : null;
  const cats = categoriesOf(steps);
  const catIndex = cats.indexOf(step.cat);
  const inCat = steps.filter((s) => s.cat === step.cat);
  const posInCat = inCat.findIndex((s) => s.id === step.id);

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
          <button className="flex min-w-0 flex-1 items-center gap-1.5 rounded-xl text-right" onClick={() => setListOpen(true)}
            aria-label={`כל השלבים: עכשיו ${CATEGORY_TITLE[step.cat]}`} aria-haspopup="dialog">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-bold leading-tight">{CATEGORY_TITLE[step.cat]}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {inCat.length > 1 ? `${step.title} · ${posInCat + 1} מתוך ${inCat.length}` : p.title}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-0.5 rounded-full border border-border px-2 py-1 text-xs font-bold text-primary">
              כל השלבים <ChevronDown className="h-3.5 w-3.5" />
            </span>
          </button>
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
            onOpenMap={(resume) => setMap({ resume })}
          />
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
          {from === "page" || !next ? (
            <button
              className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-primary px-4 text-[15px] font-bold text-primary-foreground disabled:opacity-60"
              disabled={moving}
              onClick={() => void go("page")}
            >
              {moving ? <Loader2 className="h-4 w-4 animate-spin" /> : !next && <CheckIcon className="h-4 w-4" />}
              {from === "page" ? "שמירה וחזרה" : "סיום"}
            </button>
          ) : (
            <button
              className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-primary px-4 text-[15px] font-bold text-primary-foreground disabled:opacity-60"
              disabled={moving}
              onClick={() => void go(next)}
            >
              {moving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} הבא <ArrowLeft className="h-4 w-4" />
            </button>
          )}
        </div>
      </footer>
      {map && <SiteMapper project={p} userId={userId} resume={map.resume} onClose={() => setMap(null)} onSaved={refresh} />}
      {listOpen && (
        <StepsList steps={steps} current={step.id} status={statusOf} onClose={() => setListOpen(false)}
          onPick={(to) => { setListOpen(false); if (to !== step.id) void go(to); }} />
      )}
    </div>
  );
}

const STATE_TEXT: Record<Status["state"], string> = { done: "מלא", partial: "חלקי", empty: "ריק", optional: "רשות" };

/** All the screens, by category, each with how complete it is: tap one to go there. */
export function StepsList({ steps, current, status, onPick, onClose }: {
  steps: Step[]; current: StepId; status: (id: StepId) => Status; onPick: (id: StepId) => void; onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-background" style={{ background: "hsl(var(--background))" }} dir="rtl" role="dialog" aria-label="כל השלבים">
      <div className="flex min-h-14 shrink-0 items-center gap-2 border-b border-border px-3" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <button onClick={onClose} className="grid h-11 w-11 place-items-center rounded-full" aria-label="סגירה"><X className="h-5 w-5" /></button>
        <div className="min-w-0 flex-1 leading-tight">
          <h2 className="text-[17px] font-bold">כל השלבים</h2>
          <p className="text-xs text-muted-foreground">ממלאים מה שידוע עכשיו, בכל סדר</p>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
        {categoriesOf(steps).map((c) => {
          const own = steps.filter((x) => x.cat === c);
          // One screen named like its category: the name once.
          const head = !(own.length === 1 && own[0].title === CATEGORY_TITLE[c]);
          return (
          <section key={c} aria-label={CATEGORY_TITLE[c]}>
            {head && <h3 className="px-1 pb-1 text-xs font-bold text-muted-foreground">{CATEGORY_TITLE[c]}</h3>}
            <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
              {own.map((x) => {
                const st = status(x.id);
                return (
                  <button key={x.id} onClick={() => onPick(x.id)} aria-current={x.id === current ? "step" : undefined}
                    className={cn("flex min-h-12 w-full items-center gap-3 px-3 text-right text-[15px]", x.id === current && "bg-primary/10 font-bold")}>
                    <StateDot state={st.state} />
                    <span className="min-w-0 flex-1 truncate">{x.title}</span>
                    {st.unknown > 0 && <span className="shrink-0 text-xs text-amber-600">{st.unknown} לא ידוע</span>}
                    <span className="sr-only">{STATE_TEXT[st.state]}</span>
                  </button>
                );
              })}
            </div>
          </section>
          );
        })}
      </div>
    </div>
  );
}

function StateDot({ state }: { state: Status["state"] }) {
  if (state === "done") return <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-600 text-white" aria-hidden><CheckIcon className="h-3 w-3" /></span>;
  if (state === "partial") return <span className="h-5 w-5 shrink-0 rounded-full border-2 border-amber-500" style={{ background: "linear-gradient(to left, rgb(245 158 11) 50%, transparent 50%)" }} aria-hidden />;
  return <span className={cn("h-5 w-5 shrink-0 rounded-full border-2", state === "optional" ? "border-dashed border-muted-foreground/50" : "border-muted-foreground/40")} aria-hidden />;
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

function StepBody({ step, p, form, setForm, isOwner, canSeeIds, files, parties, onChanged, onTextDirty, onOpenMap }: {
  step: Step; p: Project; form: FormValue; setForm: (f: FormValue) => void; isOwner: boolean; canSeeIds: boolean;
  files: ProjectFile[];
  parties: UseQueryResult<Party[]>;
  onChanged: () => void; onTextDirty: (dirty: boolean) => void; onOpenMap: (aerialFileId?: string) => void;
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
  if (id === "base") return (
    <>
      <MapButton onClick={() => onOpenMap()} saved={savedMaps(files).length > 0} />
      <BaseSection project={p} files={files} canAdd onChanged={onChanged} onOpenMap={onOpenMap} />
    </>
  );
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
      <Hint>"לא ידוע" מותר בינתיים.</Hint>
    </div>
  );
}
