import { CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDateIL } from "@/lib/date-display";

/**
 * A date (or date and time) box that reads 30/11/2026 on every phone.
 *
 * The browser's date box writes its value in the phone's language — on an
 * English iPhone, "Nov 2026 30", reordered by the right-to-left line — and on
 * iOS it also ignored the width it was given and ran off the edge of the
 * screen. So the box drawn here is ours, the same as every text box, and the
 * browser's own sits invisibly over it, still the thing that is tapped: the
 * phone's own date wheel opens, as before. The value is the same ISO string
 * it always was.
 */
export function DateInput({ value, onChange, type = "date", placeholder = "בחירת תאריך", className, "aria-label": ariaLabel }: {
  value: string | undefined;
  onChange: (value: string) => void;
  type?: "date" | "datetime-local" | "month";
  placeholder?: string;
  className?: string;
  "aria-label"?: string;
}) {
  const shown = formatDateIL(value);
  return (
    <div
      className={cn(
        "ds-date relative flex h-[var(--control-height)] w-full items-center gap-2 rounded-md border border-input bg-card px-3",
        "transition-colors hover:border-muted-foreground/60",
        "focus-within:border-ring focus-within:shadow-[0_0_0_1px_hsl(var(--ring))]",
        className,
      )}
    >
      <span
        className={cn("min-w-0 flex-1 truncate text-base tabular-nums md:text-sm", !shown && "text-muted-foreground")}
        dir="ltr"
        style={{ textAlign: "right" }}
      >
        {shown || placeholder}
      </span>
      <CalendarDays className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <input
        type={type}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        // Desktop browsers open the picker only from their own icon, which
        // is invisible here — so a click anywhere on the box opens it.
        onClick={(e) => {
          try { (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.(); } catch { /* not allowed here; typing still works */ }
        }}
        aria-label={ariaLabel ?? placeholder}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0"
      />
    </div>
  );
}
