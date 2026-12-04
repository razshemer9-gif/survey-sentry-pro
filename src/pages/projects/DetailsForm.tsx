/**
 * The details of a mass event project. Every field but the name may stay
 * empty: an empty field is sent as "unknown" (null), never guessed.
 */
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DateInput, Field, Hint } from "@/components/ds";
import type { ProjectDetails } from "@/lib/projects/api";

export function emptyDetails(): ProjectDetails {
  return { title: "", site_address: null, event_date: null, expected_attendance: null, notes: null };
}

export function DetailsForm({ value, onChange }: { value: ProjectDetails; onChange: (d: ProjectDetails) => void }) {
  const [attendance, setAttendance] = useState(value.expected_attendance?.toString() ?? "");
  const set = (patch: Partial<ProjectDetails>) => onChange({ ...value, ...patch });
  return (
    <>
      <Field label="שם האירוע">
        <Input value={value.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} placeholder="למשל: פסטיבל קיץ בפארק" />
      </Field>
      <Field label="מקום / כתובת">
        <Input
          value={value.site_address ?? ""}
          maxLength={500}
          onChange={(e) => set({ site_address: e.target.value.trim() ? e.target.value : null })}
          placeholder="עיר, רחוב או שם המקום"
        />
      </Field>
      <Field label="תאריך האירוע">
        <DateInput value={value.event_date ?? undefined} onChange={(v) => set({ event_date: v || null })} />
      </Field>
      <Field label="מספר משתתפים צפוי" hint="אם לא ידוע, השאירו ריק">
        <Input
          inputMode="numeric"
          dir="ltr"
          value={attendance}
          onChange={(e) => {
            const v = e.target.value.replace(/[^\d]/g, "").slice(0, 7);
            setAttendance(v);
            set({ expected_attendance: v ? Number(v) : null });
          }}
          placeholder="לא ידוע"
        />
      </Field>
      <Field label="הערות">
        <Textarea
          rows={4}
          maxLength={20000}
          value={value.notes ?? ""}
          onChange={(e) => set({ notes: e.target.value.trim() ? e.target.value : null })}
          placeholder="מה חשוב לדעת: שערים, במה, חניות, דרישות מיוחדות"
        />
      </Field>
      <Hint>שדה ריק יסומן "לא ידוע". אין צורך לנחש.</Hint>
    </>
  );
}

export function cleanDetails(d: ProjectDetails): ProjectDetails {
  const t = (s: string | null) => (s && s.trim() ? s.trim() : null);
  return { ...d, title: d.title.trim(), site_address: t(d.site_address), notes: t(d.notes) };
}
