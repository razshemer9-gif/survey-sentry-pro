/**
 * The rows of a project's summary, shared by every kind of project.
 *
 * A field nobody filled is not a problem to shout about: what is REQUIRED and missing has its own list at the top
 * of the page. So an empty field is quiet (grey, never red) and folded away: each group shows what was entered,
 * and one line says how many fields are still empty and opens them.
 */
import { isValidElement, useState } from "react";

export const Unk = () => (
  <span className="rounded bg-amber-100 px-1 font-semibold text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">לא ידוע</span>
);

export const NotEntered = () => <span className="font-normal text-muted-foreground">לא הוזן</span>;

const isEmpty = (v: React.ReactNode) => isValidElement(v) && v.type === NotEntered;

export function Rows({ rows }: { rows: [string, React.ReactNode][] }) {
  const [all, setAll] = useState(false);
  const empty = rows.filter(([, v]) => isEmpty(v)).length;
  const shown = all ? rows : rows.filter(([, v]) => !isEmpty(v));
  return (
    <div className="space-y-2">
      {shown.length > 0 && (
        <dl className="space-y-2">
          {shown.map(([k, v]) => (
            <div key={k} className="flex gap-3 text-sm">
              <dt className="w-32 shrink-0 text-muted-foreground">{k}</dt>
              <dd className="min-w-0 flex-1 whitespace-pre-wrap font-semibold" dir="auto">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {empty > 0 && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll((v) => !v)}
          className="-mx-1 flex min-h-9 items-center rounded-lg px-1 text-[13px] font-semibold text-muted-foreground underline decoration-dotted underline-offset-4"
        >
          {all ? "הסתרת השדות הריקים" : empty === 1 ? "עוד שדה ריק אחד" : `עוד ${empty} שדות ריקים`}
        </button>
      )}
    </div>
  );
}
