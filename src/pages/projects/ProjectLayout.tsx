/**
 * The shape of a project's page, the same for the owner and for a worker (owner, 16.12.2026: "everything in one
 * screen or two, cubes that fold"):
 *
 *   1. where the project stands and whose move it is,
 *   2. the one next step,
 *   3. six tiles; a tap opens one tile's content under them, a second tap folds it.
 *
 * Every tile's content stays mounted while it is folded: a file that is uploading, a text half typed and an answer
 * half written keep going when another tile is opened.
 */
import { useEffect, useRef } from "react";
import { Check, Loader2, MoreHorizontal } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { StatusChip } from "./shared";

type ChipTone = "neutral" | "attention" | "done" | "muted";

export function StatusCard({ chip, tone, title, meta, stages, at, done }: {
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
}) {
  return (
    <section className="ds-section" dir="rtl" aria-label="מצב הפרויקט">
      <div className="space-y-3 p-4">
        <div className="flex items-center gap-2">
          <StatusChip tone={tone}>{chip}</StatusChip>
          {meta && <span className="min-w-0 flex-1 truncate text-end text-xs text-muted-foreground">{meta}</span>}
        </div>
        <h2 className="text-[19px] font-extrabold leading-snug">{title}</h2>
        <ol className="flex items-start pt-1" aria-label="שלבי הפרויקט">
          {stages.map((s, i) => {
            const state = done || i < at ? "past" : i === at ? "now" : "next";
            return (
              <li key={s} className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5" aria-current={state === "now" ? "step" : undefined}>
                {i > 0 && (
                  <span aria-hidden className={cn("absolute end-1/2 top-[9px] h-0.5 w-full", state === "next" ? "bg-border" : "bg-primary")} />
                )}
                <span
                  aria-hidden
                  className={cn(
                    "relative z-[1] grid h-5 w-5 place-items-center rounded-full border-2 text-[10px] font-bold",
                    state === "past" && "border-primary bg-primary text-primary-foreground",
                    state === "now" && "border-primary bg-card text-primary shadow-[0_0_0_4px_hsl(var(--primary)/0.16)]",
                    state === "next" && "border-border bg-card text-muted-foreground",
                  )}
                >
                  {state === "past" ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
                </span>
                <span className={cn("truncate text-[11px]", state === "now" ? "font-bold text-foreground" : "text-muted-foreground")}>{s}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

export interface Tile {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** The number (or a word) beside the icon. */
  value?: React.ReactNode;
  /** One short line under the name. */
  note?: React.ReactNode;
  /** `attention`: something here waits for the reader. `warn`: something is missing. */
  tone?: "attention" | "warn";
  panel: React.ReactNode;
}

export function TileGrid({ tiles, open, onOpen }: { tiles: Tile[]; open: string | null; onOpen: (id: string | null) => void }) {
  const grid = useRef<HTMLDivElement>(null);
  // Only a tap brings the tiles to the top of the screen; a tile that opens by itself (on load) moves nothing.
  const tapped = useRef(false);
  useEffect(() => {
    if (!tapped.current || !open) return;
    tapped.current = false;
    grid.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [open]);

  return (
    <>
      <div ref={grid} className="grid scroll-mt-3 grid-cols-3 gap-2" dir="rtl">
        {tiles.map((t) => {
          const on = open === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-expanded={on}
              aria-controls={`tile-${t.id}`}
              onClick={() => { tapped.current = true; onOpen(on ? null : t.id); }}
              className={cn(
                "flex min-h-[78px] flex-col justify-between rounded-2xl border bg-card p-2.5 text-start transition active:scale-[0.98]",
                on ? "border-primary shadow-[0_0_0_1px_hsl(var(--primary))]" : "border-border",
              )}
            >
              <span className="flex w-full items-center gap-1.5">
                <t.icon className={cn("h-[18px] w-[18px] shrink-0", on ? "text-primary" : "text-muted-foreground")} />
                <span className="flex-1" />
                {t.value !== undefined && t.value !== null && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-[13px] font-extrabold tabular-nums leading-5",
                      t.tone === "attention" ? "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200" : "text-foreground",
                    )}
                  >
                    {t.value}
                  </span>
                )}
              </span>
              <span className="mt-2 block w-full">
                <span className="block truncate text-[13px] font-bold leading-tight">{t.label}</span>
                <span
                  className={cn(
                    "mt-0.5 block min-h-[14px] truncate text-[11px] leading-tight",
                    t.tone === "warn" ? "font-semibold text-amber-700 dark:text-amber-300" : "text-muted-foreground",
                  )}
                >
                  {t.note}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {tiles.map((t) => (
        <div key={t.id} id={`tile-${t.id}`} role="region" aria-label={t.label} hidden={open !== t.id}>
          <div className="ds-stack">{t.panel}</div>
        </div>
      ))}
    </>
  );
}

/** The card that holds the one next step. */
export function NextStep({ title = "הצעד הבא", children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="ds-section" dir="rtl" aria-label={title}>
      <div className="space-y-3 p-4">
        <p className="text-xs font-bold text-muted-foreground">{title}</p>
        {children}
      </div>
    </section>
  );
}

/** What still blocks a move, beside the button it holds back. */
export function MissingBox({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-500/40 dark:bg-amber-500/10" role="status">
      <p className="text-sm font-bold text-amber-900 dark:text-amber-200">{title}</p>
      <ul className="mt-1.5 list-disc space-y-0.5 ps-5 text-sm text-amber-900 dark:text-amber-200">
        {items.map((m) => <li key={m}>{m}</li>)}
      </ul>
    </div>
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
