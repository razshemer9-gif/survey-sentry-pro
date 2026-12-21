import { reportDisplayNameOr } from "@/lib/report-name";
import { memo, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Copy, FileText, Loader2, MoreHorizontal, Pencil, Trash2, User } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ReportNumberTag } from "@/components/ReportNumberTag";
import { cn } from "@/lib/utils";
import { surveyColor } from "@/lib/survey-colors";
import { getSurveyType, SurveyReport } from "@/lib/types";
import { ensureCoverThumb } from "@/lib/offline-db";
import { showsTheSame, type ReportListItem } from "@/lib/report-summary";

/**
 * One report in a list. The same row on all three screens, so a report looks
 * the same wherever it is met.
 *
 * What it shows is what tells one report from another: the site, when it was
 * started, when it was last touched, and which kind of survey it is. Not how
 * many findings passed — that belongs inside the report, and a second
 * colour-coded signal in the list would only make the type colour mean less.
 *
 * A row is drawn again only when something it shows has changed. A list is
 * handed fresh copies of all its reports several times as it loads — from the
 * device, then from the server, then as each one is found to be sent — and
 * drawing two hundred rows again each time is what made the list stand still
 * on a phone.
 */
export const ReportRow = memo(ReportRowView, (before, after) =>
  showsTheSame(before.report, after.report) &&
  before.isDark === after.isDark &&
  before.authorName === after.authorName &&
  before.detail === after.detail &&
  before.pendingSync === after.pendingSync &&
  before.onDelete === after.onDelete &&
  before.onDuplicate === after.onDuplicate &&
  before.duplicating === after.duplicating &&
  before.selecting === after.selecting &&
  before.selected === after.selected &&
  before.onToggleSelect === after.onToggleSelect);

function ReportRowView({
  report, isDark, authorName, detail, pendingSync, onDelete, onDuplicate, duplicating,
  selecting, selected, onToggleSelect,
}: {
  report: SurveyReport;
  isDark: boolean;
  /** Only where reports by more than one person are listed. */
  authorName?: string;
  /** What else tells it apart: the client and address, for a report found by its number. */
  detail?: string;
  pendingSync?: boolean;
  onDelete?: (id: string) => void;
  onDuplicate?: (id: string) => void;
  /** True while this report's copy is being made. */
  duplicating?: boolean;
  /** The list's select mode: a tap picks the row rather than opening it. */
  selecting?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
}) {
  const config = getSurveyType(report.surveyType);
  const color = surveyColor(report.surveyType, isDark);
  const picking = !!selecting && !!onToggleSelect;

  const body = (
    <>
      {picking && <SelectCircle selected={!!selected} />}
      <Thumbnail report={report} color={color} />

      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-bold leading-snug">
          {reportDisplayNameOr(report, "דוח ללא שם")}
        </span>
        {detail && <span className="mt-0.5 block truncate text-[12px] text-[var(--home-muted)]">{detail}</span>}
        <ReportNumberTag value={(report as ReportListItem).reportNo} plain={picking} className="mt-1 text-[12px] text-foreground/80" />
        {/* Date and hour for both (owner, 14.12.2026). Two pieces that sit on
            one line where there is room and fall onto two on a phone, rather
            than one line cut short with the hour of the update lost. */}
        <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[var(--home-muted)] tabular-nums">
          <span className="whitespace-nowrap">נוצר {dayMonth(report.createdAt)}{hourMinute(report.createdAt)}</span>
          <span className="whitespace-nowrap">עודכן {shortDate(report.updatedAt)}{hourMinute(report.updatedAt)}</span>
        </span>
        {(authorName || pendingSync) && (
          <span className="mt-1 flex items-center gap-2 text-[11px] text-[var(--home-muted)]">
            {authorName && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <User className="h-3 w-3 shrink-0" />
                <span className="truncate">{authorName}</span>
              </span>
            )}
            {pendingSync && <span className="shrink-0 text-amber-500">ממתין לסנכרון</span>}
          </span>
        )}
      </span>

      {/* A narrow column, so the site and its dates keep the width. The
          label wraps rather than truncates: "יציבות אלמנטים" over two
          lines still reads; "יציבות אל…" does not. */}
      <span className="flex shrink-0 items-center gap-2">
        <span className="h-9 w-px bg-[var(--home-surface-border)]" aria-hidden />
        <span className="flex w-[4rem] items-start gap-1.5 text-[12px] font-semibold leading-tight" style={{ color }}>
          <span className="mt-[0.3em] h-2 w-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
          <span className="min-w-0">{config.shortLabel}</span>
        </span>
      </span>
    </>
  );

  const areaClass = cn(
    "flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-2.5 ps-3.5 text-start transition-colors",
    "hover:bg-[var(--home-field)] active:bg-[var(--home-field)]",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--home-cta-top)]",
  );

  return (
    <li
      className={cn(
        "relative flex items-stretch gap-1 overflow-hidden rounded-2xl border",
        "border-[var(--home-surface-border)] bg-[var(--home-surface)]",
        picking && selected && "border-[var(--home-cta-top)]",
      )}
    >
      {/* The type, as a rule down the leading edge. */}
      <span aria-hidden className="absolute inset-y-0 start-0 w-[3px]" style={{ background: color }} />

      {picking ? (
        <button
          type="button"
          onClick={() => onToggleSelect?.(report.id)}
          aria-pressed={!!selected}
          className={areaClass}
        >
          {body}
        </button>
      ) : (
        <Link to={`/report/${report.id}`} className={areaClass}>
          {body}
        </Link>
      )}

      {/* While picking, the row does one thing; the menu would only be
          something else to hit by mistake. */}
      {!picking && (
        <span className="flex shrink-0 flex-col items-center justify-center gap-0.5 pe-0.5">
          <RowMenu reportId={report.id} onDelete={onDelete} onDuplicate={onDuplicate} duplicating={duplicating} />
        </span>
      )}
    </li>
  );
}

/** Empty until picked, then the app's blue with a white tick. */
function SelectCircle({ selected }: { selected: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition-colors",
        selected
          ? "border-[var(--home-cta-top)] bg-[var(--home-cta-top)] text-white"
          : "border-[var(--home-muted)] opacity-60",
      )}
    >
      {selected && <Check className="h-4 w-4" strokeWidth={3} />}
    </span>
  );
}

function Thumbnail({ report, color }: { report: SurveyReport; color: string }) {
  // Only reports this device holds carry a photograph; the list that comes
  // down from the server has none, by design, or it would weigh megabytes.
  // So a picture appears where there is one to show, and the type stands in
  // everywhere else.
  //
  // The picture is the cover at the size of this row, kept beside the report
  // (see lib/cover-thumb). A report cached before those were kept has its
  // cover and no small copy yet: it is made the first time the row comes on
  // screen, and kept from then on.
  const pending = !report.coverPhoto && !!(report as ReportListItem).coverPending;
  const [made, setMade] = useState<string | undefined>(undefined);
  const placeholder = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!pending || made) return;
    const el = placeholder.current;
    if (!el) return;
    let cancelled = false;
    const make = () => {
      void ensureCoverThumb(report.id).then((thumb) => { if (!cancelled && thumb) setMade(thumb); });
    };
    if (typeof IntersectionObserver === "undefined") {
      make();
      return () => { cancelled = true; };
    }
    const seen = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { seen.disconnect(); make(); }
    }, { rootMargin: "240px" });
    seen.observe(el);
    return () => { cancelled = true; seen.disconnect(); };
  }, [pending, made, report.id]);

  const cover = report.coverPhoto || made;
  if (cover) {
    return (
      <img
        src={cover}
        alt=""
        loading="lazy"
        decoding="async"
        width={52}
        height={52}
        className="h-[52px] w-[52px] shrink-0 rounded-xl object-cover"
      />
    );
  }
  return (
    <span
      ref={placeholder}
      aria-hidden
      className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-xl"
      style={{ background: `color-mix(in srgb, ${color} 18%, transparent)`, color }}
    >
      <FileText className="h-5 w-5" />
    </span>
  );
}

/**
 * Three entries, and no more: open it, copy it, throw it away.
 *
 * There is deliberately no report status. The statuses that exist belong to
 * the findings inside a report, and they stay there.
 */
function RowMenu({
  reportId, onDelete, onDuplicate, duplicating,
}: {
  reportId: string;
  onDelete?: (id: string) => void;
  onDuplicate?: (id: string) => void;
  duplicating?: boolean;
}) {
  if (!onDelete && !onDuplicate) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "grid h-8 w-9 shrink-0 place-items-center rounded-xl text-[var(--home-muted)] transition-colors",
          "hover:bg-[var(--home-field)] hover:text-foreground",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--home-cta-top)]",
        )}
        aria-label="פעולות על הדוח"
      >
        {duplicating
          ? <Loader2 className="h-5 w-5 animate-spin" aria-label="משכפל" />
          : <MoreHorizontal className="h-5 w-5" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-40">
        <DropdownMenuItem asChild>
          <Link to={`/report/${reportId}`} className="gap-2">
            <Pencil className="h-4 w-4" />
            עריכה
          </Link>
        </DropdownMenuItem>
        {onDuplicate && (
          <DropdownMenuItem
            onSelect={() => onDuplicate(reportId)}
            disabled={duplicating}
            className="gap-2"
          >
            <Copy className="h-4 w-4" />
            שכפול
          </DropdownMenuItem>
        )}
        {onDelete && (
          <DropdownMenuItem
            onSelect={() => onDelete(reportId)}
            className="gap-2 text-destructive focus:text-destructive"
          >
            <Trash2 className="h-4 w-4" />
            מחיקה
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "21.11" — the created date, which needs no year beside the updated one. */
function dayMonth(ms?: number): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleDateString("he-IL", { day: "2-digit", month: "2-digit" });
}

/** "21.11.26" — the form the approved design uses. */
function shortDate(ms?: number): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleDateString("he-IL", {
    day: "2-digit", month: "2-digit", year: "2-digit",
  });
}

/** ", 16:05" — the hour, ready to follow a date; nothing where there is no date. */
function hourMinute(ms?: number): string {
  if (!ms) return "";
  const time = new Date(ms).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `, ${time}`;
}
