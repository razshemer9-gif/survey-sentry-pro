import { cn } from "@/lib/utils";

/**
 * Level 3 and level 4: a field's name, and the guidance that goes with it.
 *
 * The name sits close above its box and in the text colour, not grey: it is
 * what tells a person on site, in the sun, which box they are typing into.
 * The gap above the next field is three times the gap to its own box, so
 * each name reads as belonging to the box under it.
 *
 * The name is not a <label> on purpose. A Field also holds groups of
 * buttons, and a label would pass a tap on the name to the first of them.
 */
export function Field({ label, hint, children, className }: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("ds-field", className)}>
      <FieldLabel>{label}</FieldLabel>
      {children}
      {hint && <Hint>{hint}</Hint>}
    </div>
  );
}

/** A field's name, on its own: beside a short box, or above a custom control. */
export function FieldLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("ds-field-label", className)}>{children}</span>;
}

/** Level 4: guidance, and text that is secondary to what it sits beside. */
export function Hint({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn("ds-hint", className)}>{children}</p>;
}

/**
 * Two short fields side by side — a date and a count, a name and a phone.
 *
 * For fields that are read together and are short enough to share a phone's
 * width; anything longer stays on its own line.
 */
export function FieldPair({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("grid grid-cols-2 gap-3", className)}>{children}</div>;
}

/** A run of fields, spaced as one group. */
export function Fields({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("ds-fields", className)}>{children}</div>;
}
