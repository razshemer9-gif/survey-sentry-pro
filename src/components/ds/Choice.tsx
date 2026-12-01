import { Fragment } from "react";
import { cn } from "@/lib/utils";

export type ChoiceTone = "positive" | "negative";

export interface ChoiceOption<T extends string> {
  value: T;
  label: React.ReactNode;
  /** For a choice that is a verdict: pass is green, fail is red, when picked. */
  tone?: ChoiceTone;
  /** A follow-up field that belongs to this option, shown under it while it is picked. */
  detail?: React.ReactNode;
}

/**
 * One look for every "pick one" in a form.
 *
 * There were fifteen of these, drawn by hand, in four styles: solid blue,
 * green or red with a glow, two-pixel frames, one-pixel frames. They are one
 * control. Unpicked: the same frame as a text box. Picked: the frame, a tint
 * and the text in one colour — blue, or green and red where the choice is a
 * verdict. No glow.
 *
 * `layout="row"` for a few short options that share a line; `"column"` for
 * options that are sentences, which also get a radio dot so a list of
 * sentences reads as a choice rather than as paragraphs.
 *
 * `clearable`: picking the picked option again un-picks it. Where an answer
 * may be left blank on the form, it had always worked that way.
 */
export function ChoiceGroup<T extends string>({
  value, onChange, options, layout = "row", clearable, label, className,
}: {
  value: T | undefined;
  onChange: (next: T | undefined) => void;
  options: readonly ChoiceOption<T>[];
  layout?: "row" | "column" | "wrap";
  clearable?: boolean;
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        "flex gap-2",
        layout === "column" && "flex-col",
        layout === "wrap" && "flex-wrap",
        className,
      )}
    >
      {options.map((o) => {
        const on = value === o.value;
        return (
          <Fragment key={o.value}>
          <button
            type="button"
            role="radio"
            aria-checked={on}
            data-tone={o.tone}
            onClick={() => onChange(on && clearable ? undefined : o.value)}
            className={cn(
              "ds-choice",
              layout === "row" && "flex-1 justify-center text-center",
            )}
          >
            {layout === "column" && <span className="ds-choice-dot" aria-hidden />}
            <span className={cn(layout === "column" && "min-w-0 flex-1 whitespace-pre-line")}>{o.label}</span>
          </button>
          {on && o.detail}
          </Fragment>
        );
      })}
    </div>
  );
}
