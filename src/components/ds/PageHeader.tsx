import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Level 1: the bar at the top of a screen, with the screen's name in it.
 *
 * Back, the name, and whatever the screen offers, on one line. The name used
 * to sit on a second line under the buttons, squeezed against the blue rule
 * at 17px — the smallest text on the screen that was supposed to be its
 * title. It is now the largest, beside the way back, where a title is.
 */
export function PageHeader({ title, subtitle, onBack, backLabel = "חזרה", actions, className }: {
  title: React.ReactNode;
  /** One short line of status under the name — a count, a total. Not a description. */
  subtitle?: React.ReactNode;
  onBack?: () => void;
  backLabel?: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("brand-gradient page-header safe-top px-4 pb-3 text-white", className)}>
      <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-2 pt-1">
        {onBack && (
          <button
            onClick={onBack}
            aria-label={backLabel}
            className="toolbar-action toolbar-action-primary grid h-10 w-10 shrink-0 place-items-center rounded-full transition-colors active:scale-95"
          >
            <ArrowRight className="h-5 w-5" />
          </button>
        )}
        <h1 className="ds-page-title min-w-[7rem] flex-1 truncate">{title}</h1>
        {actions && <div className="ms-auto flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {subtitle && (
        <p className={cn("mt-1 text-xs tabular-nums text-white/70", onBack && "ps-[3.25rem]")}>{subtitle}</p>
      )}
    </header>
  );
}

/**
 * A shortcut in the page bar to another screen: an icon and a name, drawn
 * like every other control in the bar (white outline on the dark bar). It
 * had a colour of its own, amber and green, which made the bar the loudest
 * thing on the screen and looked like a warning and a confirmation. When
 * the bar is too narrow for the name and the shortcuts together, the
 * shortcuts move to a line of their own under the name.
 */
export function HeaderLink({ onClick, icon: Icon, children }: {
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
  /** No longer used: every shortcut looks the same. */
  tone?: "amber" | "emerald";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="toolbar-action flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition active:scale-95"
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span>{children}</span>
    </button>
  );
}