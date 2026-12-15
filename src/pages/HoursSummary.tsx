import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { DateInput, Field, PageHeader } from "@/components/ds";
import { useAuth } from "@/contexts/AuthContext";
import { listReportAuthors } from "@/lib/storage";
import { remoteListWorkHoursForMonth, workHoursTableReady } from "@/lib/work-hours-remote";
import { formatSentAt, lastSendByMonth, listOvertimeSends, type OvertimeSend } from "@/lib/overtime";
import {
  exportFilename, exportRows, jobLines, summarise, totalMinutes,
  type EmployeeSummary, type JobLine,
} from "@/lib/hours-summary";
import {
  formatDate, formatMinutes, formatMonth, todayISO, type WorkHoursEntry,
} from "@/lib/work-hours";
import { downloadSheet, writeSheet } from "@/lib/xlsx";
import { cn } from "@/lib/utils";

/**
 * The month, for whoever adds the hours to a payslip.
 *
 * One number per employee, and under it the jobs that number is made of,
 * each marked according to whether it appears on that day's schedule. The
 * marks are the point: a total is only worth trusting if you can see what
 * it is made of.
 */
export default function HoursSummary() {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [entries, setEntries] = useState<WorkHoursEntry[]>([]);
  const [authors, setAuthors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [sends, setSends] = useState<OvertimeSend[]>([]);

  useEffect(() => {
    if (!isAdmin) { setLoading(false); return; }
    listReportAuthors().then(setAuthors).catch(() => setAuthors({}));
    // Absent until overtime.sql has been run; the summary works without it.
    listOvertimeSends().then(setSends).catch(() => setSends([]));
  }, [isAdmin]);

  // The month is asked for by its dates, not cut from the latest rows, so a
  // month from years ago is as complete as this one.
  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    setLoading(true);
    workHoursTableReady().then((ok) => {
      if (!alive) return;
      setReady(ok);
      if (!ok) { setLoading(false); return; }
      remoteListWorkHoursForMonth(month)
        .then((rows) => { if (alive) setEntries(rows); })
        .catch((err) => {
          console.error("[hours] summary could not be read", err);
          toast.error("שגיאה בטעינת הנתונים");
        })
        .finally(() => { if (alive) setLoading(false); });
    });
    return () => { alive = false; };
  }, [isAdmin, month]);

  const nameOf = useCallback(
    (ownerId: string) => authors[ownerId] || "עובד",
    [authors],
  );

  const lines = useMemo(
    () => jobLines(entries, month, nameOf),
    [entries, month, nameOf],
  );
  const summaries = useMemo(() => summarise(lines), [lines]);

  async function exportMonth() {
    try {
      const bytes = await writeSheet("שעות נוספות", exportRows(month, summaries, lines));
      downloadSheet(bytes, exportFilename(month));
    } catch (err) {
      console.error("[hours] export failed", err);
      toast.error("לא הצלחתי לייצא את הקובץ");
    }
  }

  if (!isAdmin) {
    return (
      <AppShell>
        <PageHeader title="סיכום חודשי" onBack={() => navigate("/hours")} backLabel="חזרה לדיווח עבודה" />
        <div className="home-surface px-4 pb-4">
          <p className="mt-6 rounded-2xl border border-dashed border-[var(--home-surface-border)] px-5 py-8 text-center text-sm text-[var(--home-muted)]">
            הסיכום החודשי פתוח להנהלה בלבד.
          </p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <PageHeader title="סיכום חודשי" onBack={() => navigate("/hours")} backLabel="חזרה לדיווח עבודה" />
      <div className="home-surface px-4 pb-4">

        {!ready ? (
          <p className="mt-4 rounded-2xl border border-dashed border-[var(--home-surface-border)] px-5 py-8 text-center text-sm text-[var(--home-muted)]">
            הטבלה עדיין לא נוצרה במסד הנתונים.
          </p>
        ) : (
          <>
            <div className="mt-3">
              <Field label="חודש">
                <DateInput type="month" placeholder="בחירת חודש" value={month} onChange={(v) => v && setMonth(v)} />
              </Field>
            </div>

            <div className="mt-4 rounded-[22px] border border-[var(--home-surface-border)] bg-[var(--home-surface)] p-4">
              <div className="flex items-baseline justify-between">
                <span className="text-[13px] text-[var(--home-muted)]">
                  {formatMonth(month)} — סה״כ שעות לתשלום
                </span>
                <span className="text-[22px] font-extrabold tabular-nums text-[var(--home-cta-top)]">
                  {formatMinutes(totalMinutes(summaries))}
                </span>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              className="mt-3 w-full gap-2 rounded-2xl"
              disabled={loading || summaries.length === 0}
              onClick={exportMonth}
            >
              <Download className="h-4 w-4" />
              ייצוא לאקסל
            </Button>

            <div className="mt-5">
              {loading ? (
                <p className="py-10 text-center text-sm text-[var(--home-muted)]">טוען…</p>
              ) : summaries.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-[var(--home-surface-border)] px-5 py-8 text-center text-sm text-[var(--home-muted)]">
                  אין דיווחים בחודש הזה.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {summaries.map((s) => (
                    <EmployeeCard
                      key={s.ownerId}
                      summary={s}
                      lines={lines.filter((l) => l.ownerId === s.ownerId)}
                      sent={lastSendByMonth(sends, s.ownerId)[month]}
                      open={open === s.ownerId}
                      onToggle={() => setOpen(open === s.ownerId ? null : s.ownerId)}
                    />
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

function EmployeeCard({
  summary, lines, sent, open, onToggle,
}: {
  summary: EmployeeSummary;
  /** The employee's latest send of this month to payroll, if there was one. */
  sent?: OvertimeSend;
  lines: JobLine[];
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <li className="rounded-2xl border border-[var(--home-surface-border)] bg-[var(--home-surface)]">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-baseline gap-2 p-3 text-start"
      >
        <span className="text-[16px] font-bold">{summary.employee}</span>
        <span className="text-[16px] font-extrabold tabular-nums text-[var(--home-cta-top)]">
          {formatMinutes(summary.minutes)}
        </span>
        <span className="ms-auto text-[12px] text-[var(--home-muted)]">
          {summary.days} ימים · {summary.events} אירועים
          {summary.fixed > 0 ? ` · ${summary.fixed} במחיר קבוע` : ""}
        </span>
      </button>

      <p className={cn("px-3 pb-2 text-[12px]", sent ? "text-emerald-600 dark:text-emerald-400" : "text-[var(--home-muted)]")}>
        {sent
          ? `נשלח ב-${formatSentAt(sent.sentAt)} · ${formatMinutes(sent.minutes)} שעות`
          : "החודש עוד לא נשלח"}
      </p>

      {open && (
        <ul className="border-t border-[var(--home-surface-border)] px-3 py-2">
          {lines.map((line) => (
            <li key={`${line.entryId}-${line.jobId}`} className="py-1.5 text-[13px]">
              <div className="flex items-baseline gap-2">
                <span className="tabular-nums text-[var(--home-muted)]">
                  {formatDate(line.date)}
                </span>
                <span className="min-w-0 flex-1 truncate">{line.job.name}</span>
                {line.job.kind === "hourly" ? (
                  <span className="shrink-0 tabular-nums">
                    {line.job.from}–{line.job.to} · {formatMinutes(line.minutes)}
                  </span>
                ) : (
                  <span className="shrink-0 text-[var(--home-muted)]">מחיר קבוע</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
