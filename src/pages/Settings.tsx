import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { BookOpen, Building2, ChevronLeft, FileText, KeyRound, LogOut, Save, UserRound, Users } from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Row, RowInput } from "@/components/settings/Rows";
import { GoUsagePanel } from "@/components/settings/GoUsage";
import { OvertimeMailPanel } from "@/components/settings/OvertimeMail";
import { Check, Field, Fields, HeaderLink, Hint, PageHeader, Section } from "@/components/ds";
import { useSettings } from "@/hooks/use-settings";
import { useResolvedTheme } from "@/hooks/use-theme";
import { SETTINGS_TYPES, TypeFact, isTypeConfigured, settingsSourceType, typeFacts } from "@/lib/settings-types";
import { surveyColor } from "@/lib/survey-colors";
import { useAuth } from "@/contexts/AuthContext";
import { currentUserId } from "@/lib/current-user";
import { setNewPassword, signOut } from "@/lib/auth";
import { authErrorMessage } from "@/lib/auth-errors";
import { MIN_PASSWORD_LENGTH, passwordProblem } from "@/lib/password-recovery";
import { clearCacheFor } from "@/lib/offline-db";
import { supabase } from "@/lib/supabase";
import { buildLabel } from "@/lib/build-version";

/**
 * The settings, as one screen and a screen per survey type.
 *
 * This one holds what every report reads — the company and the person — and,
 * below them, every survey type as a card showing the fixed values its
 * reports are printed with. A card opens that type's own screen. What only
 * one type prints (טופס 8's registrations, a licence number) lives on that
 * type's screen, not here among the person's details.
 *
 * Values are rows rather than boxed inputs. A label on the right, its value
 * on the left, hairlines between.
 *
 * The details and the stamps are the owner's to enter and edit — his own
 * here, and each employee's on this same screen opened from משתמשים with
 * that employee's id in the address (owner decision 13.12.2026). Anyone else
 * finds only the account section: the password and the way out. The
 * database refuses their writes as well; hiding the fields is not the lock.
 */
export default function Settings() {
  const navigate = useNavigate();
  const { userId: paramId } = useParams<{ userId?: string }>();
  const { user, isAdmin, isOwner } = useAuth();
  // The employee whose settings the owner is editing, or undefined for his own.
  const forUserId = paramId && paramId !== user?.id ? paramId : undefined;
  const { settings: s, setSettings: setS, save, saving, dirty, loadFailed } = useSettings(forUserId);
  const isDark = useResolvedTheme() === "dark";
  const base = forUserId ? `/admin/users/${forUserId}/settings` : "/settings";

  // Whose settings these are, for the header — the screen looks the same for
  // every employee, and a stamp saved onto the wrong one signs his reports.
  const [targetName, setTargetName] = useState("");
  useEffect(() => {
    if (!forUserId) { setTargetName(""); return; }
    let stale = false;
    supabase.from("profiles").select("full_name, email").eq("user_id", forUserId).maybeSingle()
      .then(({ data }) => {
        const p = data as { full_name?: string | null; email?: string | null } | null;
        if (!stale) setTargetName(p?.full_name?.trim() || p?.email || "");
      });
    return () => { stale = true; };
  }, [forUserId]);

  const [pwOpen,    setPwOpen]    = useState(false);
  const [pw,        setPw]        = useState("");
  const [pwConfirm, setPwConfirm] = useState("");
  const [pwShow,    setPwShow]    = useState(false);
  const [pwSaving,  setPwSaving]  = useState(false);
  const [pwError,   setPwError]   = useState("");

  /**
   * Change your own password, while signed in.
   *
   * The current password is not asked for. Supabase does not require it, and
   * demanding it here would only be theatre: whoever holds this session can
   * already read and write every report the account owns.
   */
  async function handleChangePassword() {
    const problem = passwordProblem(pw, pwConfirm);
    if (problem) { setPwError(problem); return; }
    setPwError("");
    setPwSaving(true);
    try {
      await setNewPassword(pw);
      setPw(""); setPwConfirm(""); setPwOpen(false);
      toast.success("הסיסמה עודכנה");
    } catch (err) {
      setPwError(authErrorMessage(err));
    } finally {
      setPwSaving(false);
    }
  }

  async function handleSignOut() {
    // Drop this account's cached reports before letting go of the session:
    // the next person to sign in on this phone must not find them.
    try {
      const userId = await currentUserId();
      if (userId) await clearCacheFor(userId);
    } catch (err) {
      console.warn("[sign-out] could not clear the cached reports", err);
    }
    await signOut();
    navigate("/auth");
  }

  /** A type's screen loads the settings afresh, so what was typed here and
   *  not yet saved would be gone on the way back. Save it on the way out;
   *  if that fails, stay, with what was typed still on screen. */
  async function openType(id: string) {
    if (dirty && !(await save())) return;
    navigate(`${base}/types/${id}`);
  }

  if (forUserId && loadFailed) {
    return (
      <AppShell>
        <PageHeader title="פרטים וחותמות" subtitle={targetName || undefined}
          onBack={() => navigate("/admin/users")} backLabel="חזרה למשתמשים" />
        <p className="px-4 pt-10 text-center text-sm text-muted-foreground" dir="rtl">
          ההגדרות של העובד לא נטענו. בדוק את החיבור ונסה שוב.
        </p>
      </AppShell>
    );
  }
  if (!s || !user) return null;
  const set = (patch: Partial<typeof s>) => setS((prev) => prev && { ...prev, ...patch });

  return (
    <AppShell>
      <PageHeader
        title={forUserId ? "פרטים וחותמות" : "הגדרות"}
        subtitle={forUserId ? targetName || undefined : undefined}
        onBack={() => navigate(forUserId ? "/admin/users" : "/")}
        backLabel={forUserId ? "חזרה למשתמשים" : "חזרה למסך הבית"}
        actions={!forUserId && isAdmin && (
          <>
            <HeaderLink onClick={() => navigate("/standards")} icon={BookOpen} tone="amber">מאגר ממצאים</HeaderLink>
            <HeaderLink onClick={() => navigate("/admin/users")} icon={Users} tone="emerald">משתמשים</HeaderLink>
          </>
        )}
      />

      <div className="ds-stack px-4 pb-10 pt-4" dir="rtl">
        {!isOwner && (
          <Hint>הפרטים, החותמות והגדרות הדוחות מוזנים ומתעדכנים על ידי הבעלים בלבד.</Hint>
        )}

        {isOwner && (
        <>
          <Section title="החברה" icon={Building2} flush>
            <Row label="שם">
              <RowInput value={s.companyName ?? ""} onChange={(v) => set({ companyName: v })}
                placeholder='יועצי נגישות מתו"ס' />
            </Row>
            <Row label="כתובת">
              <RowInput value={s.address ?? ""} onChange={(v) => set({ address: v })} placeholder="רחוב, עיר" />
            </Row>
          </Section>

        <Section title={forUserId ? "פרטי העובד" : "הפרטים שלי"} icon={UserRound} flush>
          <Row label="שם מלא">
            <RowInput value={s.consultantName ?? ""} onChange={(v) => set({ consultantName: v })}
              placeholder="השם שייחתם על הדוחות" />
          </Row>
          <Row label="טלפון">
            <RowInput value={s.phone ?? ""} onChange={(v) => set({ phone: v })} dir="ltr" inputMode="tel" />
          </Row>
          <Row label="דוא״ל">
            <RowInput value={s.email ?? ""} onChange={(v) => set({ email: v })} dir="ltr" inputMode="email" />
          </Row>
        </Section>

        {/* Asked for apart from the rest, and said why: the company's own
            reports never print it (the stamp is enough). Only the forms that
            belong to somebody else do. */}
        <Section title="לטפסים חיצוניים בלבד" flush>
          <Row label="תעודת זהות">
            <RowInput value={s.idNumber ?? ""} onChange={(v) => set({ idNumber: v || undefined })}
              dir="ltr" inputMode="numeric" placeholder="000000000" />
          </Row>
        </Section>
        <Hint>מודפסת רק בטופס 8 ובמבדק רווחה. בדוחות של החברה היא לא מופיעה.</Hint>

        <Button onClick={() => save()} disabled={saving} className="h-12 w-full gap-2 rounded-md text-base font-bold">
          <Save className="h-4 w-4" />
          {saving ? "שומר..." : "שמור"}
        </Button>

        <Section title="סוגי דוחות" icon={FileText} flush>
          {SETTINGS_TYPES.map(({ id, label }) => (
            <TypeRow
              key={id}
              label={label}
              color={surveyColor(id, isDark)}
              facts={typeFacts(s, id)}
              stamp={s.reportFormats?.[settingsSourceType(id)]?.signatureImage}
              configured={isTypeConfigured(s, id)}
              onClick={() => openType(id)}
            />
          ))}
        </Section>
        </>
        )}

        {!forUserId && isOwner && <OvertimeMailPanel ownerId={user.id} />}

        {!forUserId && isAdmin && <GoUsagePanel />}

        {!forUserId && (
        <Section title="החשבון" icon={KeyRound}>
          {/* Folded away until asked for: almost every visit here is about
              something else, and two password fields sitting open above the
              way out would be noise on every one of them. */}
          {!pwOpen ? (
            <Button onClick={() => { setPwError(""); setPwOpen(true); }} variant="outline"
              className="w-full gap-2 rounded-md">
              <KeyRound className="h-4 w-4" />
              שינוי סיסמה
            </Button>
          ) : (
            <Fields>
              <Field label="סיסמה חדשה" hint={`${MIN_PASSWORD_LENGTH} תווים לפחות`}>
                <Input type={pwShow ? "text" : "password"} autoComplete="new-password" dir="ltr"
                  value={pw} onChange={(e) => setPw(e.target.value)} placeholder="••••••••" />
              </Field>
              <Field label="אימות סיסמה">
                <Input type={pwShow ? "text" : "password"} autoComplete="new-password" dir="ltr"
                  value={pwConfirm} onChange={(e) => setPwConfirm(e.target.value)} placeholder="••••••••" />
              </Field>
              <Check checked={pwShow} onChange={setPwShow}>הצג סיסמה</Check>
              {pwError && <p className="text-sm font-medium text-destructive">{pwError}</p>}
              <div className="flex gap-2">
                <Button onClick={handleChangePassword} disabled={pwSaving} className="flex-1 gap-2 rounded-md">
                  <Save className="h-4 w-4" />
                  {pwSaving ? "שומר..." : "שמור סיסמה"}
                </Button>
                <Button onClick={() => { setPwOpen(false); setPw(""); setPwConfirm(""); setPwError(""); }}
                  disabled={pwSaving} variant="outline" className="rounded-md">ביטול</Button>
              </div>
            </Fields>
          )}

          <Button onClick={handleSignOut} variant="outline"
            className="w-full gap-2 rounded-md text-destructive hover:bg-destructive/10 hover:text-destructive">
            <LogOut className="h-4 w-4" />
            יציאה מהחשבון
          </Button>
        </Section>
        )}

        {/* So "which version am I on?" has an answer. */}
        <p className="pb-2 pt-1 text-center text-[11px] text-muted-foreground/70">{buildLabel()}</p>
      </div>
    </AppShell>
  );
}

/**
 * One survey type, as a row of the "סוגי דוחות" section: its name in its own
 * colour, the fixed values its reports are printed with, and its stamp when
 * it has one. The colour is a mark at the row's edge and the name — not a
 * wash over the whole row — so seven of them read as one list.
 */
function TypeRow({ label, color, facts, stamp, configured, onClick }: {
  label: string;
  color: string;
  facts: TypeFact[];
  stamp?: string;
  configured: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative flex w-full items-center gap-3 px-4 py-3 text-right transition-colors active:bg-muted/60"
    >
      <span aria-hidden className="absolute inset-y-2.5 right-0 w-[3px] rounded-l-full" style={{ background: color }} />
      <div className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold" style={{ color }}>{label}</span>
        {facts.length > 0 ? (
          <dl className="mt-1 space-y-0.5">
            {facts.map((f) => (
              <div key={f.label} className="flex gap-2 text-[13px] leading-snug">
                <dt className="shrink-0 text-muted-foreground">{f.label}</dt>
                <dd className="min-w-0 truncate text-foreground/90" dir="auto">{f.value}</dd>
              </div>
            ))}
          </dl>
        ) : !stamp && !configured && (
          <Hint className="mt-0.5 text-warning">לא הוגדר</Hint>
        )}
      </div>
      {stamp && (
        <img src={stamp} alt="חותמת" className="h-10 w-14 shrink-0 rounded-sm border border-border bg-white object-contain p-0.5" />
      )}
      <ChevronLeft className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden />
    </button>
  );
}
