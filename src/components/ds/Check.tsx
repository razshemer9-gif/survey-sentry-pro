import { cn } from "@/lib/utils";
import { Hint } from "./Field";

/**
 * A checkbox and the sentence it answers.
 *
 * `variant="tile"` frames it like a text box — for a yes/no that stands on
 * its own among fields. `"plain"` (the default) is for lists of them, where a
 * frame around every line would be a stack of boxes.
 */
export function Check({ checked, onChange, children, description, variant = "plain", disabled, className }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: React.ReactNode;
  description?: React.ReactNode;
  variant?: "plain" | "tile";
  disabled?: boolean;
  className?: string;
}) {
  return (
    <label className={cn("ds-check", disabled && "cursor-default opacity-60", className)} data-variant={variant}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0 flex-1">
        {children}
        {description && <Hint className="mt-0.5">{description}</Hint>}
      </span>
    </label>
  );
}
