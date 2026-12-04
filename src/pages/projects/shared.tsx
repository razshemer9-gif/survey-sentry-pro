/**
 * Pieces every projects screen shares: who I am here, the big button, the
 * status chip and the "something went wrong" line. Same look as the reports
 * app (home-cta, ds-section), nothing new to learn.
 */
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { myAccess, ProjectsError } from "@/lib/projects/api";
import { cn } from "@/lib/utils";

export function useProjectsAccess() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["projects", "access", user?.id],
    queryFn: () => myAccess(user!.id),
    enabled: !!user,
    staleTime: 60_000,
  });
}

export const CTA =
  "home-cta flex h-14 w-full items-center justify-center gap-2 rounded-[24px] text-[18px] font-extrabold text-white " +
  "transition-[transform,filter] active:scale-[0.99] active:brightness-95 disabled:opacity-50 " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--home-cta-top)]";

export const QUIET =
  "flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-border bg-card text-[15px] font-bold " +
  "text-foreground transition active:scale-[0.99] disabled:opacity-50";

export const DANGER =
  "flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-red-300 bg-card text-[15px] font-bold " +
  "text-red-600 transition active:scale-[0.99] disabled:opacity-50 dark:border-red-900 dark:text-red-400";

export function StatusChip({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "attention" | "done" | "muted" }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-bold",
        tone === "attention" && "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200",
        tone === "done" && "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200",
        tone === "muted" && "bg-muted text-muted-foreground",
        tone === "neutral" && "bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200",
      )}
    >
      {children}
    </span>
  );
}

export function Spinner({ label = "טוען…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" /> {label}
    </div>
  );
}

export function errorText(err: unknown): string {
  if (err instanceof ProjectsError) return err.message;
  return "הפעולה לא הצליחה. בדקו את החיבור ונסו שוב.";
}

export function Problem({ error }: { error: unknown }) {
  return (
    <p className="rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700 dark:bg-red-500/10 dark:text-red-300" role="alert">
      {errorText(error)}
    </p>
  );
}
