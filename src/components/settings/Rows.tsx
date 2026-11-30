import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The settings screens, as rows rather than forms.
 *
 * The page used to draw a bordered card and a boxed input for every value,
 * seven survey-type tabs deep. Five of those seven tabs held exactly the same
 * seven boxes, and four of the boxes had never been filled in by anybody.
 * What is left is the shape iOS settings use: a label on one side, its value
 * on the other, hairlines between, and nothing drawn around a value that is
 * only being read.
 *
 * Nothing here is decorative. A row shows grey text only when the grey text
 * says something the row otherwise would not.
 */

/** A heading above a group. Omit it where the group needs no name. */
export function GroupHeader({ children }: { children: React.ReactNode }) {
  return <h2 className="px-1.5 pb-1.5 pt-5 text-xs font-medium text-muted-foreground">{children}</h2>;
}

/** The rounded block a run of rows sits in. */
export function Group({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-hidden rounded-xl bg-card divide-y divide-border/60", className)}>
      {children}
    </div>
  );
}

/**
 * One row.
 *
 * The hairline is drawn by the row below rather than the row above, and it
 * stops short of the label edge, so the last row of a group has no line under
 * it and the lines between rows do not run the full width — both are what
 * makes a grouped list read as one object instead of a stack of boxes.
 */
export function Row({ label, children, onClick, className }: {
  label: React.ReactNode;
  children?: React.ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  const content = (
    <>
      <span className="shrink-0 text-[15px]">{label}</span>
      <span className="flex min-w-0 flex-1 items-center justify-end gap-2">{children}</span>
    </>
  );
  const shared = cn("flex w-full items-center gap-3 px-4 py-3 text-right", className);
  if (!onClick) return <div className={shared}>{content}</div>;
  return (
    <button type="button" onClick={onClick} className={cn(shared, "transition-colors active:bg-muted/60")}>
      {content}
      <ChevronLeft className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden />
    </button>
  );
}

/** A value you can type over, drawn as text rather than as a box. */
export function RowInput({ value, onChange, placeholder, dir = "rtl", inputMode }: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  dir?: "rtl" | "ltr";
  inputMode?: "numeric" | "tel" | "email";
}) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      dir={dir}
      inputMode={inputMode}
      className={cn(
        "min-w-0 flex-1 bg-transparent text-[15px] text-muted-foreground outline-none",
        "placeholder:text-muted-foreground/40 focus:text-foreground",
        dir === "ltr" ? "text-left" : "text-left",
      )}
    />
  );
}

/** Grey text that only appears when it carries information. */
export function RowNote({ children }: { children: React.ReactNode }) {
  return <span className="truncate text-[15px] text-muted-foreground">{children}</span>;
}
