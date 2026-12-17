/**
 * Projects: the list (owner, 16.12.2026: "cubes that fold, everything in one screen").
 *
 * Folded by whose move it is, so "what waits for me" is the first thing read and the rest stays out of the way:
 * the owner sees what waits for him, what is at the office, what is at the worker, and what is behind; a worker
 * sees what waits for him, what is at the office, and what is done. A worker's words come from the database
 * (`worker_label`), never from the full status.
 *
 * The Shemer CAD switch is the last thing on the owner's screen: set once, looked at rarely.
 */
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronDown, ChevronLeft, Plus, RefreshCw, Users } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PageHeader } from "@/components/ds";
import { BridgeSwitch } from "./BridgeSwitch";
import { listProjects, workerLabel, type Project } from "@/lib/projects/api";
import { ago, ownerRowLabel, ownerTurn, shortDate, WORKER_MINE, type Turn } from "@/lib/projects/labels";
import { cn } from "@/lib/utils";
import { CTA, Problem, Spinner, StatusChip, useProjectsAccess } from "./shared";

const OWNER_GROUPS: { turn: Turn; title: string }[] = [
  { turn: "mine", title: "מחכה לך" },
  { turn: "office", title: "אצל המשרד" },
  { turn: "worker", title: "אצל העובד" },
  { turn: "hold", title: "מושהים" },
  { turn: "done", title: "הסתיימו ובוטלו" },
];

const WORKER_GROUPS: { turn: Turn; title: string }[] = [
  { turn: "mine", title: "מחכה לך" },
  { turn: "office", title: "אצל המשרד" },
  { turn: "done", title: "הסתיימו" },
];

/** A worker's project by the label the database gave him; before the label loads, only what the status alone says. */
function workerTurn(p: Project, label: string | undefined): Turn {
  if (label ? WORKER_MINE.includes(label) : p.status === "draft") return "mine";
  if (["approved", "delivered", "closed", "cancelled"].includes(p.status)) return "done";
  return "office";
}

export default function ProjectsList() {
  const navigate = useNavigate();
  const access = useProjectsAccess();
  const isOwner = !!access.data?.isOwner;
  // What the reader opened or folded himself; until then the first group with something in it is open.
  const [picked, setPicked] = useState<Partial<Record<Turn, boolean>>>({});

  const list = useQuery({
    queryKey: ["projects", "list"],
    queryFn: listProjects,
    enabled: access.isSuccess,
    refetchInterval: 30_000,
  });

  // The worker's labels come from the database, one per project.
  const labels = useQuery({
    queryKey: ["projects", "labels", list.data?.map((p) => p.id + p.row_version).join()],
    queryFn: async () => {
      const out: Record<string, string> = {};
      await Promise.all((list.data ?? []).map(async (p) => { out[p.id] = (await workerLabel(p.id)) ?? ""; }));
      return out;
    },
    enabled: !!list.data && !isOwner,
  });

  const projects = list.data ?? [];
  const turnOf = (p: Project): Turn => (isOwner ? ownerTurn(p.status) : workerTurn(p, labels.data?.[p.id]));
  const groups = (isOwner ? OWNER_GROUPS : WORKER_GROUPS)
    .map((g) => ({ ...g, items: projects.filter((p) => turnOf(p) === g.turn) }))
    .filter((g) => g.items.length > 0);
  const first = groups[0]?.turn;
  const isOpen = (t: Turn) => picked[t] ?? t === first;

  return (
    <AppShell>
      <PageHeader
        title={isOwner ? "פרויקטים" : "הפרויקטים שלי"}
        onBack={() => navigate("/")}
        backLabel="חזרה לדף הבית"
        actions={
          <>
            {isOwner && (
              <button
                onClick={() => navigate("/projects/people")}
                className="toolbar-action grid h-10 w-10 place-items-center rounded-full transition-colors"
                aria-label="הרשאות פרויקטים"
                title="הרשאות פרויקטים"
              >
                <Users className="h-4 w-4" />
              </button>
            )}
            <button
              onClick={() => { void access.refetch(); void list.refetch(); }}
              className="toolbar-action grid h-10 w-10 place-items-center rounded-full transition-colors"
              aria-label="רענון"
            >
              <RefreshCw className={cn("h-4 w-4", list.isFetching && "animate-spin")} />
            </button>
            {isOwner && access.data?.canCreate && (
              <Link
                to="/projects/new"
                className="toolbar-action toolbar-action-primary grid h-10 w-10 place-items-center rounded-full transition-colors"
                aria-label="פרויקט חדש"
                title="פרויקט חדש"
              >
                <Plus className="h-5 w-5" />
              </Link>
            )}
          </>
        }
      />

      <div className="flex min-h-[calc(100dvh-11.5rem)] flex-col gap-[var(--space-section)] px-4 pt-4 pb-8" dir="rtl">
        {/* A worker opens projects all day: the button stays big. The owner's is the "+" above. */}
        {!isOwner && access.data?.canCreate && (
          <Link to="/projects/new" className={CTA}>
            <Plus className="h-5 w-5" /> פרויקט חדש
          </Link>
        )}

        {(access.isLoading || list.isLoading) && <Spinner />}
        {access.error && <Problem error={access.error} />}
        {list.error && <Problem error={list.error} />}

        {list.isSuccess && projects.length === 0 && (
          <div className="space-y-4 py-8 text-center">
            <p className="text-sm text-muted-foreground">
              {access.data?.canCreate ? "עוד אין פרויקטים. אפשר לפתוח פרויקט חדש." : "עוד אין פרויקטים."}
            </p>
            {isOwner && access.data?.canCreate && (
              <Link to="/projects/new" className={CTA}>
                <Plus className="h-5 w-5" /> פרויקט חדש
              </Link>
            )}
          </div>
        )}

        {groups.map((g) => {
          const open = isOpen(g.turn);
          return (
            <section key={g.turn} className="ds-section" dir="rtl">
              <h2>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={`group-${g.turn}`}
                  onClick={() => setPicked((s) => ({ ...s, [g.turn]: !open }))}
                  className="flex min-h-[3.25rem] w-full items-center gap-2 px-4 text-start"
                >
                  <span className="ds-section-title flex-1">{g.title}</span>
                  <span
                    className={cn(
                      "rounded-full px-2 text-[13px] font-extrabold tabular-nums leading-6",
                      g.turn === "mine" ? "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {g.items.length}
                  </span>
                  <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
                </button>
              </h2>
              {open && (
                <div id={`group-${g.turn}`} className="divide-y divide-border/60 border-t border-border/70">
                  {g.items.map((p) => (
                    <ProjectRow
                      key={p.id}
                      p={p}
                      label={isOwner ? ownerRowLabel(p.status, p.current_round) : labels.data?.[p.id]}
                      turn={g.turn}
                    />
                  ))}
                </div>
              )}
            </section>
          );
        })}

        {/* Last on the screen, also when the list is short (owner, 16.12.2026). */}
        {isOwner && <div className="mt-auto pt-2"><BridgeSwitch /></div>}
      </div>
    </AppShell>
  );
}

function ProjectRow({ p, label, turn }: { p: Project; label?: string; turn: Turn }) {
  const tone = turn === "mine" ? "attention" : turn === "done" ? (p.status === "cancelled" ? "muted" : "done") : turn === "hold" ? "muted" : "neutral";
  return (
    <Link to={`/projects/${p.id}`} className="flex items-center gap-3 px-4 py-3.5 transition-colors active:bg-muted/60">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-bold">{p.title}</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {label && <StatusChip tone={tone}>{label}</StatusChip>}
          <span dir="ltr" className="tabular-nums">{p.code}</span>
          <span aria-hidden>·</span>
          {p.event_date
            ? <span className="flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" aria-hidden /> {shortDate(p.event_date)}</span>
            : <span>{ago(p.updated_at)}</span>}
        </div>
      </div>
      <ChevronLeft className="h-4 w-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}
