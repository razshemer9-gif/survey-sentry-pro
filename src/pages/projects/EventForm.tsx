/**
 * The event opening form (form 2, owner 7.12.2026).
 *
 * Quick on a phone: a field shows only when it applies (the products chosen,
 * an answer above it), several elements of one type are rows with "+ הוסף עוד",
 * and every answer that may stay open has a "לא ידוע" beside it. Nothing is
 * pre-chosen: an empty field is "not entered yet", never "no". No calculations
 * here; the office computes.
 *
 * The officials are not here: they live in their own table (PartiesEditor).
 */
import { useState } from "react";
import { CircleAlert, Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Check, ChoiceGroup, DateInput, Field, FieldPair, Hint } from "@/components/ds";
import type { EventDetails, EventElement, FacilityType, Maybe, Placement, YesNoUnknown } from "@/lib/projects/api";
import {
  ACTIVITY_LABEL, AUDIENCE_LABEL, COUNTED, DIMENSIONED, FACILITIES, FACILITY_LABEL, LICENSING, MULTI_ROW, STANDARDS,
  SURROUNDINGS_LABEL, UNKNOWN, asksCash, dayNightOf, exitsRequired, exitsShort, FENCE_LABEL, TRANSPORT_LABEL, nextElementId, suggestedLicensing, toggleFacility, wantsBinder, wantsPlan,
  withGenerators,
} from "@/lib/projects/eventForm";
import { cn } from "@/lib/utils";
import { PLACEMENTS, type FormValue } from "./DetailsForm";

export type EfSection =
  | "products" | "event" | "licensing" | "elements" | "activities" | "crowd" | "power" | "services" | "surroundings"
  | "site_visit" | "plan" | "notes";

export const EF_TITLE: Record<EfSection, string> = {
  products: "מה מזמינים", event: "פרטי האירוע", licensing: "רישוי ותקנים", elements: "מתקנים ואלמנטים הנדסיים",
  activities: "פעילויות מיוחדות", crowd: "קהל, כניסות ויציאות", power: "חשמל ותאורה", surroundings: "סביבת האירוע",
  plan: "מיקומים בתוכנית", notes: "מלל חופשי", services: "שירותים והגעה", site_visit: "ביקור בשטח",
};

/** The sections a project shows, in order, by the products chosen. */
export function sectionsOf(d: EventDetails): EfSection[] {
  const s: EfSection[] = ["products", "event", "licensing", "elements", "activities", "crowd", "power"];
  if (wantsBinder(d)) s.push("services");
  s.push("surroundings");
  if (wantsBinder(d)) s.push("site_visit");
  if (wantsPlan(d)) s.push("plan");
  s.push("notes");
  return s;
}

const Required = () => <span className="text-red-600" aria-label="חובה"> *</span>;

const YNU = [
  { value: "yes" as const, label: "כן" },
  { value: "no" as const, label: "לא" },
  { value: UNKNOWN, label: "לא ידוע" },
];

/** "לא ידוע" beside a box: on, the box empties and the answer is an explicit unknown. */
export function UnknownChip({ on, onToggle }: { on: boolean; onToggle: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      onClick={() => onToggle(!on)}
      className="ds-choice shrink-0 justify-center whitespace-nowrap px-3 text-[13px]"
    >
      לא ידוע
    </button>
  );
}

/** A whole number, or "לא ידוע". Empty = not entered. */
export function NumberBox({ value, onChange, unknown = true, placeholder = "מספר", max = 1_000_000, decimals }: {
  value: Maybe<number> | undefined; onChange: (v: Maybe<number> | undefined) => void; unknown?: boolean;
  placeholder?: string; max?: number; decimals?: boolean;
}) {
  const isUnknown = value === UNKNOWN;
  const [text, setText] = useState(typeof value === "number" ? String(value) : "");
  return (
    <div className="flex items-center gap-2">
      <Input
        inputMode={decimals ? "decimal" : "numeric"}
        dir="ltr"
        className="min-w-0 flex-1 text-right"
        placeholder={isUnknown ? "לא ידוע" : placeholder}
        disabled={isUnknown}
        value={isUnknown ? "" : text}
        onChange={(ev) => {
          const raw = ev.target.value.replace(decimals ? /[^\d.]/g : /[^\d]/g, "").slice(0, 9);
          setText(raw);
          const n = Number(raw);
          onChange(raw === "" || !Number.isFinite(n) ? undefined : Math.min(n, max));
        }}
      />
      {unknown && <UnknownChip on={isUnknown} onToggle={(on) => { setText(""); onChange(on ? UNKNOWN : undefined); }} />}
    </div>
  );
}

/** A time (HH:MM), or "לא ידוע". */
function TimeBox({ value, onChange, label }: { value: Maybe<string> | undefined; onChange: (v: Maybe<string> | undefined) => void; label: string }) {
  const isUnknown = value === UNKNOWN;
  return (
    <div className="flex items-center gap-2">
      <Input
        type="time"
        dir="ltr"
        aria-label={label}
        className="min-w-0 flex-1"
        disabled={isUnknown}
        value={isUnknown ? "" : value ?? ""}
        onChange={(ev) => onChange(ev.target.value || undefined)}
      />
      <UnknownChip on={isUnknown} onToggle={(on) => onChange(on ? UNKNOWN : undefined)} />
    </div>
  );
}

/** Several of a list; "none" stands alone, "לא ידוע" replaces the list. */
function SetPicker<T extends string>({ value, options, onChange, none, unknown = true, suggested = [] }: {
  value: T[] | "unknown" | undefined;
  options: { value: T; label: string }[];
  onChange: (v: T[] | "unknown" | undefined) => void;
  none?: T;
  unknown?: boolean;
  suggested?: string[];
}) {
  const list = Array.isArray(value) ? value : [];
  const isUnknown = value === UNKNOWN;
  const set = (v: T, on: boolean) => {
    let next = list.filter((x) => x !== v && (v === none ? false : x !== none));
    if (on) next = v === none ? [v] : [...next, v];
    const order = (x: T) => options.findIndex((o) => o.value === x);
    onChange(next.length ? next.sort((a, b) => order(a) - order(b)) : undefined);
  };
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
        {options.map((o) => (
          <Check key={o.value} checked={list.includes(o.value)} disabled={isUnknown} onChange={(on) => set(o.value, on)}>
            {o.label}
            {suggested.includes(o.value) && !list.includes(o.value) && (
              <span className="ms-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">מוצע</span>
            )}
          </Check>
        ))}
        {none && (
          <Check checked={list.includes(none)} disabled={isUnknown} onChange={(on) => set(none, on)}>אין</Check>
        )}
      </div>
      {unknown && (
        <div className="flex">
          <UnknownChip on={isUnknown} onToggle={(on) => onChange(on ? UNKNOWN : undefined)} />
        </div>
      )}
    </div>
  );
}

const opts = <K extends string>(labels: Record<K, string>, skip: string[] = []) =>
  (Object.keys(labels) as K[]).filter((k) => !skip.includes(k)).map((k) => ({ value: k, label: labels[k] }));

const PLACE = [
  { value: "marked" as Placement, label: "סימנתי" },
  { value: "you_place" as Placement, label: "המשרד ימקם" },
  { value: "none" as Placement, label: "לא לשרטט" },
];

/** One screen of the wizard inside a section: a part of "event", or the picker / one facility type of "elements". */
export type EventPart =
  | "general" | "dates" | "hours" | "audience" | "entry" | "program" | "picker" | "lic_items" | "lic_standards" | FacilityType
  | `${FacilityType}#${string}`;

export function EventForm({ value, onChange, isOwner, sections, part }: {
  value: FormValue;
  onChange: (v: FormValue) => void;
  isOwner: boolean;
  /** Only these sections (editing one category from the summary). Default: all that apply. */
  sections?: EfSection[];
  /** Only this part of the one section shown (a wizard screen). */
  part?: EventPart;
}) {
  const b = value.base;
  const e = value.event;
  const setB = (patch: Partial<FormValue["base"]>) => onChange({ ...value, base: { ...b, ...patch } });
  const setE = (patch: Partial<EventDetails>) => onChange({ ...value, event: { ...e, ...patch } });
  const setEvent = (next: EventDetails) => onChange({ ...value, event: next });
  const show = (s: EfSection) => (sections ?? sectionsOf(e)).includes(s) && sectionsOf(e).includes(s);
  const binder = wantsBinder(e);
  const plan = wantsPlan(e);
  const one = !!sections && sections.length === 1;
  const Head = ({ s }: { s: EfSection }) => (one ? null : <h3 className="pt-2 text-[15px] font-bold">{EF_TITLE[s]}</h3>);

  return (
    <>
      {show("products") && (
        <>
          <Head s="products" />
          <Field label={<>מה מזמינים?<Required /></>} hint="שניהם: התוכנית והאוגדן נבדקים יחד, ואין אישור סופי כשיש ביניהם סתירה.">
            <div className="grid grid-cols-2 gap-2">
              <Check variant="tile" checked={plan} onChange={(on) => setE({ products: { ...e.products, plan: on } })}>תוכנית בטיחות</Check>
              <Check variant="tile" checked={binder} onChange={(on) => setE({ products: { ...e.products, binder: on } })}>אוגדן בטיחות</Check>
            </div>
          </Field>
        </>
      )}

      {show("event") && <EventSection value={value} setB={setB} setE={setE} binder={binder} part={part} />}

      {show("licensing") && (
        <>
          <Head s="licensing" />
          {(!part || part === "lic_items") && (
          <Field label={<>פריטי רישוי<Required /></>} hint='"מוצע" = לפי מה שסומן בטופס. שום פריט לא חל לפני שבודקים.'>
            <SetPicker
              value={e.licensing as string[] | "unknown" | undefined}
              options={LICENSING.map((l) => ({ value: l.code, label: l.label }))}
              suggested={suggestedLicensing(e, b.expected_attendance)}
              onChange={(v) => setE({ licensing: v, ...(isOwner ? {} : { licensing_confirmed: undefined }) })}
            />
            {Array.isArray(e.licensing) && e.licensing.includes("other") && (
              <Input value={e.licensing_other ?? ""} maxLength={300} placeholder="איזה פריט?" onChange={(ev) => setE({ licensing_other: ev.target.value || undefined })} />
            )}
          </Field>
          )}
          {(!part || part === "lic_standards") && <>
          <Field label="תקנים">
            <SetPicker
              value={e.standards as string[] | "unknown" | undefined}
              options={STANDARDS.map((s) => ({ value: s.code, label: s.label }))}
              onChange={(v) => setE({ standards: v, ...(isOwner ? {} : { licensing_confirmed: undefined }) })}
            />
          </Field>
          {isOwner ? (
            <Check variant="tile" checked={e.licensing_confirmed === "yes"} onChange={(on) => setE({ licensing_confirmed: on ? "yes" : undefined })}
              description="נדרש לפני אישור סופי. שינוי של העובד ברשימה מבטל את הסימון.">
              בדקתי את פריטי הרישוי והתקנים לאירוע הזה
            </Check>
          ) : (
            <Hint>{e.licensing_confirmed === "yes" ? "המשרד בדק ואישר את פריטי הרישוי." : "המשרד יבדוק את פריטי הרישוי לפני האישור הסופי."}</Hint>
          )}
          </>}
        </>
      )}

      {show("elements") && (
        <>
          <Head s="elements" />
          <ElementsSection e={e} setEvent={setEvent} only={part} />
        </>
      )}

      {show("activities") && (
        <>
          <Head s="activities" />
          <Field label="פעילויות מיוחדות">
            <SetPicker
              value={e.activities}
              options={opts(ACTIVITY_LABEL, ["none"]) as { value: "fireworks" | "laser" | "open_fire" | "smoke" | "drones"; label: string }[]}
              none={"none" as never}
              onChange={(v) => setE({ activities: v as EventDetails["activities"] })}
            />
          </Field>
          <Field label={<>בר / מכירת אלכוהול<Required /></>}>
            <ChoiceGroup label="בר" value={e.bar} onChange={(v) => setE({ bar: v })} options={YNU} clearable />
          </Field>
          {e.bar === "yes" && (
            <Field label="כמה ברים"><NumberBox value={e.bars} max={200} onChange={(v) => setE({ bars: v })} /></Field>
          )}
          {asksCash(e) && (
            <Field label="פדיון במזומן של 50,000 ₪ ומעלה?" hint="מכל המכירות באירוע יחד.">
              <ChoiceGroup label="פדיון במזומן" clearable value={e.cash_50k} onChange={(v) => setE({ cash_50k: v })} options={YNU} />
            </Field>
          )}
        </>
      )}

      {show("crowd") && (
        <>
          <Head s="crowd" />
          <FieldPair>
            <Field label="כניסות"><NumberBox value={e.entrances} max={200} onChange={(v) => setE({ entrances: v })} /></Field>
            <Field label="יציאות"><NumberBox value={e.exits} max={200} onChange={(v) => setE({ exits: v })} /></Field>
          </FieldPair>
          <ExitsRule attendance={b.expected_attendance} planned={e.exits} />
          <Field label={<>יוצבו מושבים?<Required /></>}>
            <ChoiceGroup label="מושבים" value={e.seats} onChange={(v) => setE({ seats: v })} options={YNU} clearable />
          </Field>
          {e.seats === "yes" && (
            <>
              <Field label="כמה מושבים"><NumberBox value={e.seats_count} onChange={(v) => setE({ seats_count: v })} /></Field>
              <Field label="סוג">
                <ChoiceGroup
                  label="סוג מושבים"
                  layout="wrap"
                  clearable
                  value={e.seat_type}
                  onChange={(v) => setE({ seat_type: v })}
                  options={[
                    { value: "chairs" as const, label: "כיסאות" }, { value: "benches" as const, label: "ספסלים" },
                    { value: "picnic" as const, label: "פיקניק" }, { value: UNKNOWN, label: "לא ידוע" },
                  ]}
                />
              </Field>
              <Field label="קבועים או ניידים">
                <ChoiceGroup
                  label="קבועים או ניידים"
                  layout="wrap"
                  clearable
                  value={e.seat_fixed}
                  onChange={(v) => setE({ seat_fixed: v })}
                  options={[
                    { value: "fixed" as const, label: "קבועים" }, { value: "movable" as const, label: "ניידים" },
                    { value: "both" as const, label: "גם וגם" }, { value: UNKNOWN, label: "לא ידוע" },
                  ]}
                />
              </Field>
            </>
          )}
        </>
      )}

      {show("power") && (
        <>
          <Head s="power" />
          <Field label={<>מספר גנרטורים<Required /></>} hint="אין גנרטורים? כתבו 0.">
            <NumberBox value={e.generators} max={50} onChange={(v) => setEvent(withGenerators(e, v))} />
          </Field>
          {plan && typeof e.generators === "number" && e.generators > 0 && (
            <div className="space-y-2.5 rounded-2xl border border-border/70 p-3">
              <p className="text-[13px] font-bold">המיקום מסומן בתוכנית?<Required /></p>
              {Array.from({ length: e.generators }, (_, i) => (
                <div key={i} className="flex items-center gap-3">
                  <span className="w-20 shrink-0 text-sm font-semibold">גנרטור {i + 1}</span>
                  <ChoiceGroup
                    label={`גנרטור ${i + 1}`}
                    className="flex-1"
                    value={e.generators_marked?.[i]}
                    onChange={(v) => {
                      const m = [...(e.generators_marked ?? [])];
                      while (m.length < i) m.push(undefined as never);
                      m[i] = v as "yes" | "no";
                      setE({ generators_marked: m });
                    }}
                    options={[{ value: "yes" as const, label: "מסומן" }, { value: "no" as const, label: "לא מסומן" }]}
                  />
                </div>
              ))}
              {e.generators_marked?.includes("no") && <Hint>המשרד יציע מיקום וישאל לפני שמשרטטים.</Hint>}
            </div>
          )}
          <Field label={<>תאורת חירום<Required /></>}>
            <ChoiceGroup
              label="תאורת חירום"
              clearable
              value={e.emergency_lighting === "yes" ? "needed" : e.emergency_lighting === "no" ? "not_needed" : e.emergency_lighting}
              onChange={(v) => setE({ emergency_lighting: v })}
              options={[
                { value: "needed" as const, label: "נדרשת" }, { value: "not_needed" as const, label: "לא נדרשת" },
                { value: UNKNOWN, label: "לא ידוע" },
              ]}
            />
          </Field>
        </>
      )}

      {show("services") && (
        <>
          <Head s="services" />
          <Field label="תאי שירותים" hint="כמה יוצבו או קיימים במקום. המשרד בודק אם מספיק.">
            {e.toilets === UNKNOWN ? (
              <div className="flex"><UnknownChip on onToggle={() => setE({ toilets: undefined })} /></div>
            ) : (
              <div className="space-y-2">
                <FieldPair>
                  <label className="space-y-1">
                    <span className="text-xs text-muted-foreground">סה"כ</span>
                    <NumberBox unknown={false} max={2000} value={e.toilets?.count}
                      onChange={(v) => setE({ toilets: { ...(e.toilets as object), count: v as number | undefined } })} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-muted-foreground">מתוכם נגישים</span>
                    <NumberBox unknown={false} max={2000} value={e.toilets?.accessible}
                      onChange={(v) => setE({ toilets: { ...(e.toilets as object), accessible: v as number | undefined } })} />
                  </label>
                </FieldPair>
                <div className="flex"><UnknownChip on={false} onToggle={() => setE({ toilets: UNKNOWN })} /></div>
              </div>
            )}
          </Field>
          <Field label="איך הקהל מגיע">
            <SetPicker
              value={e.transport}
              options={opts(TRANSPORT_LABEL, ["none"]) as { value: "parking" | "public" | "shuttles"; label: string }[]}
              none={"none" as never}
              onChange={(v) => setE({ transport: v as EventDetails["transport"] })}
            />
          </Field>
        </>
      )}

      {show("surroundings") && (
        <>
          <Head s="surroundings" />
          <Field label="גדר המתחם">
            <ChoiceGroup
              label="גדר המתחם"
              layout="wrap"
              clearable
              value={e.fence}
              onChange={(v) => setE({ fence: v })}
              options={[...opts(FENCE_LABEL), { value: UNKNOWN, label: "לא ידוע" }] as { value: "fixed" | "temporary" | "both" | "none" | "unknown"; label: string }[]}
            />
          </Field>
          <Field label="ליד האירוע יש…">
            <SetPicker
              value={e.surroundings}
              options={opts(SURROUNDINGS_LABEL, ["none"]) as { value: "water" | "hazmat" | "emergency_station" | "heritage"; label: string }[]}
              none={"none" as never}
              onChange={(v) => setE({ surroundings: v as EventDetails["surroundings"] })}
            />
          </Field>
        </>
      )}

      {show("site_visit") && (
        <>
          <Head s="site_visit" />
          <Field label="היית בשטח?" hint="סקר הסיכונים נשען על מה שנכתב כאן. המשרד לא ממציא ממצאים מהשטח.">
            <ChoiceGroup
              label="ביקור בשטח"
              clearable
              value={e.site_visit?.visited}
              onChange={(v) => setE({ site_visit: { ...e.site_visit, visited: v } })}
              options={[{ value: "yes" as const, label: "כן" }, { value: "no" as const, label: "עוד לא" }]}
            />
          </Field>
          {e.site_visit?.visited === "yes" && (
            <Field label="מתי">
              <DateInput value={e.site_visit?.date} onChange={(v) => setE({ site_visit: { ...e.site_visit, date: v || undefined } })} />
            </Field>
          )}
          <Field label={e.site_visit?.visited === "yes" ? "מה ראית" : "מה ידוע על השטח"}>
            <Textarea
              rows={4}
              maxLength={3000}
              className="text-base"
              value={e.site_visit?.notes ?? ""}
              placeholder="מפגעים, בורות, כבלים, מדרגות, חניה לא מוסדרת, מכשולים בדרכי היציאה…"
              onChange={(ev) => setE({ site_visit: { ...e.site_visit, notes: ev.target.value || undefined } })}
            />
          </Field>
          {wantsPlan(e) && <Hint>צילומים מהשטח: במסך "הוראות שרטוט".</Hint>}
        </>
      )}

      {show("plan") && (
        <>
          <Head s="plan" />
          <div className="space-y-3">
            <Hint>"סימנתי" = מסומן בהוראות השרטוט. אם לא יודעים, "המשרד ימקם".</Hint>
            {PLACEMENTS.map((pl) => {
              const v = e[pl.key] as Placement | undefined;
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
                  <p className="text-[13px] font-semibold">{pl.label}<Required /></p>
                  <ChoiceGroup
                    label={pl.label}
                    value={v}
                    onChange={(nv) => setE({ [pl.key]: nv } as Partial<EventDetails>)}
                    options={isOwner ? PLACE : PLACE.filter((o) => o.value !== "none")}
                  />
                </div>
              );
            })}
          </div>
        </>
      )}

      {show("notes") && (
        <>
          <Head s="notes" />
          <Field label="מלל חופשי">
            <Textarea
              rows={3}
              maxLength={20000}
              value={b.notes ?? ""}
              onChange={(ev) => setB({ notes: ev.target.value.trim() ? ev.target.value : null })}
              placeholder="כל מה שחשוב לדעת על האירוע"
              className="text-base"
            />
          </Field>
        </>
      )}
    </>
  );
}

function EventSection({ value, setB, setE, binder, part }: {
  value: FormValue;
  setB: (p: Partial<FormValue["base"]>) => void;
  setE: (p: Partial<EventDetails>) => void;
  binder: boolean;
  part?: EventPart;
}) {
  const at = (x: EventPart) => !part || part === x;
  const b = value.base;
  const e = value.event;
  const [attendance, setAttendance] = useState(b.expected_attendance?.toString() ?? "");
  const mode = e.date_mode === "date" || !e.date_mode ? "single" : e.date_mode;
  const hours = e.hours === UNKNOWN ? null : e.hours ?? {};
  const suggestedDN = hours ? dayNightOf(hours.from === UNKNOWN ? undefined : hours.from, hours.to === UNKNOWN ? undefined : hours.to) : null;
  const DN = { day: "יום", night: "לילה", both: "יום ולילה" } as const;
  const dates = e.dates ?? [];

  return (
    <>
      {!part && <h3 className="pt-2 text-[15px] font-bold">פרטי האירוע</h3>}
      {at("general") && <>
      <Field label={<>שם האירוע<Required /></>}>
        <Input value={b.title} maxLength={200} onChange={(ev) => setB({ title: ev.target.value })} placeholder="למשל: פסטיבל קיץ בפארק" />
      </Field>
      <Field label={<>מיקום<Required /></>} hint="רחוב, מספר, עיר. בלי תוכנית בסיס, הכתובת היא מה שמשרטטים לפיו.">
        <Input value={b.site_address ?? ""} maxLength={500} placeholder="רחוב, מספר, עיר"
          onChange={(ev) => setB({ site_address: ev.target.value.trim() ? ev.target.value : null })} />
      </Field>
      {binder && (
        <Field label="איפה בדיוק" hint="משפט אחד, כמו שייכתב במכתב שבאוגדן. לא חובה.">
          <Input value={e.venue_desc ?? ""} maxLength={300} placeholder="למשל: בתוך המתחם המגודר של הפארק"
            onChange={(ev) => setE({ venue_desc: ev.target.value || undefined })} />
        </Field>
      )}
      </>}
      {binder && at("program") && (
        <Field label="תוכנית האירוע" hint="מי מופיע ומה קורה, בכמה מילים. לא חובה.">
          <Textarea rows={4} maxLength={1000} className="text-base" value={e.program ?? ""}
            onChange={(ev) => setE({ program: ev.target.value || undefined })} />
        </Field>
      )}
      {at("dates") && (
      <Field label={<>מועד<Required /></>}>
        <ChoiceGroup
          label="מועד"
          layout="wrap"
          value={mode}
          onChange={(v) => {
            const m = v ?? "single";
            setE({ date_mode: m === "single" ? undefined : m });
            if (m === "multi_year") setB({ event_date: null });
          }}
          options={[
            { value: "single" as const, label: "יום אחד" }, { value: "range" as const, label: "כמה ימים רצופים" },
            { value: "multi" as const, label: "תאריכים שונים" }, { value: "multi_year" as const, label: "רב שנתית" },
          ]}
        />
        {mode === "single" && <DateInput value={b.event_date ?? undefined} onChange={(v) => setB({ event_date: v || null })} />}
        {mode === "range" && (
          <FieldPair>
            <DateInput placeholder="מתאריך" value={b.event_date ?? undefined} onChange={(v) => setB({ event_date: v || null })} />
            <DateInput placeholder="עד תאריך" value={e.date_to} onChange={(v) => setE({ date_to: v || undefined })} />
          </FieldPair>
        )}
        {mode === "multi" && (
          <div className="space-y-2">
            {dates.map((d, i) => (
              <div key={i} className="flex items-center gap-2">
                <DateInput className="flex-1" value={d} onChange={(v) => {
                  const next = dates.map((x, j) => (j === i ? v : x)).filter(Boolean);
                  setE({ dates: next.length ? next : undefined });
                  setB({ event_date: [...next].sort()[0] ?? null });
                }} />
                <button type="button" aria-label="הסרת תאריך" className="grid h-11 w-11 place-items-center text-muted-foreground"
                  onClick={() => {
                    const next = dates.filter((_, j) => j !== i);
                    setE({ dates: next.length ? next : undefined });
                    setB({ event_date: [...next].sort()[0] ?? null });
                  }}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
            <AddButton onClick={() => setE({ dates: [...dates, ""] })}>הוסף תאריך</AddButton>
          </div>
        )}
      </Field>
      )}
      {at("hours") && <>
      <Field label="שעות">
        {e.hours === UNKNOWN ? (
          <div className="flex"><UnknownChip on onToggle={() => setE({ hours: undefined })} /></div>
        ) : (
          <div className="space-y-2">
            <FieldPair>
              <Input type="time" dir="ltr" aria-label="משעה" value={typeof hours?.from === "string" && hours.from !== UNKNOWN ? hours.from : ""}
                onChange={(ev) => setE({ hours: { ...hours, from: ev.target.value || undefined } })} />
              <Input type="time" dir="ltr" aria-label="עד שעה" value={typeof hours?.to === "string" && hours.to !== UNKNOWN ? hours.to : ""}
                onChange={(ev) => setE({ hours: { ...hours, to: ev.target.value || undefined } })} />
            </FieldPair>
            <div className="flex"><UnknownChip on={false} onToggle={() => setE({ hours: UNKNOWN })} /></div>
          </div>
        )}
      </Field>
      <Field label={<>יום / לילה<Required /></>}>
        <ChoiceGroup
          label="יום או לילה"
          layout="wrap"
          clearable
          value={e.day_night}
          onChange={(v) => setE({ day_night: v })}
          options={[
            { value: "day" as const, label: "יום" }, { value: "night" as const, label: "לילה" },
            { value: "both" as const, label: "יום ולילה" }, { value: UNKNOWN, label: "לא ידוע" },
          ]}
        />
        {suggestedDN && e.day_night !== suggestedDN && (
          <button type="button" className="text-start text-[13px] font-semibold text-primary" onClick={() => setE({ day_night: suggestedDN })}>
            לפי השעות: {DN[suggestedDN]}. לבחור?
          </button>
        )}
      </Field>
      {binder && (
        <Field label="פתיחת שערים">
          <TimeBox label="שעת פתיחת שערים" value={e.gate_open} onChange={(v) => setE({ gate_open: v })} />
        </Field>
      )}
      </>}
      {at("audience") && <>
      <Field label={<>תפוסת קהל מתוכננת<Required /></>} hint="המספר שהמפיק מתכנן. המשרד מחשב כמה המקום מכיל ומתריע.">
        <Input inputMode="numeric" dir="ltr" className="text-right" placeholder="מספר" value={attendance}
          onChange={(ev) => {
            const v = ev.target.value.replace(/[^\d]/g, "").slice(0, 7);
            setAttendance(v);
            setB({ expected_attendance: v ? Number(v) : null });
          }} />
      </Field>
      <Field label="כמות קהל לפי שימוש" hint="רק אם יש כמה שימושים, למשל: אירועים 3,000 / ספורט 1,200">
        <Input value={e.uses ?? ""} maxLength={500} onChange={(ev) => setE({ uses: ev.target.value || undefined })} />
      </Field>
      {binder && (
        <Field label="אופי הקהל">
          <SetPicker value={e.audience_profile} options={opts(AUDIENCE_LABEL)} onChange={(v) => setE({ audience_profile: v })} />
        </Field>
      )}
      </>}
      {at("entry") && <>
      <Field label="כניסה">
        <ChoiceGroup
          label="כניסה"
          layout="wrap"
          clearable
          value={e.entry}
          onChange={(v) => setE({ entry: v })}
          options={[
            { value: "free" as const, label: "חופשית" }, { value: "tickets" as const, label: "בכרטיסים" },
            { value: "registration" as const, label: "בהרשמה" }, { value: UNKNOWN, label: "לא ידוע" },
          ]}
        />
      </Field>
      {e.entry === "tickets" && (
        <Field label="מכירת כרטיסים במקום">
          <ChoiceGroup label="מכירה במקום" clearable value={e.onsite_sales} onChange={(v) => setE({ onsite_sales: v as YesNoUnknown })} options={YNU} />
        </Field>
      )}
      {binder && (
        <Field label="מופעים ביום">
          <NumberBox value={e.shows_per_day} max={50} onChange={(v) => setE({ shows_per_day: v })} />
        </Field>
      )}
      </>}
    </>
  );
}

/** Fewer exits planned than the mandatory rule asks: a plain red line, never a choice. */
export function ExitsShort({ planned, required }: { planned: number; required: number }) {
  return (
    <p className="flex items-start gap-1.5 text-sm font-bold text-destructive">
      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      חסרות יציאות: מתוכננות {planned}, חובה לפחות {required}
    </p>
  );
}

/** Under the exits box: the one mandatory number, and a red line when fewer are planned. */
function ExitsRule({ attendance, planned }: { attendance: number | null | undefined; planned: unknown }) {
  const required = exitsRequired(attendance);
  const short = exitsShort(attendance, planned);
  if (short) return <ExitsShort {...short} />;
  if (required === null) return <Hint>כמה מתוכננות כרגע.</Hint>;
  return <Hint>חובה לפחות {required} יציאות ל-{attendance!.toLocaleString("he-IL")} איש.</Hint>;
}

function AddButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-11 items-center gap-1.5 text-sm font-bold text-primary">
      <Plus className="h-4 w-4" /> {children}
    </button>
  );
}

function ElementsSection({ e, setEvent, only: onlyPart }: { e: EventDetails; setEvent: (d: EventDetails) => void; only?: EventPart }) {
  // A wizard screen: the picker, one facility type, or one element of a type with several ("stage#ST-2").
  const [only, rowId] = (onlyPart ?? "").split("#") as [string, string | undefined];
  const facilities = e.facilities;
  const list = Array.isArray(facilities) ? facilities : [];
  const elements = e.elements ?? [];
  const isUnknown = facilities === UNKNOWN;

  const setRow = (id: string, patch: Partial<EventElement>) =>
    setEvent({ ...e, elements: elements.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  const removeRow = (id: string) => {
    const left = elements.filter((x) => x.id !== id);
    const removed = elements.find((x) => x.id === id);
    if (removed && !left.some((x) => x.type === removed.type)) setEvent(toggleFacility(e, removed.type, false));
    else setEvent({ ...e, elements: left.length ? left : undefined });
  };
  const addRow = (t: FacilityType) => setEvent({ ...e, elements: [...elements, { id: nextElementId(elements, t), type: t }] });

  return (
    <>
      {(!only || only === "picker") && (
      <Field label="מה יהיה באירוע?" hint={only ? "בכל סוג שתסמנו יהיה מסך משלו לפרטים." : undefined}>
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
          {FACILITIES.map((f) => (
            <Check key={f} checked={list.includes(f)} disabled={isUnknown} onChange={(on) => setEvent(toggleFacility(e, f, on))}>{FACILITY_LABEL[f]}</Check>
          ))}
          <Check checked={list.includes("none")} disabled={isUnknown} onChange={(on) => setEvent(toggleFacility(e, "none", on))}>אין</Check>
        </div>
        <div className="flex">
          <UnknownChip on={isUnknown} onToggle={(on) => setEvent({ ...e, facilities: on ? UNKNOWN : undefined, elements: on ? undefined : e.elements })} />
        </div>
      </Field>
      )}
      {only !== "picker" && FACILITIES.filter((f) => list.includes(f) && (!only || only === f)).map((t) => {
        const all = elements.filter((x) => x.type === t);
        const rows = rowId ? all.filter((x) => x.id === rowId) : all;
        const last = !rowId || all[all.length - 1]?.id === rowId;
        return (
          <div key={t} className={cn("space-y-2.5", !only && "rounded-2xl border border-border/70 p-3")}>
            {!only && <p className="text-[13px] font-bold">{FACILITY_LABEL[t]}</p>}
            {rows.map((row, i) => (
              <ElementRow key={row.id} row={row} index={all.length > 1 ? (rowId ? all.indexOf(row) + 1 : i + 1) : null} onChange={(p) => setRow(row.id, p)} onRemove={() => removeRow(row.id)} />
            ))}
            {MULTI_ROW.includes(t) && last && <AddButton onClick={() => addRow(t)}>הוסף עוד {FACILITY_LABEL[t]}</AddButton>}
          </div>
        );
      })}
    </>
  );
}

function ElementRow({ row, index, onChange, onRemove }: {
  row: EventElement; index: number | null; onChange: (p: Partial<EventElement>) => void; onRemove: () => void;
}) {
  const t = row.type;
  const dims = DIMENSIONED.includes(t);
  const dimsUnknown = dims && row.length === UNKNOWN && row.width === UNKNOWN && row.height === UNKNOWN;
  return (
    <div className={cn("space-y-2", index && "rounded-xl bg-muted/40 p-2.5")}>
      {index && (
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-muted-foreground" dir="ltr">{row.id}</span>
          <span className="flex-1" />
          <button type="button" aria-label="הסרה" className="grid h-9 w-9 place-items-center text-muted-foreground" onClick={onRemove}>
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      )}
      {dims && (
        <>
          {!dimsUnknown && (
            <div className="grid grid-cols-3 gap-2">
              {(["length", "width", "height"] as const).map((k) => (
                <label key={k} className="space-y-1">
                  <span className="text-xs text-muted-foreground">{k === "length" ? "אורך (מ')" : k === "width" ? "רוחב (מ')" : "גובה (מ')"}</span>
                  <NumberBox decimals unknown={false} max={500} placeholder="" value={row[k]} onChange={(v) => onChange({ [k]: v })} />
                </label>
              ))}
            </div>
          )}
          <div className="flex">
            <button
              type="button"
              role="checkbox"
              aria-checked={dimsUnknown}
              className="ds-choice px-3 text-[13px]"
              onClick={() => onChange(dimsUnknown
                ? { length: undefined, width: undefined, height: undefined }
                : { length: UNKNOWN, width: UNKNOWN, height: UNKNOWN })}
            >
              מידות לא ידועות
            </button>
          </div>
          {t === "stage" && (
            <Field label="גרמי מדרגות"><NumberBox value={row.stairs} max={20} onChange={(v) => onChange({ stairs: v })} /></Field>
          )}
        </>
      )}
      {(COUNTED.includes(t) || t === "food" || t === "tribune") && (
        <Field label="כמות"><NumberBox value={row.qty} max={1000} onChange={(v) => onChange({ qty: v })} /></Field>
      )}
      {t === "tribune" && (
        <>
          <Field label="מושבים בטריבונה"><NumberBox value={row.seats} onChange={(v) => onChange({ seats: v })} /></Field>
          <Field label="תוצרת חוץ?">
            <ChoiceGroup label="תוצרת חוץ" clearable value={row.foreign} onChange={(v) => onChange({ foreign: v })} options={YNU} />
          </Field>
        </>
      )}
      {t === "food" && (
        <Field label="גז או אש גלויה?">
          <ChoiceGroup label="גז" clearable value={row.gas} onChange={(v) => onChange({ gas: v })} options={YNU} />
        </Field>
      )}
      {(t === "exhibit" || t === "other") && (
        <Input value={row.desc ?? ""} maxLength={300} placeholder="מה זה?" onChange={(ev) => onChange({ desc: ev.target.value || undefined })} />
      )}
      <Input value={row.notes ?? ""} maxLength={500} placeholder="הערות (לא חובה)" onChange={(ev) => onChange({ notes: ev.target.value || undefined })} />
    </div>
  );
}
