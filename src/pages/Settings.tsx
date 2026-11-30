import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, BookOpen, ChevronLeft, KeyRound, LogOut, Save, Users } from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/AppShell";
import { Field } from "@/components/Field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Group, GroupHeader, Row, RowInput } from "@/components/settings/Rows";
import { useSettings } from "@/hooks/use-settings";
import { useResolvedTheme } from "@/hooks/use-theme";
import { SETTINGS_TYPES, TypeFact, isTypeConfigured, typeFacts } from "@/lib/settings-types";
import { surveyColor } from "@/lib/survey-colors";
import { useAuth } from "@/contexts/AuthContext";
import { currentUserId } from "@/lib/current-user";
import { setNewPassword, signOut } from "@/lib/auth";
import { authErrorMessage } from "@/lib/auth-errors";
import { MIN_PASSWORD_LENGTH, passwordProblem } from "@/lib/password-recovery";
import { clearCacheFor } from "@/lib/offline-db";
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
 */
export default function Settings() {
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth();
  const { settings: s, setSettings: setS, save, saving, dirty } = useSettings();
  const isDark = useResolvedTheme() === "dark";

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
    navigate(`/settings/types/${id}`);
  }

  if (!s || !user) return null;
  const set = (patch: Partial<typeof s>) => setS((prev) => prev && { ...prev, ...patch });

  return (
    <AppShell>
      <header className="brand-gradient safe-top px-5 pb-5 pt-4 text-white shadow-elev">
        <div className="flex items-center justify-between">
          <button
            onClick={() => navigate("/")}
            aria-label="חזרה למסך הבית"
            className="toolbar-action toolbar-action-primary grid h-10 w-10 place-items-center rounded-full transition-colors active:scale-95"
          >
            <ArrowRight className="h-5 w-5" />
          </button>
          {/* The two management screens, each in a colour of its own and
              named, so they read as places to go rather than as two grey
              squares that have to be guessed at. */}
          {/* opacity: the header rule that greys out a secondary screen's
              eyebrow line would otherwise catch this row too. */}
          {isAdmin && (
            <div className="flex items-center gap-2" style={{ opacity: 1, letterSpacing: "normal" }}>
              <button onClick={() => navigate("/standards")}
                className="flex h-10 items-center gap-1.5 rounded-lg bg-amber-400 px-3 text-sm font-bold text-slate-900 shadow-md transition hover:bg-amber-300 active:scale-95">
                <BookOpen className="h-4 w-4" />
                מאגר ממצאים
              </button>
              <button onClick={() => navigate("/admin/users")}
                className="flex h-10 items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-sm font-bold text-white shadow-md transition hover:bg-emerald-400 active:scale-95">
                <Users className="h-4 w-4" />
                משתמשים
              </button>
            </div>
          )}
        </div>
        <h1 className="mt-3 text-2xl font-extrabold">הגדרות</h1>
      </header>

      <div className="space-y-1 px-4 pb-10 pt-2" dir="rtl">
        {isAdmin && (
          <>
            <GroupHeader>החברה</GroupHeader>
            <Group>
              <Row label="שם">
                <RowInput value={s.companyName ?? ""} onChange={(v) => set({ companyName: v })}
                  placeholder='יועצי נגישות מתו"ס' />
              </Row>
              <Row label="כתובת">
                <RowInput value={s.address ?? ""} onChange={(v) => set({ address: v })} placeholder="רחוב, עיר" />
              </Row>
            </Group>
          </>
        )}

        <GroupHeader>הפרטים שלי</GroupHeader>
        <Group>
          <Row label="שם מלא">
            <RowInput value={s.consultantName ?? ""} onChange={(v) => set({ consultantName: v })}
              placeholder="השם שייחתם על הדוחות" />
          </Row>
          <Row label="תעודת זהות">
            <RowInput value={s.idNumber ?? ""} onChange={(v) => set({ idNumber: v || undefined })}
              dir="ltr" inputMode="numeric" placeholder="000000000" />
          </Row>
          <Row label="טלפון">
            <RowInput value={s.phone ?? ""} onChange={(v) => set({ phone: v })} dir="ltr" inputMode="tel" />
          </Row>
          <Row label="דוא״ל">
            <RowInput value={s.email ?? ""} onChange={(v) => set({ email: v })} dir="ltr" inputMode="email" />
          </Row>
        </Group>

        <Button onClick={() => save()} disabled={saving} className="mt-5 h-12 w-full gap-2 rounded-xl text-base font-bold">
          <Save className="h-4 w-4" />
          {saving ? "שומר..." : "שמור"}
        </Button>

        <GroupHeader>סוגי דוחות</GroupHeader>
        <div className="space-y-2.5">
          {SETTINGS_TYPES.map(({ id, label }) => (
            <TypeCard
              key={id}
              label={label}
              color={surveyColor(id, isDark)}
              facts={typeFacts(s, id)}
              stamp={s.reportFormats?.[id]?.signatureImage}
              configured={isTypeConfigured(s, id)}
              onClick={() => openType(id)}
            />
          ))}
        </div>
        <GroupHeader>החשבון</GroupHeader>

        {/* Folded away until asked for: almost every visit here is about
            something else, and two password fields sitting open above the way
            out would be noise on every one of them. */}
        <div className="pt-2">
          {!pwOpen ? (
            <Button onClick={() => { setPwError(""); setPwOpen(true); }} variant="outline"
              className="w-full gap-2 rounded-xl">
              <KeyRound className="h-4 w-4" />
              שינוי סיסמה
            </Button>
          ) : (
            <div className="space-y-3 rounded-xl bg-card p-4">
              <Field label="סיסמה חדשה">
                <Input type={pwShow ? "text" : "password"} autoComplete="new-password" dir="ltr"
                  value={pw} onChange={(e) => setPw(e.target.value)} placeholder="••••••••" />
                <p className="pt-1 text-xs text-muted-foreground">{MIN_PASSWORD_LENGTH} תווים לפחות</p>
              </Field>
              <Field label="אימות סיסמה">
                <Input type={pwShow ? "text" : "password"} autoComplete="new-password" dir="ltr"
                  value={pwConfirm} onChange={(e) => setPwConfirm(e.target.value)} placeholder="••••••••" />
              </Field>
              <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-muted-foreground">
                <input type="checkbox" checked={pwShow} onChange={(e) => setPwShow(e.target.checked)}
                  className="h-4 w-4 cursor-pointer" />
                הצג סיסמה
              </label>
              {pwError && <p className="text-sm font-medium text-destructive">{pwError}</p>}
              <div className="flex gap-2">
                <Button onClick={handleChangePassword} disabled={pwSaving} className="flex-1 gap-2 rounded-xl">
                  <Save className="h-4 w-4" />
                  {pwSaving ? "שומר..." : "שמור סיסמה"}
                </Button>
                <Button onClick={() => { setPwOpen(false); setPw(""); setPwConfirm(""); setPwError(""); }}
                  disabled={pwSaving} variant="outline" className="rounded-xl">ביטול</Button>
              </div>
            </div>
          )}
        </div>

        <Button onClick={handleSignOut} variant="outline" size="lg"
          className="mt-2 w-full gap-2 rounded-xl text-destructive hover:bg-destructive/10 hover:text-destructive">
          <LogOut className="h-5 w-5" />
          יציאה מהחשבון
        </Button>

        {/* So "which version am I on?" has an answer. */}
        <p className="pb-2 pt-5 text-center text-[11px] text-muted-foreground/70">{buildLabel()}</p>
      </div>
    </AppShell>
  );
}

/**
 * One survey type, as a card in its own colour: its name, the fixed values
 * its reports are printed with, and its stamp when it has one. A type with
 * nothing set says so, in a colour that is not the type's own, so the ones
 * still waiting stand out from the ones that are ready.
 */
function TypeCard({ label, color, facts, stamp, configured, onClick }: {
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
      className="relative flex w-full items-stretch gap-3 overflow-hidden rounded-2xl border p-4 pr-5 text-right transition active:scale-[0.99]"
      style={{
        borderColor: color + "55",
        background: `linear-gradient(to left, ${color}22, ${color}08 55%), hsl(var(--card))`,
      }}
    >
      <span aria-hidden className="absolute inset-y-0 right-0 w-1.5" style={{ background: color }} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
          <span className="text-[16px] font-extrabold" style={{ color }}>{label}</span>
        </div>
        {facts.length > 0 ? (
          <dl className="mt-2 space-y-1 text-[13px]">
            {facts.map((f) => (
              <div key={f.label} className="flex gap-2">
                <dt className="shrink-0 text-muted-foreground">{f.label}</dt>
                <dd className="min-w-0 truncate font-medium text-foreground" dir="auto">{f.value}</dd>
              </div>
            ))}
          </dl>
        ) : !stamp && (
          <p className="mt-2 text-[13px] font-medium text-amber-600 dark:text-amber-400">
            {configured ? "מוגדר" : "לא הוגדר — הקש כדי להגדיר"}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end justify-between gap-2">
        <ChevronLeft className="h-5 w-5" style={{ color }} aria-hidden />
        {stamp && (
          <img src={stamp} alt="חותמת" className="h-11 w-16 rounded-md border bg-white object-contain p-0.5"
            style={{ borderColor: color + "55" }} />
        )}
      </div>
    </button>
  );
}
