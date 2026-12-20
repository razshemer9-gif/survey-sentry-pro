/**
 * The shape of a project's page (owner, 18.12.2026: "I can't find my way in the projects, too much text; as few
 * screens as possible, like the big companies"). One screen, the same for the owner and for a worker:
 *
 *   1. one card: where the project stands, whose move it is, and the one thing to do now, with its button;
 *   2. a short list: the form, the files, the conversation (the owner's review as well). A row opens its content on
 *      a full screen of its own, with a back arrow; the phone's back gesture closes it too.
 *
 * Every row's content stays mounted while it is closed: a file that is uploading, a text half typed and an answer
 * half written keep going when the screen closes.
 */
import { useEffect } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeft, Loader2, MapPinned, MoreHorizontal } from "lucide-react";
import { PageHeader } from "@/components/ds";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { StatusChip } from "./shared";

type ChipTone = "neutral" | "attention" | "done" | "muted";

/** Where the project stands and, under it, what to do now: one card. */
export function HubCard({ chip, tone, title, meta, stages, at, done, children }: {
  /** Whose move it is, in two words. */
  chip: string;
  tone: ChipTone;
  /** The status, as a sentence. */
  title: React.ReactNode;
  meta?: React.ReactNode;
  stages: string[];
  /** The stage the project is at (0-based); -1: none (on hold from nowhere, cancelled). */
  at: number;
  done?: boolean;
  /** The action: what is missing, the button, the other ways on. Nothing: the card is only the status. */
  children?: React.ReactNode;
}) {
  return (
    <section className="ds-section" dir="rtl" aria-label="מצב הפרויקט">
      <div className="space-y-3 p-4">
        <div className="flex items-center gap-2">
          <StatusChip tone={tone}>{chip}</StatusChip>
          {meta && <span className="min-w-0 flex-1 truncate text-end text-xs text-muted-foreground">{meta}</span>}
        </div>
        <h2 className="text-[19px] font-extrabold leading-snug">{title}</h2>
        <Stages stages={stages} at={at} done={done} />
        {children}
      </div>
    </section>
  );
}

/** The stages as one thin bar, filled up to where the project is, the current stage's name in bold. */
function Stages({ stages, at, done }: { stages: string[]; at: number; done?: boolean }) {
  return (
    <ol className="grid gap-1" style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }} aria-label="שלבי הפרויקט">
      {stages.map((s, i) => {
        const state = done || i < at ? "past" : i === at ? "now" : "next";
        return (
          <li key={s} className="min-w-0" aria-current={state === "now" ? "step" : undefined}>
            <span aria-hidden className={cn("block h-1.5 rounded-full", state === "next" ? "bg-muted" : state === "now" ? "bg-primary" : "bg-primary/45")} />
            <span className={cn("mt-1 block truncate text-center text-[11px]", state === "now" ? "font-bold text-primary" : "text-muted-foreground")}>{s}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** What still blocks a move, beside the button it holds back. */
export function MissingBox({ title, items, onOpen }: { title: string; items: string[]; onOpen?: () => void }) {
  if (items.length === 0) return null;
  return (
    <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200" role="status">
      <p className="font-bold">{title}</p>
      <ul className="mt-1 list-disc space-y-0.5 ps-5">{items.map((m) => <li key={m}>{m}</li>)}</ul>
      {onOpen && (
        <button type="button" className="mt-1.5 flex min-h-9 items-center gap-1 font-bold underline underline-offset-4" onClick={onOpen}>
          להשלמה <ChevronLeft className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

/** One line in the card that leads to where something is waiting ("2 שאלות מחכות לך ›"). */
export function CardLink({ children, onClick, tone = "attention" }: { children: React.ReactNode; onClick: () => void; tone?: "attention" | "warn" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex min-h-11 w-full items-center gap-2 rounded-2xl border px-3 py-2 text-start text-sm font-semibold",
        tone === "attention"
          ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
          : "border-border bg-muted/50",
      )}
    >
      <span className="min-w-0 flex-1">{children}</span>
      <ChevronLeft className="h-4 w-4 shrink-0" />
    </button>
  );
}

export interface Row {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** One short line under the name: how many, what is missing. */
  detail?: React.ReactNode;
  /** A count that waits for the reader (amber). */
  badge?: number;
  /** `warn`: something is missing here (the detail turns amber). */
  tone?: "warn";
  /** What the row opens, on a screen of its own. */
  panel: React.ReactNode;
}

/** The rows of a project: each opens its own screen. */
export function RowList({ rows, onOpen }: { rows: Row[]; onOpen: (id: string) => void }) {
  return (
    <ul className="ds-section divide-y divide-border/60" dir="rtl" aria-label="תוכן הפרויקט">
      {rows.map((r) => (
        <li key={r.id}>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-controls={`sheet-${r.id}`}
            onClick={() => onOpen(r.id)}
            className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-start transition-colors active:bg-muted"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><r.icon className="h-[18px] w-[18px]" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-bold leading-tight">{r.label}</span>
              {r.detail !== undefined && r.detail !== null && (
                <span className={cn("mt-0.5 block truncate text-[13px] leading-tight", r.tone === "warn" ? "font-semibold text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>
                  {r.detail}
                </span>
              )}
            </span>
            {!!r.badge && (
              <span className="grid h-6 min-w-6 place-items-center rounded-full bg-amber-100 px-1.5 text-[13px] font-extrabold tabular-nums text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
                {r.badge}
              </span>
            )}
            <ChevronLeft className="h-5 w-5 shrink-0 text-muted-foreground" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Which row's screen is open, kept in the address (`?s=files`): the phone's back gesture closes it, and a link can
 * open the page on it.
 */
export function useSheet(ids: string[]) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const raw = params.get("s");
  const open = raw && ids.includes(raw) ? raw : null;
  const show = (id: string) => {
    if (id === open) return;
    const next = new URLSearchParams(params);
    next.set("s", id);
    // Opened over another screen (a link inside it): replace it, so "back" still leads to the page.
    setParams(next, { replace: !!open, state: { sheet: true } });
  };
  const close = () => {
    if ((location.state as { sheet?: boolean } | null)?.sheet) { navigate(-1); return; }
    const next = new URLSearchParams(params);
    next.delete("s");
    setParams(next, { replace: true });
  };
  return { open, show, close };
}

/** Every row's screen, mounted always and shown one at a time over the page. */
export function Sheets({ rows, open, onClose, titleOf }: {
  rows: Row[]; open: string | null; onClose: () => void;
  /** The screen's title, when it is not the row's name. */
  titleOf?: (r: Row) => string;
}) {
  useEffect(() => {
    if (!open) return;
    // The page under a screen does not scroll with it.
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = "hidden";
    return () => { html.style.overflow = before; };
  }, [open]);
  return (
    <>
      {rows.map((r) => {
        const on = open === r.id;
        return (
          <div
            key={r.id}
            id={`sheet-${r.id}`}
            role="dialog"
            aria-modal={on || undefined}
            aria-label={titleOf?.(r) ?? r.label}
            hidden={!on}
            className={cn("fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-background", !on && "hidden")}
            dir="rtl"
          >
            <PageHeader title={titleOf?.(r) ?? r.label} onBack={onClose} backLabel="חזרה לפרויקט" className="sticky top-0 z-10" />
            <div className="ds-stack mx-auto max-w-xl px-4 pt-4 pb-[max(env(safe-area-inset-bottom),2rem)]">{r.panel}</div>
          </div>
        );
      })}
    </>
  );
}

/** The site map (owner, 18.12.2026): where the place is, by GPS or address, marked on an aerial photo. */
export function MapButton({ onClick, saved = false }: { onClick: () => void; /** A map was already saved here. */ saved?: boolean }) {
  return (
    <button type="button" onClick={onClick} className="ds-section flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-start active:bg-muted">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground"><MapPinned className="h-[18px] w-[18px]" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold leading-tight">מפת האתר</span>
        <span className="block truncate text-[13px] text-muted-foreground">{saved ? "להמשיך לסמן על התצלום השמור" : "המיקום שלי עכשיו · סימון על תצלום"}</span>
      </span>
      <ChevronLeft className="h-5 w-5 shrink-0 text-muted-foreground" />
    </button>
  );
}

export interface MenuItem {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
  disabled?: boolean;
  /** A move that cannot be taken back: set apart at the end, in red. */
  danger?: boolean;
}

/**
 * The "more" button in a project's header: what is done rarely (the log, a hold) and what must not be pressed by
 * mistake (cancel), away from the button pressed every day.
 */
export function HeaderMenu({ items, busy }: { items: MenuItem[]; busy?: boolean }) {
  const safe = items.filter((i) => !i.danger);
  const danger = items.filter((i) => i.danger);
  const row = (i: MenuItem) => (
    <DropdownMenuItem
      key={i.label}
      disabled={i.disabled}
      onSelect={i.onSelect}
      className={cn("min-h-11 gap-2.5 px-3 text-[15px] font-semibold", i.danger && "text-destructive focus:text-destructive")}
    >
      <i.icon className="h-[18px] w-[18px] shrink-0" />
      {i.label}
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu dir="rtl">
      <DropdownMenuTrigger
        aria-label="פעולות נוספות"
        className="toolbar-action grid h-10 w-10 place-items-center rounded-full transition-colors"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-5 w-5" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56 rounded-2xl p-1.5">
        {safe.map(row)}
        {safe.length > 0 && danger.length > 0 && <DropdownMenuSeparator />}
        {danger.map(row)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
