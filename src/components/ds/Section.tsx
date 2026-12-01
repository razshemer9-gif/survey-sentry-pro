import { cn } from "@/lib/utils";

/**
 * Level 2: a group of fields, with its name as the container's first row.
 *
 * The name used to float above the box as small grey text, or sit inside
 * it in blue with nothing to separate it from the first field. Here it is
 * the head of the container, divided from the body by a hairline, so the
 * group and its name are one object.
 *
 * `flush` drops the body's padding, for a body that is a list of rows with
 * hairlines of its own (the settings screens).
 */
export function Section({ title, icon: Icon, actions, flush, children, className, bodyClassName }: {
  title?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  actions?: React.ReactNode;
  flush?: boolean;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("ds-section", className)} dir="rtl">
      {title && (
        <div className="ds-section-head">
          {Icon && <Icon className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden />}
          <h2 className="ds-section-title min-w-0 flex-1">{title}</h2>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn(flush ? "divide-y divide-border/60" : "ds-section-body ds-fields", bodyClassName)}>
        {children}
      </div>
    </section>
  );
}

/**
 * Level 2 without a container: the heading over a list whose items are
 * containers of their own (the findings), so a box around the box is not
 * needed. Same type; a count, where there is one, in the hint's colour.
 */
export function SectionHeading({ children, count, actions, className }: {
  children: React.ReactNode;
  count?: number;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2 border-b border-border/70 pb-2 pt-1", className)}>
      <h2 className="ds-section-title min-w-0 flex-1">
        {children}
        {count !== undefined && <span className="ms-1.5 font-semibold text-muted-foreground">{count}</span>}
      </h2>
      {actions}
    </div>
  );
}

/** A quiet text action for a section's head — "restore the default". */
export function SectionAction({ onClick, children, icon: Icon }: {
  onClick: () => void;
  children: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-semibold text-muted-foreground transition-colors hover:text-primary"
    >
      {Icon && <Icon className="h-3.5 w-3.5" />}
      {children}
    </button>
  );
}
