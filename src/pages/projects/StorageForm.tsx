/**
 * The storage-system form (owner, 9.12.2026; TEST first): the wizard screens and the summary on
 * the project page. The logic (what is sent, the labels) is in lib/projects/storageForm.ts.
 *
 * Nothing is required yet (the owner decides later); every field may stay empty ("לא הוזן") and
 * the system's numbers, place and hydrant also take an explicit "לא ידוע".
 */
import { Pencil } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { ChoiceGroup, Field, FieldPair, Hint, Section } from "@/components/ds";
import { Input } from "@/components/ui/input";
import type { EventDetails, Project, ProjectFile } from "@/lib/projects/api";
import { UNKNOWN } from "@/lib/projects/eventForm";
import { HYDRANT_LABEL, LOCATION_LABEL, totalKwh } from "@/lib/projects/storageForm";
import { wizardUrl, type StepId } from "@/lib/projects/wizard";
import type { FormValue } from "./DetailsForm";
import { NumberBox } from "./EventForm";
import { FilesOverview, ResumeForm, StartWork } from "./EventProject";

export type StoragePart = "site" | "client" | "system" | "hydrant";

const Required = () => <span className="text-red-600" aria-label="חובה"> *</span>;

const withUnknown = <K extends string>(labels: Record<K, string>) => [
  ...(Object.keys(labels) as K[]).map((k) => ({ value: k as K | "unknown", label: labels[k] })),
  { value: UNKNOWN as K | "unknown", label: "לא ידוע" },
];

export function StorageFields({ value, onChange, part }: { value: FormValue; onChange: (v: FormValue) => void; part: StoragePart }) {
  const b = value.base;
  const e = value.event;
  const setB = (patch: Partial<FormValue["base"]>) => onChange({ ...value, base: { ...b, ...patch } });
  const setE = (patch: Partial<EventDetails>) => onChange({ ...value, event: { ...e, ...patch } });
  const text = (k: "gush" | "helka" | "migrash" | "client_name" | "client_number" | "client_address" | "maker") =>
    (ev: React.ChangeEvent<HTMLInputElement>) => setE({ [k]: ev.target.value || undefined });

  if (part === "site") {
    return (
      <>
        <Field label={<>{e.form === "business" ? "שם העסק" : "שם האתר"}<Required /></>} hint="כמו שייכתב בכותרת התוכנית.">
          <Input value={b.title} maxLength={200} onChange={(ev) => setB({ title: ev.target.value })} placeholder={'למשל: מתנ"ס נינה'} />
        </Field>
        <Field label="כתובת" hint={e.form === "business" ? "רחוב, מספר, עיר: הכתובת של העסק." : "רחוב, מספר, עיר: הכתובת של המקום שבו עומדת המערכת."}>
          <Input value={b.site_address ?? ""} maxLength={500} placeholder="רחוב, מספר, עיר"
            onChange={(ev) => setB({ site_address: ev.target.value.trim() ? ev.target.value : null })} />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="גוש"><Input value={e.gush ?? ""} maxLength={30} inputMode="numeric" dir="ltr" className="text-right" onChange={text("gush")} /></Field>
          <Field label="חלקה"><Input value={e.helka ?? ""} maxLength={30} inputMode="numeric" dir="ltr" className="text-right" onChange={text("helka")} /></Field>
          <Field label="מגרש"><Input value={e.migrash ?? ""} maxLength={30} dir="ltr" className="text-right" onChange={text("migrash")} /></Field>
        </div>
        <Hint>לא יודעים גוש וחלקה? אפשר להשאיר ריק. המשרד ימצא לפי הכתובת.</Hint>
      </>
    );
  }

  if (part === "client") {
    const n = e.client_number ?? "";
    const badNumber = n.trim() !== "" && !/^[0-9][0-9 -]{3,18}[0-9]$/.test(n.trim());
    return (
      <>
        <Field label="שם הלקוח" hint="מי שמזמין את התוכנית, כמו שייכתב בתוכנית.">
          <Input value={e.client_name ?? ""} maxLength={200} onChange={text("client_name")} placeholder='למשל: החברה לפיתוח בע"מ' />
        </Field>
        <Field label='ח.פ / ע.מ' hint={badNumber ? <span className="text-red-600">רק ספרות (5 לפחות).</span> : undefined}>
          <Input value={n} maxLength={20} inputMode="numeric" dir="ltr" className="text-right" onChange={text("client_number")} />
        </Field>
        <Field label="כתובת הלקוח">
          <Input value={e.client_address ?? ""} maxLength={300} onChange={text("client_address")} placeholder="רחוב, מספר, עיר" />
        </Field>
      </>
    );
  }

  if (part === "system") {
    const total = totalKwh(e);
    return (
      <>
        <FieldPair>
          <Field label="מספר יחידות">
            <NumberBox value={e.units} max={100} onChange={(v) => setE({ units: v })} />
          </Field>
          <Field label='הספק ליחידה (קוט"ש)'>
            <NumberBox value={e.kwh_per_unit} max={100000} decimals placeholder='קוט"ש' onChange={(v) => setE({ kwh_per_unit: v })} />
          </Field>
        </FieldPair>
        {total !== null && <p className="text-sm">סה"כ: <b dir="ltr">{total.toLocaleString("he-IL")}</b> קוט"ש</p>}
        <Field label="יצרן ודגם" hint="אם ידוע. לא חובה.">
          <Input value={e.maker ?? ""} maxLength={200} onChange={text("maker")} />
        </Field>
        <Field label="מיקום המערכת">
          <ChoiceGroup label="מיקום המערכת" layout="wrap" clearable value={e.location}
            options={withUnknown(LOCATION_LABEL)} onChange={(v) => setE({ location: v })} />
        </Field>
      </>
    );
  }

  return (
    <>
      <Field label='ברז כיבוי 3"' hint='הברז צריך להיות במרחק 30 עד 100 מ׳ מהמערכת. אם סימנתם אותו, הסימון נמצא בהוראות השרטוט.'>
        <ChoiceGroup label='ברז כיבוי 3"' layout="wrap" clearable value={e.hydrant}
          options={withUnknown(HYDRANT_LABEL)} onChange={(v) => setE({ hydrant: v })} />
      </Field>
    </>
  );
}

// ── Summary on the project page ──────────────────────────────

const Unk = () => <span className="rounded bg-amber-100 px-1 font-semibold text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">לא ידוע</span>;
const NotEntered = () => <span className="font-normal text-red-600">לא הוזן</span>;

function show(v: unknown, map?: Record<string, string>): React.ReactNode {
  if (v === undefined || v === null || v === "") return <NotEntered />;
  if (v === UNKNOWN) return <Unk />;
  if (typeof v === "number") return v.toLocaleString("he-IL");
  return map?.[String(v)] ?? String(v);
}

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

export function StorageSummary({ p, files, missing, canEdit, isOwner, unsent, onChanged, startEditing }: {
  p: Project; files: ProjectFile[]; missing: string[] | null; canEdit: boolean; isOwner: boolean;
  unsent: number; onChanged: () => void; startEditing?: boolean;
}) {
  const navigate = useNavigate();
  const d = p.details ?? {};
  const total = totalKwh(d);
  const edit = (step: StepId) => (canEdit ? (
    <button className="flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-primary" onClick={() => navigate(wizardUrl(p.id, step, "page"))}>
      <Pencil className="h-3.5 w-3.5" /> עריכה
    </button>
  ) : undefined);

  return (
    <>
      {missing && missing.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200" role="status">
          <p className="font-bold">חסר לפני שאפשר להתחיל לשרטט:</p>
          <ul className="mt-1 list-disc space-y-0.5 ps-5">{missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}

      {isOwner && <StartWork p={p} missing={missing} unsent={unsent} onChanged={onChanged} />}

      {canEdit && <ResumeForm p={p} prominent={!!startEditing} />}

      <Section title="האתר" actions={edit("st_site")}>
        <Rows rows={[
          ["סוג", "תוכנית בטיחות למערכת אגירה"],
          ["כתובת", p.site_address ?? <NotEntered />],
          ["גוש / חלקה / מגרש", <span key="g" dir="auto">{[d.gush, d.helka, d.migrash].map((x) => x ?? "–").join(" / ")}</span>],
        ]} />
      </Section>

      <Section title="הלקוח" actions={edit("st_client")}>
        <Rows rows={[
          ["שם", show(d.client_name)],
          ["ח.פ / ע.מ", d.client_number ? <span dir="ltr">{d.client_number}</span> : <NotEntered />],
          ["כתובת", show(d.client_address)],
        ]} />
      </Section>

      <Section title="המערכת וברז הכיבוי" actions={edit("st_system")}>
        <Rows rows={[
          ["יחידות", show(d.units)],
          ['קוט"ש ליחידה', show(d.kwh_per_unit)],
          ...(total !== null ? [['סה"כ קוט"ש', total.toLocaleString("he-IL")] as [string, React.ReactNode]] : []),
          ["יצרן ודגם", d.maker ?? <span className="font-normal text-muted-foreground">לא נכתב</span>],
          ["מיקום", show(d.location, LOCATION_LABEL)],
          ['ברז 3"', show(d.hydrant, HYDRANT_LABEL)],
        ]} />
      </Section>

      <Section title="מלל חופשי" actions={edit("notes")}>
        <p className="whitespace-pre-wrap text-sm" dir="auto">{p.notes ?? <span className="text-muted-foreground">אין</span>}</p>
      </Section>

      <FilesOverview files={files} />
    </>
  );
}
