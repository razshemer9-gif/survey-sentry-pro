/**
 * The business-licence form (owner, 15.12.2026): the wizard screens and the summary on the project
 * page. The logic (what is sent, the labels) is in lib/projects/businessForm.ts. Built like the storage
 * form: nothing is required yet; every field may stay empty, and the choices also take "לא ידוע".
 */
import { Pencil } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { ChoiceGroup, Field, FieldPair, Hint, Section } from "@/components/ds";
import { Input } from "@/components/ui/input";
import type { EventDetails, Project, ProjectFile } from "@/lib/projects/api";
import { UNKNOWN } from "@/lib/projects/eventForm";
import { HYDRANT_LABEL } from "@/lib/projects/storageForm";
import { STAGING_LABEL, SYSTEMS, YES_NO_LABEL } from "@/lib/projects/businessForm";
import { wizardUrl, type StepId } from "@/lib/projects/wizard";
import type { FormValue } from "./DetailsForm";
import { NumberBox } from "./EventForm";
import { FilesOverview, ResumeForm, StartWork } from "./EventProject";
import { StorageFields } from "./StorageForm";

export type BusinessPart = "site" | "client" | "business" | "systems";

const withUnknown = <K extends string>(labels: Record<K, string>) => [
  ...(Object.keys(labels) as K[]).map((k) => ({ value: k as K | "unknown", label: labels[k] })),
  { value: UNKNOWN as K | "unknown", label: "לא ידוע" },
];

export function BusinessFields({ value, onChange, part }: { value: FormValue; onChange: (v: FormValue) => void; part: BusinessPart }) {
  const e = value.event;
  const setE = (patch: Partial<EventDetails>) => onChange({ ...value, event: { ...e, ...patch } });

  // The site and the client are the same fields as in the storage form.
  if (part === "site" || part === "client") return <StorageFields value={value} onChange={onChange} part={part} />;

  if (part === "business") {
    return (
      <>
        <Field label="סוג העסק" hint="למשל: אולם אירועים, מסעדה, חנות, היכל תרבות.">
          <Input value={e.business_kind ?? ""} maxLength={200} onChange={(ev) => setE({ business_kind: ev.target.value || undefined })} />
        </Field>
        <Field label="פריטי רישוי" hint="אם ידוע (למשל 7.7א). המשרד יבדוק.">
          <Input value={e.licensing_items ?? ""} maxLength={300} onChange={(ev) => setE({ licensing_items: ev.target.value || undefined })} />
        </Field>
        <FieldPair>
          <Field label="תפוסה (אנשים)">
            <NumberBox value={e.occupancy} max={100000} onChange={(v) => setE({ occupancy: v })} />
          </Field>
          <Field label='שטח (מ"ר)'>
            <NumberBox value={e.area_m2} max={1000000} decimals onChange={(v) => setE({ area_m2: v })} />
          </Field>
        </FieldPair>
        <Field label="מספר קומות">
          <NumberBox value={e.floors} max={200} onChange={(v) => setE({ floors: v })} />
        </Field>
      </>
    );
  }

  return (
    <>
      {SYSTEMS.map(([k, label]) => (
        <Field key={k} label={label}>
          <ChoiceGroup label={label} layout="wrap" clearable value={e[k]}
            options={withUnknown(YES_NO_LABEL)} onChange={(v) => setE({ [k]: v })} />
        </Field>
      ))}
      <Field label='ברז כיבוי 3"' hint="אם סימנתם אותו, הסימון נמצא בהוראות השרטוט.">
        <ChoiceGroup label='ברז כיבוי 3"' layout="wrap" clearable value={e.hydrant}
          options={withUnknown(HYDRANT_LABEL)} onChange={(v) => setE({ hydrant: v })} />
      </Field>
      <Field label="רחבת היערכות לכבאות">
        <ChoiceGroup label="רחבת היערכות לכבאות" layout="wrap" clearable value={e.staging_area}
          options={withUnknown(STAGING_LABEL)} onChange={(v) => setE({ staging_area: v })} />
      </Field>
      <Hint>לא בטוחים? אפשר לבחור "לא ידוע". המשרד ישאל.</Hint>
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

export function BusinessSummary({ p, files, missing, canEdit, isOwner, unsent, onChanged, startEditing }: {
  p: Project; files: ProjectFile[]; missing: string[] | null; canEdit: boolean; isOwner: boolean;
  unsent: number; onChanged: () => void; startEditing?: boolean;
}) {
  const navigate = useNavigate();
  const d = p.details ?? {};
  const edit = (step: StepId) => (canEdit ? (
    <button className="flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-primary" onClick={() => navigate(wizardUrl(p.id, step, "page"))}>
      <Pencil className="h-3.5 w-3.5" /> עריכה
    </button>
  ) : undefined);

  return (
    <>
      {isOwner && <StartWork p={p} missing={missing} unsent={unsent} onChanged={onChanged} />}
      {canEdit && <ResumeForm p={p} prominent={!!startEditing} />}

      <Section title="האתר" actions={edit("bl_site")}>
        <Rows rows={[
          ["סוג", "תוכנית בטיחות לרישוי עסקים"],
          ["כתובת", p.site_address ?? <NotEntered />],
          ["גוש / חלקה / מגרש", <span key="g" dir="auto">{[d.gush, d.helka, d.migrash].map((x) => x ?? "–").join(" / ")}</span>],
        ]} />
      </Section>

      <Section title="הלקוח" actions={edit("bl_client")}>
        <Rows rows={[
          ["שם", show(d.client_name)],
          ["ח.פ / ע.מ", d.client_number ? <span dir="ltr">{d.client_number}</span> : <NotEntered />],
          ["כתובת", show(d.client_address)],
        ]} />
      </Section>

      <Section title="העסק" actions={edit("bl_business")}>
        <Rows rows={[
          ["סוג העסק", show(d.business_kind)],
          ["פריטי רישוי", show(d.licensing_items)],
          ["תפוסה", show(d.occupancy)],
          ['שטח (מ"ר)', show(d.area_m2)],
          ["קומות", show(d.floors)],
        ]} />
      </Section>

      <Section title="מערכות בטיחות" actions={edit("bl_systems")}>
        <Rows rows={[
          ...SYSTEMS.map(([k, label]) => [label, show(d[k], YES_NO_LABEL)] as [string, React.ReactNode]),
          ['ברז 3"', show(d.hydrant, HYDRANT_LABEL)],
          ["רחבת היערכות", show(d.staging_area, STAGING_LABEL)],
        ]} />
      </Section>

      <Section title="מלל חופשי" actions={edit("notes")}>
        <p className="whitespace-pre-wrap text-sm" dir="auto">{p.notes ?? <span className="text-muted-foreground">אין</span>}</p>
      </Section>

      <FilesOverview files={files} />
    </>
  );
}
