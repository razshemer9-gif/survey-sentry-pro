/**
 * Projects: the list.
 *
 * A worker sees his own projects, each with the plain label the database
 * gives him. The owner sees every project, its full status, and a filter that
 * starts on what is waiting for him.
 */
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Plus, RefreshCw, Users } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PageHeader, Section } from "@/components/ds";
import { BridgeSwitch } from "./BridgeSwitch";
import { listProjects, workerLabel, type Project } from "@/lib/projects/api";
import { matchesFilter, OWNER_ATTENTION, OWNER_STATUS, shortDate, type OwnerFilter } from "@/lib/projects/labels";
import { cn } from "@/lib/utils";
import { CTA, Problem, Spinner, StatusChip, useProjectsAccess } from "./shared";

const FILTERS: { value: OwnerFilter; label: string }[] = [
  { value: "attention", label: "ממתין לי" },
  { value: "active", label: "פעילים" },
  { value: "done", label: "הסתיימו" },
  { value: "all", label: "הכל" },
];

export default function ProjectsList() {
  const navigate = useNavigate();
  const access = useProjectsAccess();
  const isOwner = !!access.data?.isOwner;
  const [filter, setFilter] = useState<OwnerFilter>("attention");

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

  const projects = (list.data ?? []).filter((p) => !isOwner || matchesFilter(p.status, filter));

  return (
    <AppShell>
      <PageHeader
        title="פרויקטים"
        subtitle={isOwner ? "ניהול פרויקטים" : undefined}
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
          </>
        }
      />

      <div className="ds-stack px-4 pt-4 pb-8" dir="rtl">
        {isOwner && <BridgeSwitch />}
        {access.data?.canCreate && (
          <Link to="/projects/new" className={CTA}>
            <Plus className="h-5 w-5" /> פרויקט חדש
          </Link>
        )}

        {isOwner && (
          <div className="grid grid-cols-4 gap-1.5" role="tablist" aria-label="סינון">
            {FILTERS.map((f) => {
              const n = (list.data ?? []).filter((p) => matchesFilter(p.status, f.value)).length;
              return (
                <button
                  key={f.value}
                  role="tab"
                  aria-selected={filter === f.value}
                  onClick={() => setFilter(f.value)}
                  className={cn(
                    "h-10 rounded-full border px-1 text-[13px] font-bold transition",
                    filter === f.value ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-card text-foreground",
                  )}
                >
                  {f.label} <span className="opacity-70">{n}</span>
                </button>
              );
            })}
          </div>
        )}

        {(access.isLoading || list.isLoading) && <Spinner />}
        {access.error && <Problem error={access.error} />}
        {list.error && <Problem error={list.error} />}

        {list.isSuccess && projects.length === 0 && (
          <p className="py-10 text-center text-sm text-muted-foreground">
            {isOwner ? "אין פרויקטים כאן." : access.data?.canCreate ? "עוד אין פרויקטים. אפשר לפתוח פרויקט חדש." : "עוד אין פרויקטים."}
          </p>
        )}

        {projects.length > 0 && (
          <Section flush>
            {projects.map((p) => (
              <ProjectRow
                key={p.id}
                p={p}
                label={isOwner ? OWNER_STATUS[p.status] : labels.data?.[p.id]}
                attention={isOwner ? OWNER_ATTENTION.includes(p.status) : labels.data?.[p.id] === "יש שאלות אליך"}
              />
            ))}
          </Section>
        )}
      </div>
    </AppShell>
  );
}

function ProjectRow({ p, label, attention }: { p: Project; label?: string; attention: boolean }) {
  const done = ["approved", "delivered", "closed"].includes(p.status);
  return (
    <Link to={`/projects/${p.id}`} className="flex items-center gap-3 px-4 py-3.5 transition-colors active:bg-muted/60">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-bold">{p.title}</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {label && (
            <StatusChip tone={attention ? "attention" : done ? "done" : p.status === "cancelled" ? "muted" : "neutral"}>{label}</StatusChip>
          )}
          <span dir="ltr" className="tabular-nums">{p.code}</span>
          <span>·</span>
          <span>{p.event_date ? shortDate(p.event_date) : "תאריך לא ידוע"}</span>
        </div>
      </div>
      <ChevronLeft className="h-4 w-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}
