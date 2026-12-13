import { useEffect, useMemo, useState } from "react";
import { Loader2, Mail, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DateInput, Field, Section } from "@/components/ds";
import {
  formatSentAt, sendOvertimeMonth, type OvertimeConfig, type OvertimeSend,
} from "@/lib/overtime";
import { remoteListWorkHoursForMonth } from "@/lib/work-hours-remote";
import {
  formatDate, formatMinutes, formatMonth, mailtoUrl, openMail, todayISO,
  type WorkHoursEntry,
} from "@/lib/work-hours";
import {
  buildReport, reportSubject, reportText,
} from "../../supabase/functions/send-overtime/report";

/**
 * A month of the employee's own overtime, and the one button that sends it
 * to payroll from their Outlook address (owner request, 13.12.2026).
 *
 * Any month can be chosen, however old: the hours are kept for good, and
 * this is also where an employee looks back at what they claimed.
 *
 * What is listed here is built by the same code the server builds the
 * message with, so the total on the screen is the total in the mail.
 */
export function OvertimeMonth({
  userId, employeeName, config, mailbox, lastSends, refreshKey, onSent,
}: {
  userId: string;
  employeeName: string;
  /** Where the month goes; null while the owner has not set it. */
  config: OvertimeConfig | null;
  /** This account's Outlook address; empty while the owner has not set it. */
  mailbox: string;
  /** The latest send of each month, by "YYYY-MM". */
  lastSends: Record<string, OvertimeSend>;
  /** Changes whenever a day was saved or deleted, so the month is read again. */
  refreshKey: number;
  onSent: (send: OvertimeSend | null, month: string) => void;
}) {
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [entries, setEntries] = useState<WorkHoursEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [byHand, setByHand] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    remoteListWorkHoursForMonth(month)
      .then((rows) => {
        if (alive) setEntries(rows.filter((e) => !e.ownerId || e.ownerId === userId));
      })
      .catch((err) => {
        console.error("[overtime] the month could not be read", err);
        if (alive) setEntries([]);
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [month, userId, refreshKey]);

  const report = useMemo(() => buildReport(entries, month, employeeName), [entries, month, employeeName]);
  const last = lastSends[month];
  const who = config?.recipientName || "מריס";
  const changedSince = Boolean(last) && entries.some((e) => (e.updatedAt ?? 0) > last.sentAt);

  const blocker = !config?.recipientEmail
    ? "הבעלים עוד לא הגדיר לאן נשלחות השעות."
    : !mailbox
      ? "עוד לא הוגדרה לך כתובת Outlook. הבעלים מגדיר אותה בהגדרות."
      : report.minutes <= 0
        ? "אין שעות נוספות בחודש הזה."
        : "";

  async function send() {
    if (blocker || sending) return;
    if (last && !confirm(`${formatMonth(month)} כבר נשלח ל${who}. לשלוח שוב?`)) return;
    setSending(true);
    const outcome = await sendOvertimeMonth(month);
    setSending(false);
    if (!("code" in outcome)) {
      setByHand(false);
      toast.success(`השעות של ${formatMonth(month)} נשלחו ל${who}`, {
        description: `מהכתובת ${mailbox}`,
      });
      onSent(outcome.send, month);
      return;
    }
    // Until the mail connection is set up on the server, the month can
    // still go out the way a day always could: through the phone's mail app.
    if (outcome.code === "not_configured") setByHand(true);
    toast.error(outcome.message);
  }

  function sendByHand() {
    if (!config?.recipientEmail) return;
    openMail(mailtoUrl(config.recipientEmail, reportSubject(report), reportText(report)));
  }

  return (
    <Section title={`שליחת שעות החודש ל${who}`} icon={Mail} className="mt-4">
      <Field label="חודש">
        <DateInput type="month" placeholder="בחירת חודש" value={month} onChange={(v) => v && setMonth(v)} />
      </Field>

      {loading ? (
        <p className="py-3 text-center text-sm text-[var(--home-muted)]">טוען…</p>
      ) : (
        <>
          <div className="flex items-baseline justify-between">
            <span className="text-[13px] text-[var(--home-muted)]">
              {formatMonth(month)} — סה״כ שעות נוספות
            </span>
            <span className="text-[20px] font-extrabold tabular-nums text-[var(--home-cta-top)]">
              {formatMinutes(report.minutes)}
            </span>
          </div>

          {report.lines.length > 0 && (
            <ul className="divide-y divide-[var(--home-surface-border)] text-[13px]">
              {report.lines.map((l, i) => (
                <li key={`${l.date}-${l.from}-${i}`} className="flex items-baseline gap-2 py-1.5">
                  <span className="shrink-0 tabular-nums text-[var(--home-muted)]">{formatDate(l.date)}</span>
                  <span className="min-w-0 flex-1 truncate">{l.name}</span>
                  <span className="shrink-0 tabular-nums" dir="ltr">
                    {l.from}–{l.to} · {formatMinutes(l.minutes)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {last && (
            <p className="rounded-xl bg-emerald-500/10 px-3 py-2 text-[13px] text-emerald-700 dark:text-emerald-400">
              נשלח ל{who} ב-{formatSentAt(last.sentAt)} ({formatMinutes(last.minutes)} שעות) מהכתובת{" "}
              <span dir="ltr">{last.fromEmail}</span>.
              {changedSince && " השעות עודכנו מאז, אפשר לשלוח שוב."}
            </p>
          )}

          {blocker && <p className="text-[13px] text-amber-600 dark:text-amber-400">{blocker}</p>}

          <Button className="w-full gap-2 rounded-2xl" disabled={Boolean(blocker) || sending} onClick={send}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {sending ? "שולח…" : last ? `שליחה חוזרת ל${who}` : `שליחה ל${who}`}
          </Button>

          {!blocker && mailbox && (
            <p className="text-center text-[12px] text-[var(--home-muted)]">
              המייל יוצא מהכתובת שלך: <span dir="ltr">{mailbox}</span>
            </p>
          )}

          {byHand && !blocker && (
            <Button variant="outline" className="w-full gap-2 rounded-2xl" onClick={sendByHand}>
              <Mail className="h-4 w-4" />
              בינתיים: פתיחה באפליקציית המייל
            </Button>
          )}
        </>
      )}
    </Section>
  );
}
