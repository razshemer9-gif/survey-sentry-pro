/**
 * The required details of a mass event, and free text.
 *
 * The items are the lines of the company intake form
 * (אירועים המוניים/_SYSTEM/references/intake-form.md), nothing more. An empty
 * field stays empty ("לא ידוע"), never guessed; the project simply cannot go
 * for drawing until the required ones are filled (the database checks this).
 *
 * Two stores behind one form: the project's columns (name, address, date,
 * attendance, notes) and its `details` (the rest).
 */
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ChoiceGroup, DateInput, Field, Hint } from "@/components/ds";
import type { EventDetails, Placement, Project, ProjectDetails, YesNo } from "@/lib/projects/api";

export interface FormValue {
  base: ProjectDetails;
  event: EventDetails;
}

export function emptyForm(): FormValue {
  return { base: { title: "", site_address: null, event_date: null, expected_attendance: null, notes: null }, event: {} };
}

export function formOf(p: Project): FormValue {
  return {
    base: { title: p.title, site_address: p.site_address, event_date: p.event_date, expected_attendance: p.expected_attendance, notes: p.notes },
    event: { ...(p.details ?? {}) },
  };
}

const YES_NO = [
  { value: "yes" as YesNo, label: "כן" },
  { value: "no" as YesNo, label: "לא" },
];

const PLACE = [
  { value: "marked" as Placement, label: "סימנתי" },
  { value: "you_place" as Placement, label: "המשרד ימקם" },
  { value: "none" as Placement, label: "לא לשרטט" },
];

export const PLACEMENTS: { key: keyof EventDetails; label: string }[] = [
  { key: "place_hapak", label: 'חפ"ק' },
  { key: "place_aran", label: 'אר"ן' },
  { key: "place_ev_staging", label: "נקודת היערכות לרכב חירום (6×12 מ')" },
  { key: "place_info_point", label: "עמדת מידע וילדים אובדים" },
  { key: "place_crowd_buffer", label: "שטח ויסות קהל לפני הכניסה" },
];

const Required = () => <span className="text-red-600" aria-label="חובה"> *</span>;

export function DetailsForm({ value, onChange, showInstructionsHint, isOwner = false }: {
  value: FormValue; onChange: (v: FormValue) => void; showInstructionsHint?: boolean; isOwner?: boolean;
}) {
  const [attendance, setAttendance] = useState(value.base.expected_attendance?.toString() ?? "");
  const b = value.base;
  const e = value.event;
  const setB = (patch: Partial<ProjectDetails>) => onChange({ ...value, base: { ...b, ...patch } });
  const setE = (patch: Partial<EventDetails>) => onChange({ ...value, event: { ...e, ...patch } });
  const multiYear = e.date_mode === "multi_year";

  return (
    <>
      <Field label={<>שם האירוע<Required /></>}>
        <Input value={b.title} maxLength={200} onChange={(ev) => setB({ title: ev.target.value })} placeholder="למשל: פסטיבל קיץ בפארק" />
      </Field>
      <Field label={<>כתובת<Required /></>} hint="רחוב, מספר, עיר. בלי תוכנית בסיס, הכתובת המדויקת היא מה שמשרטטים לפיו.">
        <Input
          value={b.site_address ?? ""}
          maxLength={500}
          onChange={(ev) => setB({ site_address: ev.target.value.trim() ? ev.target.value : null })}
          placeholder="רחוב, מספר, עיר"
        />
      </Field>
      <Field label={<>מועד<Required /></>}>
        <ChoiceGroup
          label="מועד"
          value={multiYear ? "multi_year" : "date"}
          onChange={(v) => setE({ date_mode: v === "multi_year" ? "multi_year" : undefined })}
          options={[{ value: "date", label: "תאריך" }, { value: "multi_year", label: "תוכנית רב שנתית" }]}
        />
        {!multiYear && <DateInput value={b.event_date ?? undefined} onChange={(v) => setB({ event_date: v || null })} />}
      </Field>
      <Field label={<>כמות קהל<Required /></>}>
        <Input
          inputMode="numeric"
          dir="ltr"
          value={attendance}
          onChange={(ev) => {
            const v = ev.target.value.replace(/[^\d]/g, "").slice(0, 7);
            setAttendance(v);
            setB({ expected_attendance: v ? Number(v) : null });
          }}
          placeholder="מספר"
          className="text-right"
        />
      </Field>
      <Field label="כמות קהל לפי שימוש" hint="רק אם יש כמה שימושים, למשל: אירועים 3,000 / ספורט 1,200">
        <Input value={e.uses ?? ""} maxLength={500} onChange={(ev) => setE({ uses: ev.target.value || undefined })} />
      </Field>
      <Field label={<>יש במה?<Required /></>}>
        <ChoiceGroup label="יש במה" value={e.stage} onChange={(v) => setE({ stage: v })} options={YES_NO} />
        {e.stage === "yes" && (
          <Input
            value={e.stage_details ?? ""}
            maxLength={500}
            onChange={(ev) => setE({ stage_details: ev.target.value || undefined })}
            placeholder="מידות, גובה, ואיפה"
          />
        )}
      </Field>
      <Field label={<>כריזה<Required /></>}>
        <ChoiceGroup label="כריזה" value={e.pa} onChange={(v) => setE({ pa: v })} options={YES_NO} />
      </Field>
      <Field label={<>תאורת חירום<Required /></>}>
        <ChoiceGroup label="תאורת חירום" value={e.emergency_lighting} onChange={(v) => setE({ emergency_lighting: v })} options={YES_NO} />
      </Field>

      <div className="space-y-3 rounded-2xl border border-border/70 p-3">
        <p className="text-[13px] font-bold">איפה לשים?<Required /></p>
        <Hint>"סימנתי" = מסומן בהוראות השרטוט. אם לא יודעים, "המשרד ימקם".</Hint>
        {PLACEMENTS.map((pl) => {
          const v = e[pl.key] as Placement | undefined;
          // "לא לשרטט" may leave out an item the regulations require: the owner's decision alone.
          if (!isOwner && v === "none") {
            return (
              <div key={pl.key} className="space-y-1">
                <p className="text-[13px] font-semibold">{pl.label}</p>
                <p className="text-sm">לא לשרטט (החלטת המשרד)</p>
              </div>
            );
          }
          return (
            <div key={pl.key} className="space-y-1.5">
              <p className="text-[13px] font-semibold">{pl.label}</p>
              <ChoiceGroup
                label={pl.label}
                value={v}
                onChange={(nv) => setE({ [pl.key]: nv } as Partial<EventDetails>)}
                options={isOwner ? PLACE : PLACE.filter((o) => o.value !== "none")}
              />
              {isOwner && v === "none" && (
                <Hint>
                  ההחלטה נרשמת על שמך. אם התקנה מחייבת את הפריט לפי האירוע, המשרד לא ישמיט אותו בשקט: הוא יוצג כנקודה פתוחה וישאלו אותך.
                </Hint>
              )}
            </div>
          );
        })}
      </div>

      <Field label="מלל חופשי">
        <Textarea
          rows={4}
          maxLength={20000}
          value={b.notes ?? ""}
          onChange={(ev) => setB({ notes: ev.target.value.trim() ? ev.target.value : null })}
          placeholder="כל מה שחשוב לדעת על האירוע"
          className="text-base"
        />
      </Field>
      <Hint>
        <span className="text-red-600">*</span> חובה לפני שליחה לבדיקה. שדה שלא ידוע, השאירו ריק: אין צורך לנחש.
        {showInstructionsHint && " הוראות השרטוט (סימונים, צילומים) מוסיפים אחרי פתיחת הפרויקט."}
      </Hint>
    </>
  );
}

/** Trimmed values; nothing that was not typed. A date is dropped in multi-year mode. */
export function cleanForm(v: FormValue): FormValue {
  const t = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);
  const multi = v.event.date_mode === "multi_year";
  const event: EventDetails = { ...v.event };
  for (const k of ["uses", "stage_details", "instructions_text"] as const) {
    const s = t(event[k]);
    if (s) event[k] = s;
    else delete event[k];
  }
  if (event.stage !== "yes") delete event.stage_details;
  if (!multi) delete event.date_mode;
  return {
    base: { ...v.base, title: v.base.title.trim(), site_address: t(v.base.site_address), notes: t(v.base.notes), event_date: multi ? null : v.base.event_date },
    event,
  };
}
