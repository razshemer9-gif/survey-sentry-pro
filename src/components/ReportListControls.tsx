import { ArrowDownUp, Check, Filter } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { SORT_LABELS, SORT_SHORT, SortKey } from "@/lib/report-sort";
import { SURVEY_TYPES, SurveyType } from "@/lib/types";

/**
 * Two menus: order, and kind of survey.
 *
 * They sit on one line under the search box and say what they are set to,
 * so the screen answers "why am I not seeing it?" without being opened.
 */
export function ReportListControls({
  sort, onSort, type, onType,
}: {
  sort: SortKey;
  onSort: (next: SortKey) => void;
  /** undefined — every kind of survey. */
  type: SurveyType | undefined;
  onType: (next: SurveyType | undefined) => void;
}) {
  const typeLabel = type ? SURVEY_TYPES.find((t) => t.id === type)?.shortLabel ?? "סוג" : "כל הסוגים";

  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-2">
      <Menu icon={ArrowDownUp} label={SORT_SHORT[sort]} active={sort !== "updated"}>
        <DropdownMenuLabel>מיון</DropdownMenuLabel>
        {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
          <DropdownMenuItem key={key} onSelect={() => onSort(key)} className="gap-2">
            <Tick on={sort === key} />
            {SORT_LABELS[key]}
          </DropdownMenuItem>
        ))}
      </Menu>

      <Menu icon={Filter} label={typeLabel} active={!!type}>
        <DropdownMenuLabel>סוג הסקר</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => onType(undefined)} className="gap-2">
          <Tick on={!type} />
          כל הסוגים
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {SURVEY_TYPES.map((t) => (
          <DropdownMenuItem key={t.id} onSelect={() => onType(t.id)} className="gap-2">
            <Tick on={type === t.id} />
            {t.label}
          </DropdownMenuItem>
        ))}
      </Menu>

    </div>
  );
}

function Menu({
  icon: Icon, label, active, children,
}: {
  icon: typeof Filter;
  label: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "flex h-9 min-w-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--home-cta-top)]",
          active
            ? "border-[var(--home-cta-top)] bg-[var(--home-nav-active)] text-foreground"
            : "border-[var(--home-surface-border)] bg-[var(--home-field)] text-[var(--home-muted)]",
        )}
      >
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="truncate">{label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[60vh] min-w-48 overflow-y-auto">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Tick({ on }: { on: boolean }) {
  return <Check className={cn("h-4 w-4 shrink-0", on ? "opacity-100" : "opacity-0")} aria-hidden />;
}
