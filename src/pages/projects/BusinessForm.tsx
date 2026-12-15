/**
 * The business-licence form (owner, 15.12.2026): the wizard screens and the summary on the project page,
 * laid out like the company template's data sheet "ריכוז נתוני תוכניות לרשיון עסק".
 * The logic (what is sent, the labels) is in lib/projects/businessForm.ts. Nothing is required yet.
 */
import { Pencil, Plus, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { ChoiceGroup, Field, FieldPair, Hint, Section } from "@/components/ds";
import { Input } from "@/components/ui/input";
import type { EventDetails, Project, ProjectFile } from "@/lib/projects/api";
import { UNKNOWN } from "@/lib/projects/eventForm";
import { areaTotal, TEXT_LIMITS, VENT_LABEL, type AreaRow } from "@/lib/projects/businessForm";
import { wizardUrl, type StepId } from "@/lib/projects/wizard";
import type { FormValue } from "./DetailsForm";
import { NumberBox } from "./EventForm";
import { FilesOverview, ResumeForm, StartWork } from "./EventProject";
import { QUIET } from "./shared";

export type BusinessPart = "business" | "address" | "data" | "owner" | "areas";
type TextKey = keyof typeof TEXT_LIMITS;

const Required = () => <span className="text-red-600" aria-label="חובה"> *</span>;

export function BusinessFields({ value, onChange, part }: { value: FormValue; onChange: (v: FormValue) => void; part: BusinessPart }) {
  const b = value.base;
  const e = value.event;
  const setB = (patch: Partial<FormValue["base"]>) => onChange({ ...value, base: { ...b, ...patch } });
  const setE = (patch: Partial<EventDetails>) => onChange({ ...value, event: { ...e, ...patch } });
  const T = ({ k, label, ltr, hint, placeholder }: { k: TextKey; label: string; ltr?: boolean; hint?: string; placeholder?: string }) => (
    <Field label={label} hint={hint}>
      <Input value={(e[k] as string | undefined) ?? ""} maxLength={TEXT_LIMITS[k]} placeholder={placeholder}
        {...(ltr ? { dir: "ltr", className: "text-right", inputMode: "numeric" as const } : {})}
        onChange={(ev) => setE({ [k]: ev.target.value || undefined })} />
    </Field>
  );

  if (part === "business") {
    return (
      <>
        <Field label={<>שם מסחרי<Required /></>} hint="שם העסק, כמו שייכתב בכותרת התוכנית.">
          <Input value={b.title} maxLength={200} onChange={(ev) => setB({ title: ev.target.value })} placeholder="למשל: היכל התרבות כפר יונה" />
        </Field>
        <T k="business_kind" label="מהות העסק" placeholder="למשל: היכל תרבות, אולם אירועים, מסעדה" />
        <T k="mall_name" label="שם מרכז מסחרי" hint="אם העסק בתוך מרכז מסחרי." />
        <FieldPair>
          <T k="licence_file_no" label="מס' תיק רישוי" ltr />
          <T k="info_no" label="מספר מידע" ltr />
        </FieldPair>
        <T k="building_file_no" label="מס' תיק בניין" ltr />
        <FieldPair>
          <T k="gush" label="גוש" ltr />
          <T k="helka" label="חלקה" ltr />
        </FieldPair>
        <Hint>לא יודעים? אפשר להשאיר ריק. המשרד ישאל.</Hint>
      </>
    );
  }

  if (part === "address") {
    return (
      <>
        <Field label="רחוב ומספר, עיר" hint="כתובת העסק.">
          <Input value={b.site_address ?? ""} maxLength={500} placeholder="רחוב, מספר, עיר"
            onChange={(ev) => setB({ site_address: ev.target.value.trim() ? ev.target.value : null })} />
        </Field>
        <FieldPair>
          <T k="neighborhood" label="שכונה" />
          <T k="shop_no" label="מס' חנות" />
        </FieldPair>
        <FieldPair>
          <T k="floor_in_building" label="קומה" placeholder="למשל: קרקע וא'" />
          <Field label="מס' קומות בבניין">
            <NumberBox value={e.building_floors} max={200} onChange={(v) => setE({ building_floors: v })} />
          </Field>
        </FieldPair>
        <T k="business_phone" label="טלפון בעסק" ltr />
      </>
    );
  }

  if (part === "data") {
    return (
      <>
        <Field label='שטח מבוקש לרשיון (מ"ר)'>
          <NumberBox value={e.area_m2} max={1000000} decimals onChange={(v) => setE({ area_m2: v })} />
        </Field>
        <FieldPair>
          <Field label='סה"כ תפוסת קהל'>
            <NumberBox value={e.occupancy} max={100000} onChange={(v) => setE({ occupancy: v })} />
          </Field>
          <Field label="מס' עובדים">
            <NumberBox value={e.employees} max={100000} onChange={(v) => setE({ employees: v })} />
          </Field>
        </FieldPair>
      </>
    );
  }

  if (part === "owner") {
    const n = e.client_number ?? "";
    const badNumber = n.trim() !== "" && !/^[0-9][0-9 -]{3,18}[0-9]$/.test(n.trim());
    return (
      <>
        <T k="owner_name" label="שם בעל העסק" placeholder="אדם, חברה או רשות" />
        <Field label="חברה (ח.פ / ע.מ)" hint={badNumber ? "רק ספרות (5 לפחות)." : undefined}>
          <Input value={n} maxLength={20} inputMode="numeric" dir="ltr" className="text-right" onChange={(ev) => setE({ client_number: ev.target.value || undefined })} />
        </Field>
        <T k="owner_address" label="כתובת פרטית" placeholder="רחוב, מספר, עיר" />
        <T k="owner_phone" label="טלפון" ltr />
      </>
    );
  }

  // the area table
  const rows: AreaRow[] = e.areas ?? [];
  const setRows = (next: AreaRow[]) => setE({ areas: next.length ? next : undefined });
  const edit = (i: number, patch: Partial<AreaRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const total = areaTotal(rows);
  return (
    <>
      <Hint>שורה לכל קומה ושימוש, כמו בטבלת השטחים בתוכנית. לא יודעים? אפשר לדלג. המשרד ימלא מתוכנית האדריכל.</Hint>
      {rows.map((r, i) => (
        <div key={i} className="space-y-2 rounded-xl border border-border/70 p-2">
          <div className="flex items-center">
            <span className="flex-1 text-xs font-bold text-muted-foreground">שורה {i + 1}</span>
            <button className="rounded-lg p-1 text-muted-foreground" aria-label="הסרת השורה" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              <X className="h-4 w-4" />
            </button>
          </div>
          <FieldPair>
            <Field label="קומה"><Input value={r.floor ?? ""} maxLength={50} placeholder="קרקע" onChange={(ev) => edit(i, { floor: ev.target.value || undefined })} /></Field>
            <Field label="שימוש"><Input value={r.use ?? ""} maxLength={100} placeholder="אולם, מטבח, שירותים" onChange={(ev) => edit(i, { use: ev.target.value || undefined })} /></Field>
          </FieldPair>
          <Field label='שטח (מ"ר)'>
            <NumberBox value={r.area} max={1000000} decimals onChange={(v) => edit(i, { area: typeof v === "number" ? v : undefined })} />
          </Field>
          <Field label="אוורור">
            <ChoiceGroup label="אוורור" layout="wrap" clearable value={r.vent}
              options={(Object.keys(VENT_LABEL) as (keyof typeof VENT_LABEL)[]).map((k) => ({ value: k, label: VENT_LABEL[k] }))}
              onChange={(v) => edit(i, { vent: v ?? undefined })} />
          </Field>
        </div>
      ))}
      <button className={QUIET} onClick={() => setRows([...rows, {}])}>
        <Plus className="h-4 w-4" /> הוספת שורה
      </button>
      {total !== null && <p className="text-sm">סה"כ: <b dir="ltr">{total.toLocaleString("he-IL")}</b> מ"ר</p>}
    </>
  );
}

// ── Summary on the project page ──────────────────────────────

const Unk = () => <span className="rounded bg-amber-100 px-1 font-semibold text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">לא ידוע</span>;
const NotEntered = () => <span className="font-normal text-red-600">לא הוזן</span>;

function show(v: unknown): React.ReactNode {
  if (v === undefined || v === null || v === "") return <NotEntered />;
  if (v === UNKNOWN) return <Unk />;
  if (typeof v === "number") return v.toLocaleString("he-IL");
  return String(v);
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
  const total = areaTotal(d.areas);
  const edit = (step: StepId) => (canEdit ? (
    <button className="flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-primary" onClick={() => navigate(wizardUrl(p.id, step, "page"))}>
      <Pencil className="h-3.5 w-3.5" /> עריכה
    </button>
  ) : undefined);
  const ltr = (v?: string) => (v ? <span dir="ltr">{v}</span> : <NotEntered />);

  return (
    <>
      {isOwner && <StartWork p={p} missing={missing} unsent={unsent} onChanged={onChanged} />}
      {canEdit && <ResumeForm p={p} prominent={!!startEditing} />}

      <Section title="פרטי העסק" actions={edit("bl_business")}>
        <Rows rows={[
          ["סוג", "תוכנית בטיחות לרישוי עסקים"],
          ["מהות העסק", show(d.business_kind)],
          ["שם מרכז מסחרי", show(d.mall_name)],
          ["מס' תיק רישוי", ltr(d.licence_file_no)],
          ["מספר מידע", ltr(d.info_no)],
          ["מס' תיק בניין", ltr(d.building_file_no)],
          ["גוש / חלקה", <span key="g" dir="auto">{[d.gush, d.helka].map((x) => x ?? "–").join(" / ")}</span>],
        ]} />
      </Section>

      <Section title="כתובת העסק" actions={edit("bl_address")}>
        <Rows rows={[
          ["כתובת", p.site_address ?? <NotEntered />],
          ["שכונה", show(d.neighborhood)],
          ["מס' חנות", show(d.shop_no)],
          ["קומה", show(d.floor_in_building)],
          ["קומות בבניין", show(d.building_floors)],
          ["טלפון בעסק", ltr(d.business_phone)],
        ]} />
      </Section>

      <Section title="נתונים לרשיון" actions={edit("bl_data")}>
        <Rows rows={[
          ['שטח מבוקש (מ"ר)', show(d.area_m2)],
          ['סה"כ תפוסת קהל', show(d.occupancy)],
          ["מס' עובדים", show(d.employees)],
        ]} />
      </Section>

      <Section title="בעל העסק" actions={edit("bl_owner")}>
        <Rows rows={[
          ["שם", show(d.owner_name)],
          ["ח.פ / ע.מ", ltr(d.client_number)],
          ["כתובת פרטית", show(d.owner_address)],
          ["טלפון", ltr(d.owner_phone)],
        ]} />
      </Section>

      <Section title="טבלת שטחים" actions={edit("bl_areas")}>
        {(d.areas ?? []).length === 0 ? <p className="text-sm text-muted-foreground">לא הוזן. המשרד ימלא מתוכנית האדריכל.</p> : (
          <ul className="space-y-1 text-sm">
            {(d.areas ?? []).map((r, i) => (
              <li key={i}>{[r.floor, r.use].filter(Boolean).join(" · ") || "—"}{typeof r.area === "number" ? ` · ${r.area.toLocaleString("he-IL")} מ"ר` : ""}{r.vent ? ` · אוורור ${VENT_LABEL[r.vent]}` : ""}</li>
            ))}
            {total !== null && <li className="font-bold">סה"כ {total.toLocaleString("he-IL")} מ"ר</li>}
          </ul>
        )}
      </Section>

      <Section title="מלל חופשי" actions={edit("notes")}>
        <p className="whitespace-pre-wrap text-sm" dir="auto">{p.notes ?? <span className="text-muted-foreground">אין</span>}</p>
      </Section>

      <FilesOverview files={files} />
    </>
  );
}
