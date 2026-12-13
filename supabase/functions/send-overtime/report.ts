// The month's overtime, as the message that goes to payroll.
//
// Pure, and with no imports, so the same file is read by the function that
// sends the message (Deno) and by the app's tests (vitest). The server builds
// the message from the rows in the database rather than taking text from the
// phone: what payroll receives is what is on record, not what a page claimed.
//
// Only work paid by the hour is listed. A fixed-price job is already paid,
// and a line for it beside the hours would sooner or later be added to them.

export type ReportJob = {
  name?: string;
  kind?: string;
  from?: string;
  to?: string;
  place?: string;
};

export type ReportEntry = {
  date?: string;
  jobs?: ReportJob[];
  note?: string;
};

export type OvertimeLine = {
  date: string;
  name: string;
  place: string;
  from: string;
  to: string;
  minutes: number;
};

export type OvertimeReport = {
  month: string;
  employee: string;
  lines: OvertimeLine[];
  minutes: number;
  /** Notes written on the days that have hours, each with its date. */
  notes: { date: string; note: string }[];
};

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MONTHS = [
  "ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני",
  "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר",
];

export function isMonth(value: unknown): value is string {
  return typeof value === "string" && MONTH.test(value);
}

export function isEmail(value: unknown): value is string {
  return typeof value === "string" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim());
}

function toMinutes(time: string): number {
  const [h, m] = time.trim().split(":").map(Number);
  return h * 60 + m;
}

/** The same rule as the app's jobMinutes: past midnight counts forward. */
export function minutesOf(job: ReportJob): number {
  if (job.kind !== "hourly") return 0;
  const from = (job.from ?? "").trim();
  const to = (job.to ?? "").trim();
  if (!TIME.test(from) || !TIME.test(to)) return 0;
  const a = toMinutes(from);
  const b = toMinutes(to);
  return b >= a ? b - a : 24 * 60 - a + b;
}

export function formatMinutes(minutes: number): string {
  const whole = Math.max(0, Math.round(minutes));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export function formatDate(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) return date ?? "";
  const [y, m, d] = date.split("-");
  return `${d}.${m}.${y}`;
}

export function formatMonth(month: string): string {
  if (!isMonth(month)) return month ?? "";
  const [y, m] = month.split("-");
  return `${MONTHS[Number(m) - 1]} ${y}`;
}

/** Every hourly job of the month, oldest day first, and their total. */
export function buildReport(entries: ReportEntry[], month: string, employee: string): OvertimeReport {
  const lines: OvertimeLine[] = [];
  const notes: { date: string; note: string }[] = [];
  const days = [...entries]
    .filter((e) => (e.date ?? "").slice(0, 7) === month)
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));

  for (const entry of days) {
    let any = false;
    for (const job of entry.jobs ?? []) {
      const minutes = minutesOf(job);
      if (minutes <= 0) continue;
      any = true;
      lines.push({
        date: entry.date!,
        name: (job.name ?? "").trim(),
        place: (job.place ?? "").trim(),
        from: (job.from ?? "").trim(),
        to: (job.to ?? "").trim(),
        minutes,
      });
    }
    if (any && entry.note?.trim()) notes.push({ date: entry.date!, note: entry.note.trim() });
  }
  lines.sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from));

  return {
    month,
    employee: employee.trim(),
    lines,
    minutes: lines.reduce((sum, l) => sum + l.minutes, 0),
    notes,
  };
}

export function reportSubject(report: OvertimeReport): string {
  const who = report.employee ? ` — ${report.employee}` : "";
  return `שעות נוספות ${formatMonth(report.month)}${who}`;
}

function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * The message as Outlook shows it: a right-to-left table, one row per job,
 * and the total under it. Everything a person typed is escaped — a job name
 * is text, never markup.
 */
export function reportHtml(report: OvertimeReport): string {
  const cell = 'style="border:1px solid #c8c8c8;padding:6px 10px;text-align:right"';
  const head = 'style="border:1px solid #c8c8c8;padding:6px 10px;text-align:right;background:#f0f0f0"';
  const rows = report.lines.map((l) => `
      <tr>
        <td ${cell}>${esc(formatDate(l.date))}</td>
        <td ${cell}>${esc(l.name)}${l.place ? `, ${esc(l.place)}` : ""}</td>
        <td ${cell} dir="ltr">${esc(l.from)}–${esc(l.to)}</td>
        <td ${cell} dir="ltr">${formatMinutes(l.minutes)}</td>
      </tr>`).join("");
  const notes = report.notes.length
    ? `<p><b>הערות:</b><br>${report.notes.map((n) => `${esc(formatDate(n.date))}: ${esc(n.note)}`).join("<br>")}</p>`
    : "";

  return `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:14px;text-align:right">
  <p>שלום,</p>
  <p>להלן השעות הנוספות שלי לחודש ${esc(formatMonth(report.month))}${report.employee ? ` (${esc(report.employee)})` : ""}:</p>
  <table dir="rtl" style="border-collapse:collapse">
    <thead>
      <tr><th ${head}>תאריך</th><th ${head}>עבודה</th><th ${head}>שעות</th><th ${head}>משך</th></tr>
    </thead>
    <tbody>${rows}
    </tbody>
    <tfoot>
      <tr>
        <td ${head} colspan="3"><b>סה"כ שעות נוספות</b></td>
        <td ${head} dir="ltr"><b>${formatMinutes(report.minutes)}</b></td>
      </tr>
    </tfoot>
  </table>
  ${notes}
  <p>תודה${report.employee ? `,<br>${esc(report.employee)}` : ""}</p>
</div>`;
}

/** The same message as plain text, for a mail app opened by hand. */
export function reportText(report: OvertimeReport): string {
  const out: string[] = [];
  out.push(`שעות נוספות — ${formatMonth(report.month)}`);
  if (report.employee) out.push(`שם: ${report.employee}`);
  out.push("");
  report.lines.forEach((l, i) => {
    const where = l.place ? `, ${l.place}` : "";
    out.push(`${i + 1}. ${formatDate(l.date)} — ${l.name}${where} — ${l.from}–${l.to} (${formatMinutes(l.minutes)})`);
  });
  out.push("");
  out.push(`סה"כ שעות נוספות: ${formatMinutes(report.minutes)}`);
  if (report.notes.length) {
    out.push("");
    out.push("הערות:");
    for (const n of report.notes) out.push(`${formatDate(n.date)}: ${n.note}`);
  }
  return out.join("\n");
}
