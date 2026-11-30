/**
 * The month, as the person who pays the salaries needs to see it.
 *
 * Two shapes of the same data: a total per employee, which is the number
 * that gets added to a payslip, and a line per job, which is what you look
 * at when a total seems wrong. Both are built here rather than in the screen
 * so the figures in the export are the figures on the screen — a summary
 * that disagrees with its own export is worse than no export.
 *
 * Only hourly work is totalled. Fixed-price jobs are counted and listed,
 * because they are the evidence that a day was worked, but they never reach
 * the minutes column: they are already paid, and a number in that column
 * would eventually be added to a salary by somebody in a hurry.
 */

import {
  type WorkHoursEntry, type WorkJob,
  JOB_KIND_SHORT, formatDate, formatMinutes, formatMonth, jobMinutes, monthOf,
} from "./work-hours";

export type JobLine = {
  entryId: string;
  jobId: string;
  ownerId: string;
  employee: string;
  date: string;
  job: WorkJob;
  minutes: number;
};

export type EmployeeSummary = {
  ownerId: string;
  employee: string;
  /** Payable minutes: hourly work only. */
  minutes: number;
  events: number;
  fixed: number;
  days: number;
};

/**
 * Every job logged in a month, flattened.
 *
 * Each line used to carry a verdict on whether the job appeared on that
 * day's schedule. The schedule is kept in the operations manager's own app
 * now and this one never sees it, so there is nothing here to check against
 * and the job is simply what the consultant wrote.
 */
export function jobLines(
  entries: WorkHoursEntry[],
  monthISO: string,
  nameOf: (ownerId: string) => string,
): JobLine[] {
  const lines: JobLine[] = [];
  for (const entry of entries) {
    if (monthOf(entry.date) !== monthISO) continue;
    const ownerId = entry.ownerId ?? "";
    for (const job of entry.jobs ?? []) {
      lines.push({
        entryId: entry.id,
        jobId: job.id,
        ownerId,
        employee: nameOf(ownerId),
        date: entry.date,
        job,
        minutes: jobMinutes(job),
      });
    }
  }
  return lines.sort((a, b) =>
    a.employee.localeCompare(b.employee, "he") || a.date.localeCompare(b.date));
}

/** One row per employee: the month's total and what it is made of. */
export function summarise(lines: JobLine[]): EmployeeSummary[] {
  const byOwner = new Map<string, EmployeeSummary & { dates: Set<string> }>();
  for (const line of lines) {
    let row = byOwner.get(line.ownerId);
    if (!row) {
      row = {
        ownerId: line.ownerId, employee: line.employee, minutes: 0,
        events: 0, fixed: 0, days: 0, dates: new Set(),
      };
      byOwner.set(line.ownerId, row);
    }
    row.dates.add(line.date);
    if (line.job.kind === "hourly") {
      row.minutes += line.minutes;
      row.events += 1;
    } else {
      row.fixed += 1;
    }
  }
  return [...byOwner.values()]
    .map(({ dates, ...row }) => ({ ...row, days: dates.size }))
    .sort((a, b) => b.minutes - a.minutes || a.employee.localeCompare(b.employee, "he"));
}

/** The month's payable hours across everyone. */
export function totalMinutes(summaries: EmployeeSummary[]): number {
  return summaries.reduce((sum, s) => sum + s.minutes, 0);
}

/**
 * The workbook the finance office takes away.
 *
 * The totals come first, because that is the sheet's job; the detail follows
 * under its own headings so a figure can be traced without opening the app.
 * Every value is text — "3:30" stays "3:30" instead of becoming a fraction
 * of a day in whichever Excel opens it.
 */
export function exportRows(
  monthISO: string,
  summaries: EmployeeSummary[],
  lines: JobLine[],
): string[][] {
  const rows: string[][] = [];
  rows.push([`שעות נוספות — ${formatMonth(monthISO)}`]);
  rows.push([]);
  rows.push(["עובד", "שעות לתשלום", "אירועים", "עבודות במחיר קבוע", "ימי עבודה"]);
  for (const s of summaries) {
    rows.push([
      s.employee,
      formatMinutes(s.minutes),
      String(s.events),
      String(s.fixed),
      String(s.days),
    ]);
  }
  rows.push([]);
  rows.push(['סה"כ שעות לתשלום', formatMinutes(totalMinutes(summaries))]);

  rows.push([]);
  rows.push([]);
  rows.push(["פירוט"]);
  rows.push(["עובד", "תאריך", "עבודה", "סוג", "התחלה", "סיום", "שעות", "מקום"]);
  for (const line of lines) {
    rows.push([
      line.employee,
      formatDate(line.date),
      line.job.name,
      JOB_KIND_SHORT[line.job.kind],
      line.job.kind === "hourly" ? (line.job.from ?? "") : "",
      line.job.kind === "hourly" ? (line.job.to ?? "") : "",
      line.job.kind === "hourly" ? formatMinutes(line.minutes) : "",
      line.job.place ?? "",
    ]);
  }
  return rows;
}

/** "שעות-נוספות-2026-11.xlsx" */
export function exportFilename(monthISO: string): string {
  return `שעות-נוספות-${monthISO}.xlsx`;
}
