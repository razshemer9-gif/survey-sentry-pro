import { useEffect, useState } from "react";
import { Mail, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Hint, Section } from "@/components/ds";
import { Row, RowInput } from "@/components/settings/Rows";
import { supabase } from "@/lib/supabase";
import {
  isEmail, listMailboxes, loadOvertimeConfig, overtimeMailConfigured,
  saveMailbox, saveOvertimeConfig,
} from "@/lib/overtime";
import { cn } from "@/lib/utils";

type Person = { user_id: string; email: string | null; full_name: string | null };

/**
 * The owner's side of the overtime mail: where the month is sent, and which
 * Outlook address each account sends it from.
 *
 * Shown to the owner only, and the database refuses anyone else regardless
 * (overtime.sql). An address typed here is the address the employee's month
 * leaves from, so it is the owner who vouches for it.
 */
export function OvertimeMailPanel({ ownerId }: { ownerId: string }) {
  const [people, setPeople] = useState<Person[]>([]);
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [recipient, setRecipient] = useState({ email: "", name: "מריס" });
  const [savedRecipient, setSavedRecipient] = useState({ email: "", name: "מריס" });
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [ready, setReady] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [config, boxes, profiles] = await Promise.all([
          loadOvertimeConfig(),
          listMailboxes(),
          // Wrapped, so a failure here is caught below with the others'
          // rather than thrown while the list is still being built.
          (async () => supabase.from("profiles").select("user_id, email, full_name").order("created_at"))(),
        ]);
        if (!alive) return;
        const r = { email: config?.recipientEmail ?? "", name: config?.recipientName ?? "מריס" };
        setRecipient(r);
        setSavedRecipient(r);
        setSaved(boxes);
        setTyped(boxes);
        setPeople((profiles.data as Person[]) ?? []);
        setReady(true);
      } catch (err) {
        console.error("[overtime] settings could not be read", err);
        if (alive) setReady(false);
      }
    })();
    overtimeMailConfigured().then((ok) => { if (alive) setConfigured(ok); });
    return () => { alive = false; };
  }, []);

  const changed = people.filter((p) => (typed[p.user_id] ?? "").trim().toLowerCase() !== (saved[p.user_id] ?? ""));
  const recipientChanged =
    recipient.email.trim().toLowerCase() !== savedRecipient.email || recipient.name.trim() !== savedRecipient.name;
  const dirty = changed.length > 0 || recipientChanged;

  async function save() {
    const bad = changed.find((p) => {
      const v = (typed[p.user_id] ?? "").trim();
      return v !== "" && !isEmail(v);
    });
    if (bad) {
      toast.error(`כתובת המייל של ${bad.full_name || bad.email || "העובד"} לא תקינה`);
      return;
    }
    if (recipientChanged && !isEmail(recipient.email)) {
      toast.error("הכתובת שאליה נשלחות השעות לא תקינה");
      return;
    }
    setSaving(true);
    try {
      if (recipientChanged) {
        await saveOvertimeConfig({ recipientEmail: recipient.email, recipientName: recipient.name }, ownerId);
        setSavedRecipient({ email: recipient.email.trim().toLowerCase(), name: recipient.name.trim() || "מריס" });
      }
      const next = { ...saved };
      for (const p of changed) {
        const address = (typed[p.user_id] ?? "").trim().toLowerCase();
        await saveMailbox(p.user_id, address, ownerId);
        if (address) next[p.user_id] = address;
        else delete next[p.user_id];
      }
      setSaved(next);
      setTyped(next);
      toast.success("הגדרות השעות הנוספות נשמרו");
    } catch (err) {
      console.error("[overtime] settings were not saved", err);
      toast.error("לא הצלחתי לשמור", { description: "ייתכן שרק חלק מהכתובות נשמרו. אפשר לנסות שוב." });
    } finally {
      setSaving(false);
    }
  }

  if (ready === false) {
    return (
      <Section title="שעות נוספות · שליחה מ-Outlook" icon={Mail}>
        <Hint>הטבלאות של הפיצ׳ר עדיין לא נוצרו במסד הנתונים (overtime.sql).</Hint>
      </Section>
    );
  }
  if (ready === null) return null;

  return (
    <>
      <Section title="שעות נוספות · שליחה מ-Outlook" icon={Mail} flush>
        <Row label="חיבור ל-Outlook">
          <span className={cn("text-[15px] font-semibold",
            configured ? "text-emerald-600" : configured === false ? "text-destructive" : "text-muted-foreground")}>
            {configured === null ? "לא ידוע" : configured ? "פעיל" : "עוד לא הוגדר בשרת"}
          </span>
        </Row>
        <Row label="השעות נשלחות אל">
          <RowInput value={recipient.email} onChange={(v) => setRecipient((r) => ({ ...r, email: v }))}
            dir="ltr" inputMode="email" placeholder="name@company.co.il" />
        </Row>
        <Row label="שם הנמען">
          <RowInput value={recipient.name} onChange={(v) => setRecipient((r) => ({ ...r, name: v }))}
            placeholder="מריס" />
        </Row>
        <div className="px-4 py-2.5">
          <Hint>
            כתובת ה-Outlook של כל עובד. המייל של סוף החודש יוצא מהכתובת הזו, ולכן רק הבעלים מזין אותה.
            שדה ריק מנתק את העובד מהשליחה.
          </Hint>
        </div>
        {people.map((p) => (
          <Row key={p.user_id} label={
            <span className="block max-w-[9.5rem] truncate">{p.full_name || p.email || "משתמש"}</span>
          }>
            <RowInput
              value={typed[p.user_id] ?? ""}
              onChange={(v) => setTyped((prev) => ({ ...prev, [p.user_id]: v }))}
              dir="ltr" inputMode="email" placeholder="כתובת Outlook"
            />
          </Row>
        ))}
      </Section>
      <Button onClick={save} disabled={saving || !dirty} variant="outline"
        className="h-11 w-full gap-2 rounded-md font-bold">
        <Save className="h-4 w-4" />
        {saving ? "שומר..." : "שמירת כתובות המייל"}
      </Button>
    </>
  );
}
