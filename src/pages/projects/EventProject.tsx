/**
 * A project of the event opening form (form 2): the summary by category, the
 * form with automatic saving, and the officials.
 *
 * Summary (owner, 7.12.2026): every detail by category, the engineering
 * elements with their sizes, the products ordered, the files, what is missing
 * highlighted, an edit button per category, and for the owner "אישור תחילת
 * עבודה". "לא ידוע" is shown in amber, a field never answered as "לא הוזן".
 *
 * Saving: a change is saved by itself a moment after typing stops, and kept on
 * the phone until the server has it, so a lost connection loses nothing.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, CircleAlert, Cloud, CloudOff, Loader2, Pencil, Plus, Users } from "lucide-react";
import { toast } from "sonner";
import { ChoiceGroup, Check, Field, FieldPair, Hint, Section } from "@/components/ds";
import { Input } from "@/components/ui/input";
import {
  finalMissing, listParties, listPartyIds, removeParty, setDetails, setParty, setPartyId, setStatus, updateDetails,
  type EventDetails, type Party, type PartyRole, type Project, type ProjectFile,
} from "@/lib/projects/api";
import { uuid } from "@/lib/projects/files";
import {
  ACTIVITY_LABEL, AUDIENCE_LABEL, FACILITIES, FACILITY_LABEL, LICENSING, PARTY_LABEL, STANDARDS, SURROUNDINGS_LABEL,
  UNKNOWN, asksCash, cleanV2, exitsAB, FENCE_LABEL, TRANSPORT_LABEL, neededParties, wantsBinder, wantsPlan,
} from "@/lib/projects/eventForm";
import { ownerActions, ROLE_LABEL, shortDate } from "@/lib/projects/labels";
import { cn } from "@/lib/utils";
import { formOf, PLACEMENTS, type FormValue } from "./DetailsForm";
import { EF_TITLE, EventForm, sectionsOf, type EfSection } from "./EventForm";
import { CTA, errorText, QUIET } from "./shared";
import { useNavigate } from "react-router-dom";
import { savedStep, STEP_OF_SECTION, wizardSteps, wizardUrl, type StepId } from "@/lib/projects/wizard";
import { cleanStorage, isStorage } from "@/lib/projects/storageForm";
import { cleanBusiness, isBusiness } from "@/lib/projects/businessForm";

// ── Saving ───────────────────────────────────────────────────

/** JSON with sorted keys: the database returns the same object in another key order. */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

function cleanBase(b: FormValue["base"]): FormValue["base"] {
  const t = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);
  return { ...b, title: b.title.trim(), site_address: t(b.site_address), notes: t(b.notes) };
}

type SaveState = "saved" | "dirty" | "saving" | "error" | "no_title";

export const draftKey = (id: string) => `shemer-event-form-${id}`;

/**
 * Saves the form a second after the last change. The project's row_version
 * guards each write; the latest saved project is kept here, so two quick saves
 * follow each other instead of colliding.
 */
export function useAutosave(p: Project, form: FormValue, onSaved: () => void) {
  const latest = useRef(p);
  const [state, setState] = useState<SaveState>("saved");
  const timer = useRef<number | null>(null);
  const running = useRef<Promise<void> | null>(null);
  const formRef = useRef(form);
  formRef.current = form;

  // A newer version from the server (the written instructions, another tab) becomes the base for the next write.
  if (p.row_version > latest.current.row_version) latest.current = p;

  const save = useCallback(async () => {
    const f = formRef.current;
    const base = cleanBase(f.base);
    if (!base.title) { setState("no_title"); return; }
    const from = latest.current;
    // A storage project keeps its own form; an event project the event form.
    const clean = isStorage(from) ? cleanStorage : isBusiness(from) ? cleanBusiness : cleanV2;
    const event: EventDetails = { ...clean(f.event), instructions_text: from.details?.instructions_text };
    if (!event.instructions_text) delete event.instructions_text;
    const before = formOf(from);
    const baseChanged = stable(cleanBase(before.base)) !== stable(base);
    const eventChanged = stable(from.details ?? {}) !== stable(event);
    if (!baseChanged && !eventChanged) { setState("saved"); localStorage.removeItem(draftKey(p.id)); return; }
    setState("saving");
    try {
      let after = from;
      if (baseChanged) after = await updateDetails(after, base);
      if (eventChanged) after = await setDetails(after, event);
      latest.current = after;
      // Typed meanwhile: the next save follows.
      if (formRef.current !== f) setState("dirty");
      else { setState("saved"); localStorage.removeItem(draftKey(p.id)); }
      onSaved();
    } catch (err) {
      setState("error");
      toast.error(errorText(err));
      onSaved();
    }
  }, [p.id, onSaved]);

  useEffect(() => {
    const initial = formOf(latest.current);
    if (stable(initial) === stable(form)) return;
    setState("dirty");
    try { localStorage.setItem(draftKey(p.id), JSON.stringify({ at: Date.now(), form })); } catch { /* full: the server copy is the backup */ }
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const go = async () => { if (running.current) await running.current; running.current = save(); await running.current; running.current = null; };
      void go();
    }, 1000);
    return () => { if (timer.current) window.clearTimeout(timer.current); };
  }, [form, p.id, save]);

  const flush = useCallback(async () => {
    if (timer.current) window.clearTimeout(timer.current);
    if (running.current) await running.current;
    await save();
  }, [save]);

  return { state, flush };
}

export function SaveBadge({ state }: { state: SaveState }) {
  const m: Record<SaveState, [React.ReactNode, string]> = {
    saved: [<Cloud key="i" className="h-3.5 w-3.5" />, "נשמר"],
    dirty: [<Loader2 key="i" className="h-3.5 w-3.5 animate-spin" />, "שומר…"],
    saving: [<Loader2 key="i" className="h-3.5 w-3.5 animate-spin" />, "שומר…"],
    error: [<CloudOff key="i" className="h-3.5 w-3.5" />, "לא נשמר. נשמר בטלפון, ננסה שוב בשינוי הבא"],
    no_title: [<CircleAlert key="i" className="h-3.5 w-3.5" />, "צריך שם לאירוע כדי לשמור"],
  };
  const [icon, text] = m[state];
  return (
    <span className={cn("flex items-center gap-1 text-xs font-semibold", state === "error" || state === "no_title" ? "text-red-600" : "text-muted-foreground")} role="status">
      {icon} {text}
    </span>
  );
}

/** The form, editing everything or one category, saved as it is typed. */
export function EventEditor({ p, isOwner, sections, onDone, onSaved }: {
  p: Project; isOwner: boolean; sections?: EfSection[]; onDone: () => void; onSaved: () => void;
}) {
  const [form, setForm] = useState<FormValue>(() => formOf(p));
  const { state, flush } = useAutosave(p, form, onSaved);
  const [restore, setRestore] = useState<FormValue | null>(() => {
    try {
      const raw = localStorage.getItem(draftKey(p.id));
      if (!raw) return null;
      const saved = JSON.parse(raw) as { at: number; form: FormValue };
      return stable(saved.form) !== stable(formOf(p)) && saved.at > Date.parse(p.updated_at) ? saved.form : null;
    } catch { return null; }
  });
  const title = sections?.length === 1 ? EF_TITLE[sections[0]] : "טופס פתיחת אירוע";

  return (
    <Section title={title} icon={Pencil} actions={<SaveBadge state={state} />}>
      {restore && (
        <div className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-500/40 dark:bg-amber-500/10">
          <p>יש בטלפון שינויים שלא הגיעו לשרת.</p>
          <div className="grid grid-cols-2 gap-2">
            <button className={QUIET} onClick={() => { setForm(restore); setRestore(null); }}>שחזור השינויים</button>
            <button className={QUIET} onClick={() => { localStorage.removeItem(draftKey(p.id)); setRestore(null); }}>התעלמות</button>
          </div>
        </div>
      )}
      <EventForm value={form} onChange={setForm} isOwner={isOwner} sections={sections} />
      <button className={QUIET} onClick={async () => { await flush(); onDone(); }} disabled={state === "saving"}>
        {state === "saving" && <Loader2 className="h-4 w-4 animate-spin" />} סיום עריכה
      </button>
    </Section>
  );
}

// ── Summary ──────────────────────────────────────────────────

const Unk = () => <span className="rounded bg-amber-100 px-1 font-semibold text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">לא ידוע</span>;
const NotEntered = () => <span className="font-normal text-red-600">לא הוזן</span>;

function show(v: unknown, map?: Record<string, string>): React.ReactNode {
  if (v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0)) return <NotEntered />;
  if (v === UNKNOWN) return <Unk />;
  if (Array.isArray(v)) return v.map((x) => (map?.[x] ?? x)).join(", ");
  if (typeof v === "number") return v.toLocaleString("he-IL");
  return map?.[String(v)] ?? String(v);
}

const YNU: Record<string, string> = { yes: "כן", no: "לא" };
const ENTRY: Record<string, string> = { free: "חופשית", tickets: "בכרטיסים", registration: "בהרשמה" };
const DN: Record<string, string> = { day: "יום", night: "לילה", both: "יום ולילה" };
const LIGHT: Record<string, string> = { needed: "נדרשת", not_needed: "לא נדרשת", yes: "נדרשת", no: "לא נדרשת" };
const FIXED: Record<string, string> = { fixed: "קבועים", movable: "ניידים", both: "קבועים וניידים" };
const SEAT: Record<string, string> = { chairs: "כיסאות", benches: "ספסלים", picnic: "פיקניק" };
const PLACE_HE: Record<string, string> = { marked: "מסומן בהוראות", you_place: "המשרד ימקם", none: "לא לשרטט (החלטת המשרד)" };
const LIC: Record<string, string> = Object.fromEntries([...LICENSING, ...STANDARDS].map((l) => [l.code, l.label]));

function Rows({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="space-y-2">
      {rows.map(([k, v]) => (
        <div key={k} className="flex gap-3 text-sm">
          <dt className="w-32 shrink-0 text-muted-foreground">{k}</dt>
          <dd className="min-w-0 flex-1 whitespace-pre-wrap font-semibold" dir="auto">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function dims(e: { length?: unknown; width?: unknown; height?: unknown }): React.ReactNode {
  const parts = [e.length, e.width, e.height];
  if (parts.every((x) => x === undefined)) return <NotEntered />;
  if (parts.every((x) => x === UNKNOWN)) return <Unk />;
  return <span dir="ltr">{parts.map((x) => (typeof x === "number" ? x : x === UNKNOWN ? "?" : "–")).join(" × ")} מ'</span>;
}

export function EventSummary({ p, files, missing, canEdit, isOwner, canSeeIds, unsent, onChanged, startEditing }: {
  p: Project; files: ProjectFile[]; missing: string[] | null; canEdit: boolean; isOwner: boolean;
  /** The owner and the project's opener: they alone read and type ID numbers. */
  canSeeIds: boolean;
  unsent: number; onChanged: () => void;
  /** Open with the whole form (a worker's new draft). */
  startEditing?: boolean;
}) {
  const [editing, setEditing] = useState<EfSection[] | "all" | "officials" | null>(null);
  const navigate = useNavigate();
  const finalList = useQuery({ queryKey: ["projects", "final_missing", p.id, p.row_version], queryFn: () => finalMissing(p.id) });
  const d = p.details ?? {};
  const plan = wantsPlan(d);
  const binder = wantsBinder(d);

  if (editing && editing !== "officials") {
    return <EventEditor p={p} isOwner={isOwner} sections={editing === "all" ? undefined : editing} onDone={() => setEditing(null)} onSaved={onChanged} />;
  }

  // Editing a category opens the wizard at its first screen; "שמירה וחזרה" brings the user back here.
  const edit = (s: EfSection) => (canEdit ? (
    <button className="flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-primary" onClick={() => navigate(wizardUrl(p.id, STEP_OF_SECTION[s], "page"))}>
      <Pencil className="h-3.5 w-3.5" /> עריכה
    </button>
  ) : undefined);

  const dateText = (() => {
    if (d.date_mode === "multi_year") return "תוכנית רב שנתית";
    if (d.date_mode === "range") return p.event_date ? `${shortDate(p.event_date)} – ${d.date_to ? shortDate(d.date_to) : "?"}` : <NotEntered />;
    if (d.date_mode === "multi") return d.dates?.length ? d.dates.map(shortDate).join(", ") : <NotEntered />;
    return p.event_date ? shortDate(p.event_date) : <NotEntered />;
  })();
  const hours = d.hours === UNKNOWN ? <Unk /> : d.hours ? <span dir="ltr">{d.hours.from ?? "?"}–{d.hours.to ?? "?"}</span> : <NotEntered />;
  const elements = d.elements ?? [];
  const facilities = d.facilities;
  const ex = exitsAB(p.expected_attendance);

  return (
    <>
      <ProductsBar d={d} canEdit={canEdit} onEdit={() => setEditing(["products"])} />

      {(missing?.length ?? 0) > 0 || (finalList.data?.length ?? 0) > 0 ? (
        <MissingPanels now={missing ?? []} final={finalList.data ?? []} />
      ) : null}

      {isOwner && <StartWork p={p} missing={missing} unsent={unsent} onChanged={onChanged} />}

      {canEdit && <ResumeForm p={p} prominent={!!startEditing} />}

      <Section title={EF_TITLE.event} actions={edit("event")}>
        <Rows rows={[
          ["סוג", "אירוע המוני"],
          ["מיקום", p.site_address ?? <NotEntered />],
          ...(binder && d.venue_desc ? [["איפה בדיוק", d.venue_desc] as [string, React.ReactNode]] : []),
          ...(binder ? [["תוכנית האירוע", d.program ?? <span className="font-normal text-muted-foreground">לא נכתבה</span>] as [string, React.ReactNode]] : []),
          ["מועד", dateText],
          ["שעות", hours],
          ["יום / לילה", show(d.day_night, DN)],
          ...(binder ? [["פתיחת שערים", show(d.gate_open)] as [string, React.ReactNode]] : []),
          ["תפוסה מתוכננת", p.expected_attendance != null ? p.expected_attendance.toLocaleString("he-IL") : <NotEntered />],
          ...(d.uses ? [["לפי שימוש", d.uses] as [string, React.ReactNode]] : []),
          ...(binder ? [["אופי הקהל", show(d.audience_profile, AUDIENCE_LABEL)] as [string, React.ReactNode]] : []),
          ["כניסה", show(d.entry, ENTRY)],
          ...(d.entry === "tickets" ? [["מכירה במקום", show(d.onsite_sales, YNU)] as [string, React.ReactNode]] : []),
          ...(binder ? [["מופעים ביום", show(d.shows_per_day)] as [string, React.ReactNode]] : []),
        ]} />
      </Section>

      <Section title={EF_TITLE.licensing} actions={edit("licensing")}>
        <Rows rows={[
          ["פריטי רישוי", show(d.licensing, LIC)],
          ...(Array.isArray(d.licensing) && d.licensing.includes("other") ? [["אחר", d.licensing_other ?? <NotEntered />] as [string, React.ReactNode]] : []),
          ["תקנים", show(d.standards, LIC)],
          ["בדיקת המשרד", d.licensing_confirmed === "yes" ? "נבדק ואושר" : <span className="font-normal text-amber-700 dark:text-amber-300">עוד לא נבדק</span>],
        ]} />
      </Section>

      <Section title={EF_TITLE.elements} actions={edit("elements")}>
        {facilities === UNKNOWN && <Rows rows={[["מתקנים", <Unk key="u" />]]} />}
        {facilities === undefined && <Rows rows={[["מתקנים", <NotEntered key="n" />]]} />}
        {Array.isArray(facilities) && facilities.includes("none") && <Rows rows={[["מתקנים", "אין"]]} />}
        {FACILITIES.filter((f) => Array.isArray(facilities) && facilities.includes(f)).map((t) => (
          <div key={t} className="space-y-1">
            <p className="text-[13px] font-bold">{FACILITY_LABEL[t]}</p>
            <ul className="space-y-1 text-sm">
              {elements.filter((x) => x.type === t).map((x) => (
                <li key={x.id} className="flex flex-wrap gap-x-3 gap-y-0.5">
                  <span className="font-mono text-xs text-muted-foreground" dir="ltr">{x.id}</span>
                  {(["stage", "layer", "podium", "led"] as const).includes(t as "stage") && <span>{dims(x)}</span>}
                  {t === "stage" && <span>מדרגות: {show(x.stairs)}</span>}
                  {["booths", "game_booths", "rides", "luna", "inflatables", "food", "tribune"].includes(t) && <span>כמות: {show(x.qty)}</span>}
                  {t === "tribune" && <span>מושבים: {show(x.seats)} · תוצרת חוץ: {show(x.foreign, YNU)}</span>}
                  {t === "food" && <span>גז / אש: {show(x.gas, YNU)}</span>}
                  {x.desc && <span>{x.desc}</span>}
                  {x.notes && <span className="text-muted-foreground">{x.notes}</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Section>

      <Section title={EF_TITLE.activities} actions={edit("activities")}>
        <Rows rows={[
          ["פעילויות", show(d.activities, ACTIVITY_LABEL)], ["בר / אלכוהול", show(d.bar, YNU)],
          ...(d.bar === "yes" ? [["כמה ברים", show(d.bars)] as [string, React.ReactNode]] : []),
          ...(asksCash(d) ? [["פדיון 50,000 ₪+", show(d.cash_50k, YNU)] as [string, React.ReactNode]] : []),
        ]} />
      </Section>

      <Section title={EF_TITLE.crowd} actions={edit("crowd")}>
        <Rows rows={[
          ["כניסות מתוכננות", show(d.entrances)],
          ["יציאות מתוכננות", show(d.exits)],
          ["מושבים", show(d.seats, YNU)],
          ...(d.seats === "yes" ? [["כמה ואיזה", <>{show(d.seats_count)} · {show(d.seat_type, SEAT)} · {show(d.seat_fixed, FIXED)}</>] as [string, React.ReactNode]] : []),
        ]} />
        {isOwner && ex && <ExitsDecision p={p} a={ex.a} b={ex.b} onChanged={onChanged} />}
      </Section>

      <Section title={EF_TITLE.power} actions={edit("power")}>
        <Rows rows={[
          ["גנרטורים", show(d.generators)],
          ...(plan && typeof d.generators === "number" && d.generators > 0
            ? [["מסומנים בתוכנית", Array.from({ length: d.generators }, (_, i) => `${i + 1}: ${d.generators_marked?.[i] === "yes" ? "מסומן" : d.generators_marked?.[i] === "no" ? "לא מסומן" : "?"}`).join(" · ")] as [string, React.ReactNode]]
            : []),
          ["תאורת חירום", show(d.emergency_lighting, LIGHT)],
        ]} />
        {plan && d.generators_marked?.includes("no") && <Hint>גנרטור שלא סומן: המשרד יציע מיקום וישאל לפני שמשרטטים.</Hint>}
      </Section>

      {binder && (
        <Section title={EF_TITLE.services} actions={edit("services")}>
          <Rows rows={[
            ["שירותים", d.toilets === UNKNOWN ? <Unk /> : d.toilets?.count !== undefined
              ? <>{show(d.toilets.count)} · נגישים: {show(d.toilets.accessible)}</> : <NotEntered />],
            ["איך מגיעים", show(d.transport, TRANSPORT_LABEL)],
          ]} />
        </Section>
      )}

      <Section title={EF_TITLE.surroundings} actions={edit("surroundings")}>
        <Rows rows={[["גדר המתחם", show(d.fence, FENCE_LABEL)], ["ליד האירוע", show(d.surroundings, SURROUNDINGS_LABEL)]]} />
      </Section>

      {binder && (
        <Section title={EF_TITLE.site_visit} actions={edit("site_visit")}>
          <Rows rows={[
            ["ביקור בשטח", d.site_visit?.visited === "yes" ? (d.site_visit.date ? `כן, ${shortDate(d.site_visit.date)}` : "כן") : d.site_visit?.visited === "no" ? "עוד לא" : <NotEntered />],
            ["מה נמצא", d.site_visit?.notes ?? <span className="font-normal text-muted-foreground">לא נכתב</span>],
          ]} />
        </Section>
      )}

      <OfficialsSection p={p} canEdit={canEdit} canSeeIds={canSeeIds} onChanged={onChanged} />

      {plan && (
        <Section title={EF_TITLE.plan} actions={edit("plan")}>
          <Rows rows={PLACEMENTS.map((pl) => [pl.label, d[pl.key] ? PLACE_HE[d[pl.key] as string] : <NotEntered key={pl.key} />])} />
        </Section>
      )}

      <Section title={EF_TITLE.notes} actions={edit("notes")}>
        <p className="whitespace-pre-wrap text-sm" dir="auto">{p.notes ?? <span className="text-muted-foreground">אין</span>}</p>
      </Section>

      <FilesOverview files={files} />
    </>
  );
}

/** Back into the wizard, at the screen last seen on this phone. */
export function ResumeForm({ p, prominent }: { p: Project; prominent: boolean }) {
  const navigate = useNavigate();
  const steps = wizardSteps(p.details ?? {}, p.expected_attendance);
  const at = savedStep(p.id);
  const i = steps.findIndex((s) => s.id === at);
  const resume = i > 0 && steps[i].id !== "summary";
  return (
    <button className={prominent ? CTA : QUIET} onClick={() => navigate(wizardUrl(p.id, (resume ? at : steps[0].id) as StepId))}>
      <Pencil className="h-4 w-4" />
      {resume ? `המשך מילוי הטופס (${steps[i].title})` : prominent ? "מילוי הטופס" : "עריכת הטופס מסך אחרי מסך"}
    </button>
  );
}

function ProductsBar({ d, canEdit, onEdit }: { d: EventDetails; canEdit: boolean; onEdit: () => void }) {
  const items = [wantsPlan(d) && "תוכנית בטיחות", wantsBinder(d) && "אוגדן בטיחות"].filter(Boolean) as string[];
  return (
    <div className="flex items-center gap-2 rounded-2xl border border-border/70 bg-card p-3">
      <span className="text-sm text-muted-foreground">הוזמן:</span>
      <span className="min-w-0 flex-1 text-sm font-bold">{items.length ? items.join(" + ") : <NotEntered />}</span>
      {items.length === 2 && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">מסונכרנים</span>}
      {canEdit && <button className="text-sm font-bold text-primary" onClick={onEdit}>שינוי</button>}
    </div>
  );
}

function MissingPanels({ now, final }: { now: string[]; final: string[] }) {
  const later = final.filter((x) => !now.includes(x));
  return (
    <div className="space-y-2">
      {now.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-500/40 dark:bg-amber-500/10" role="status">
          <p className="text-sm font-bold text-amber-900 dark:text-amber-200">חסר לפני שאפשר להתחיל לעבוד:</p>
          <ul className="mt-1.5 list-disc space-y-0.5 ps-5 text-sm text-amber-900 dark:text-amber-200">{now.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}
      {later.length > 0 && (
        <details className="rounded-2xl border border-border/70 bg-card p-3">
          <summary className="cursor-pointer text-sm font-bold">חסר לפני אישור סופי ({later.length})</summary>
          <Hint className="mt-1">אפשר להתחיל בלי אלה. "לא ידוע" מותר עכשיו, אבל צריך להשלים לפני האישור הסופי.</Hint>
          <ul className="mt-1.5 list-disc space-y-0.5 ps-5 text-sm">{later.map((m) => <li key={m}>{m}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

/** The owner's "start of work" approval, here beside the summary; the same move as in the management panel. */
export function StartWork({ p, missing, unsent, onChanged }: { p: Project; missing: string[] | null; unsent: number; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const action = ownerActions(p.status, p.status_before_hold).find((a) => a.to === "ready_for_work" && a.tone === "primary");
  if (!action) return null;
  const blocked = missing === null || missing.length > 0;
  async function go() {
    if (unsent > 0 && !window.confirm(`${unsent === 1 ? "קובץ אחד עוד לא התקבל" : `${unsent} קבצים עוד לא התקבלו`} במחשב המשרד. לאשר בכל זאת?`)) return;
    setBusy(true);
    try {
      await setStatus(p, "ready_for_work");
      toast.success("אושרה תחילת עבודה");
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
      onChanged();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-1.5">
      <button className={CTA} disabled={busy || blocked} onClick={go}>
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <CheckCircle2 className="h-5 w-5" />} {action.label}
      </button>
      {blocked && <Hint>אפשר לאשר אחרי שמשלימים את מה שחסר (ברשימה למעלה).</Hint>}
    </div>
  );
}

/** Both exit formulas, side by side, until the owner decides (decision 7). Not a compliance check. */
function ExitsDecision({ p, a, b, onChanged }: { p: Project; a: number; b: number; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const d = p.details ?? {};
  async function pick(v: "A" | "B" | undefined) {
    setBusy(true);
    try {
      const next: EventDetails = { ...d };
      if (v) next.exits_formula = v; else delete next.exits_formula;
      await setDetails(p, next);
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 rounded-2xl bg-muted/50 p-3">
      <p className="text-[13px] font-bold">יציאות נדרשות (רק אתה רואה)</p>
      <FieldPair>
        <div className="text-sm">נוסחה א' (החברה): <b>{a}</b></div>
        <div className="text-sm">נוסחה ב': <b>{b}</b></div>
      </FieldPair>
      {a !== b ? (
        <>
          <Hint>אם ההבדל משפיע על העמידה בדרישות, האישור הסופי ייחסם עד שתכריע.</Hint>
          <ChoiceGroup label="נוסחת יציאות" clearable value={d.exits_formula} onChange={(v) => void pick(v)}
            options={[{ value: "A" as const, label: "נוסחה א'" }, { value: "B" as const, label: "נוסחה ב'" }]} />
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        </>
      ) : <Hint>שתי הנוסחאות נותנות אותו מספר.</Hint>}
    </div>
  );
}

export function FilesOverview({ files }: { files: ProjectFile[] }) {
  if (files.length === 0) return null;
  const byRole = new Map<string, ProjectFile[]>();
  for (const f of files) byRole.set(f.role, [...(byRole.get(f.role) ?? []), f]);
  return (
    <Section title="קבצים וסימונים">
      <ul className="space-y-1.5 text-sm">
        {[...byRole.entries()].map(([role, list]) => (
          <li key={role}>
            <span className="font-bold">{ROLE_LABEL[role as ProjectFile["role"]] ?? role}</span>
            <span className="text-muted-foreground"> · {list.length}</span>
            <ul className="ps-3 text-xs text-muted-foreground">
              {list.map((f) => (
                <li key={f.id} className="flex gap-2">
                  <span className="min-w-0 flex-1 truncate" dir="auto">{f.original_name}</span>
                  <span>{f.transfer_state === "received_verified" ? "התקבל במשרד" : "עוד לא במשרד"}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <Hint>הקבצים עצמם, והכלי לסימון, בחלקים "תוכנית בסיס" ו"הוראות שרטוט" למטה.</Hint>
    </Section>
  );
}

// ── Officials ────────────────────────────────────────────────

type PartyDraft = Omit<Party, "project_id"> & { idNumber?: string; saved: boolean };

const blank = (role: PartyRole): PartyDraft => ({
  id: uuid(), role, label: null, name: null, name_unknown: false, phone: null, phone_unknown: false, id_unknown: false,
  same_as_producer: false, saved: false,
});

/** The officials the event needs, as rows; each row is saved when its box is left. ID numbers only to the owner and the opener. */
export function OfficialsSection({ p, canEdit, canSeeIds, onChanged }: { p: Project; canEdit: boolean; canSeeIds: boolean; onChanged: () => void }) {
  const parties = useQuery({ queryKey: ["projects", "parties", p.id, p.row_version], queryFn: () => listParties(p.id) });
  const ids = useQuery({
    queryKey: ["projects", "party_ids", p.id, (parties.data ?? []).map((x) => x.id).join(",")],
    queryFn: () => listPartyIds((parties.data ?? []).map((x) => x.id)),
    enabled: !!parties.data,
  });
  const [editing, setEditing] = useState(false);
  const d = p.details ?? {};
  const needed = neededParties(d, p.expected_attendance);
  const list = parties.data ?? [];
  const idOf = (id: string) => ids.data?.find((x) => x.party_id === id)?.id_number;
  const roles: PartyRole[] = [...needed, ...list.map((x) => x.role).filter((r) => !needed.includes(r) && r !== "other")];
  const others = list.filter((x) => x.role === "other");

  return (
    <Section
      title="בעלי תפקידים"
      icon={Users}
      actions={canEdit ? (
        <button className="flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-primary" onClick={() => setEditing((v) => !v)}>
          <Pencil className="h-3.5 w-3.5" /> {editing ? "סיום" : "עריכה"}
        </button>
      ) : undefined}
    >
      {!editing && (
        <Rows rows={[...roles.map((r) => list.find((x) => x.role === r) ?? ({ ...blank(r), project_id: p.id } as Party)), ...others].map((x) => [
          x.role === "other" ? x.label ?? PARTY_LABEL.other : PARTY_LABEL[x.role],
          x.same_as_producer ? "כמו המפיק"
            : <>{x.name ?? (x.name_unknown ? <Unk /> : <NotEntered />)}{x.phone && <span className="font-normal text-muted-foreground" dir="ltr"> · {x.phone}</span>}
              {(x.role === "producer" || x.role === "licensee") && canSeeIds && idOf(x.id) && <span className="font-normal text-muted-foreground"> · ת"ז/ח"פ {idOf(x.id)}</span>}</>,
        ] as [string, React.ReactNode])} />
      )}
      {editing && (
        <div className="space-y-3">
          {roles.map((r) => (
            <PartyRow key={r} p={p} initial={list.find((x) => x.role === r)} role={r} idNumber={idOf(list.find((x) => x.role === r)?.id ?? "")}
              canSeeIds={canSeeIds} onChanged={() => { void parties.refetch(); onChanged(); }} />
          ))}
          {others.map((x) => (
            <PartyRow key={x.id} p={p} initial={x} role="other" canSeeIds={false} onChanged={() => { void parties.refetch(); onChanged(); }} />
          ))}
          <AddOther p={p} onAdded={() => void parties.refetch()} />
          <Hint>שם לא ידוע? "לא ידוע" מותר עכשיו; לפני האישור הסופי של האוגדן צריך להשלים.</Hint>
        </div>
      )}
    </Section>
  );
}

export function AddOther({ p, onAdded }: { p: Project; onAdded: () => void }) {
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    if (!label.trim()) return;
    setBusy(true);
    try {
      const x = blank("other");
      await setParty(p.id, { ...x, label: label.trim(), name_unknown: true });
      setLabel("");
      onAdded();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex items-center gap-2">
      <Input value={label} maxLength={100} placeholder="תפקיד נוסף, למשל: אחראי מתנפחים" onChange={(e) => setLabel(e.target.value)} />
      <button className="flex min-h-11 shrink-0 items-center gap-1 px-2 text-sm font-bold text-primary" disabled={busy || !label.trim()} onClick={add}>
        <Plus className="h-4 w-4" /> הוספה
      </button>
    </div>
  );
}

export function PartyRow({ p, initial, role, idNumber, canSeeIds, onChanged }: {
  p: Project; initial?: Party; role: PartyRole; idNumber?: string; canSeeIds: boolean; onChanged: () => void;
}) {
  const [x, setX] = useState<PartyDraft>(() => (initial ? { ...initial, saved: true } : blank(role)));
  const [idText, setIdText] = useState(idNumber ?? "");
  const [busy, setBusy] = useState(false);
  const withId = role === "producer" || role === "licensee";

  async function save(next: PartyDraft) {
    setX(next);
    if (!next.saved && !next.name && !next.name_unknown && !next.phone && !next.same_as_producer) return;
    setBusy(true);
    try {
      await setParty(p.id, next);
      setX({ ...next, saved: true });
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveId() {
    const digits = idText.replace(/\D/g, "");
    if ((digits || null) === (idNumber ?? null)) return;
    if (!x.saved) await save(x.name || x.name_unknown ? x : { ...x, name_unknown: true });
    try {
      await setPartyId(x.id, digits || null);
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
    }
  }

  return (
    <div className="space-y-2 rounded-2xl border border-border/70 p-3">
      <p className="flex items-center gap-2 text-[13px] font-bold">
        {role === "other" ? x.label : PARTY_LABEL[role]}
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {role === "other" && (
          <button className="ms-auto text-xs font-semibold text-muted-foreground" onClick={async () => { await removeParty(x.id); onChanged(); }}>הסרה</button>
        )}
      </p>
      {role === "licensee" && (
        <Check checked={x.same_as_producer} onChange={(on) => void save({ ...x, same_as_producer: on })}>מבקש הרישיון הוא המפיק</Check>
      )}
      {!x.same_as_producer && (
        <>
          <Field label="שם">
            <div className="flex items-center gap-2">
              <Input className="min-w-0 flex-1" maxLength={200} disabled={x.name_unknown} value={x.name ?? ""}
                placeholder={x.name_unknown ? "לא ידוע" : ""}
                onChange={(e) => setX({ ...x, name: e.target.value || null })}
                onBlur={() => void save({ ...x, name: x.name?.trim() || null })} />
              <button type="button" role="checkbox" aria-checked={x.name_unknown} className="ds-choice shrink-0 px-3 text-[13px]"
                onClick={() => void save({ ...x, name_unknown: !x.name_unknown, name: null })}>לא ידוע</button>
            </div>
          </Field>
          <Field label="טלפון">
            <div className="flex items-center gap-2">
              <Input className="min-w-0 flex-1" dir="ltr" inputMode="tel" maxLength={20} disabled={x.phone_unknown} value={x.phone ?? ""}
                onChange={(e) => setX({ ...x, phone: e.target.value || null })}
                onBlur={() => void save({ ...x, phone: x.phone?.trim() || null })} />
              <button type="button" role="checkbox" aria-checked={x.phone_unknown} className="ds-choice shrink-0 px-3 text-[13px]"
                onClick={() => void save({ ...x, phone_unknown: !x.phone_unknown, phone: null })}>לא ידוע</button>
            </div>
          </Field>
          {withId && canSeeIds && (
            <Field label='ת"ז / ח"פ' hint="נראה רק לך ולמי שפתח את הפרויקט.">
              <div className="flex items-center gap-2">
                <Input className="min-w-0 flex-1" dir="ltr" inputMode="numeric" maxLength={9} disabled={x.id_unknown} value={idText}
                  onChange={(e) => setIdText(e.target.value.replace(/\D/g, ""))} onBlur={() => void saveId()} />
                <button type="button" role="checkbox" aria-checked={x.id_unknown} className="ds-choice shrink-0 px-3 text-[13px]"
                  onClick={() => void save({ ...x, id_unknown: !x.id_unknown })}>לא ידוע</button>
              </div>
            </Field>
          )}
        </>
      )}
    </div>
  );
}
