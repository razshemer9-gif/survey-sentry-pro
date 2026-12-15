import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Hint } from "@/components/ds";

/**
 * The notes and disclaimers of a general-safety report, as the editor
 * shows them.
 *
 * Two different things, depending on who is looking. The owner gets the
 * list to work on: every clause in a box, with the means to move it,
 * remove it, add another, and make the result what new reports start
 * with. Everybody else gets the same clauses as plain numbered text — all
 * of them, in full, exactly as they will print — and no control of any
 * kind. Not disabled controls: none, so there is nothing to wonder about
 * and nothing to find a way round. The database enforces the same rule
 * (supabase/clauses-lock); this is only what it looks like.
 */
export function SafetyClausesEditor({ drafts, canEdit, onChange, onSaveAsDefault }: {
  /** The clauses as the report holds them, blank lines included. */
  drafts: string[];
  /** True for the owner only: see lib/clause-lock. */
  canEdit: boolean;
  onChange: (next: string[]) => void;
  /** Makes this list the one every new report starts with. */
  onSaveAsDefault?: (clauses: string[]) => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);

  if (!canEdit) {
    return (
      <>
        <Hint>הסעיפים מופיעים בדוח במלואם. לצפייה בלבד: רק בעלים יכול לשנות אותם.</Hint>
        <ol className="space-y-2" data-testid="clauses-readonly">
          {drafts.filter((c) => c.trim()).map((clause, idx) => (
            <li key={idx} className="flex items-start gap-2 text-sm leading-relaxed">
              <span className="shrink-0 font-semibold text-muted-foreground">{idx + 1}.</span>
              <span className="flex-1" style={{ unicodeBidi: "plaintext" }}>{clause}</span>
            </li>
          ))}
        </ol>
      </>
    );
  }

  const swap = (a: number, b: number) => {
    const next = drafts.slice();
    [next[a], next[b]] = [next[b], next[a]];
    onChange(next);
  };

  return (
    <>
      <Hint>אפשר לערוך כל סעיף, למחוק, להוסיף ולשנות סדר. רק בעלים רואה את האפשרויות האלה.</Hint>

      <ul className="space-y-2">
        {drafts.map((clause, idx) => (
          <li key={idx} className="flex items-start gap-2">
            <span className="mt-2.5 shrink-0 text-sm font-semibold text-muted-foreground">{idx + 1}.</span>
            <Textarea
              rows={2}
              value={clause}
              aria-label={`סעיף ${idx + 1}`}
              onChange={(e) => {
                const next = drafts.slice();
                next[idx] = e.target.value;
                onChange(next);
              }}
              className="flex-1 text-sm leading-relaxed"
            />
            <div className="mt-1 flex shrink-0 flex-col items-center gap-0.5">
              <button
                type="button"
                aria-label={`העברת סעיף ${idx + 1} למעלה`}
                disabled={idx === 0}
                onClick={() => swap(idx - 1, idx)}
                className="px-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-30"
              >▲</button>
              <button
                type="button"
                aria-label={`העברת סעיף ${idx + 1} למטה`}
                disabled={idx === drafts.length - 1}
                onClick={() => swap(idx, idx + 1)}
                className="px-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-30"
              >▼</button>
              <button
                type="button"
                onClick={() => onChange(drafts.filter((_, i) => i !== idx))}
                aria-label={`מחיקת סעיף ${idx + 1}`}
                className="grid h-8 w-8 place-items-center rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </li>
        ))}
      </ul>

      <Button
        type="button"
        variant="outline"
        className="w-full gap-2 rounded-md"
        onClick={() => onChange([...drafts, ""])}
      >
        <Plus className="h-4 w-4" />
        הוספת סעיף
      </Button>

      {/* What every NEW report starts with. Reports that already exist keep
          the clauses they were written with. */}
      {onSaveAsDefault && (
        <Button
          type="button"
          variant="outline"
          disabled={saving}
          className="w-full rounded-md"
          onClick={async () => {
            setSaving(true);
            try {
              await onSaveAsDefault(drafts.filter((c) => c.trim()));
            } finally {
              setSaving(false);
            }
          }}
        >
          {saving ? "שומר..." : "שמירה כברירת מחדל לדוחות חדשים"}
        </Button>
      )}
    </>
  );
}
