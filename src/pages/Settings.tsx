import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, BookOpen, KeyRound, LogOut, Save, Users } from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/AppShell";
import { Field } from "@/components/Field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Group, GroupHeader, Row, RowInput } from "@/components/settings/Rows";
import { useSettings } from "@/hooks/use-settings";
import { useAuth } from "@/contexts/AuthContext";
import { currentUserId } from "@/lib/current-user";
import { setNewPassword, signOut } from "@/lib/auth";
import { authErrorMessage } from "@/lib/auth-errors";
import { MIN_PASSWORD_LENGTH, passwordProblem } from "@/lib/password-recovery";
import { clearCacheFor } from "@/lib/offline-db";
import { buildLabel } from "@/lib/build-version";

/**
 * The settings, as three screens rather than one page of seven tabs.
 *
 * This one holds what every report reads: the company, the person, and the
 * two registrations טופס 8 prints. What belongs to a single survey type is a
 * tap away, in a list, because five of the seven tabs were drawing exactly
 * the same seven boxes and four of those boxes had never been filled in.
 *
 * Values are rows rather than boxed inputs. A label on the right, its value
 * on the left, hairlines between — so that reading the screen is possible
 * without reading seven captions explaining what each section is for.
 */
export default function Settings() {
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth();
  const { settings: s, setSettings: setS, save, saving } = useSettings();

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

  if (!s || !user) return null;
  const set = (patch: Partial<typeof s>) => setS((prev) => prev && { ...prev, ...patch });

  return (
    <AppShell>
      <header className="brand-gradient safe-top px-5 pb-5 pt-4 text-white shadow-elev">
        <div className="flex items-center justify-between">
          <button
            onClick={() => navigate("/")}
            aria-label="חזרה למסך הבית"
            className="toolbar-action grid h-10 w-10 place-items-center rounded-full transition-colors"
          >
            <ArrowRight className="h-5 w-5" />
          </button>
          {/* The two management screens leave this one rather than change
              anything on it, which is what the arrow opposite them does too. */}
          {isAdmin && (
            <div className="flex items-center gap-1">
              <button onClick={() => navigate("/standards")} aria-label="מאגר ממצאים" title="מאגר ממצאים"
                className="toolbar-action grid h-10 w-10 place-items-center rounded-full transition-colors">
                <BookOpen className="h-5 w-5" />
              </button>
              <button onClick={() => navigate("/admin/users")} aria-label="ניהול משתמשים" title="ניהול משתמשים"
                className="toolbar-action grid h-10 w-10 place-items-center rounded-full transition-colors">
                <Users className="h-5 w-5" />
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
          <Row label="מספר רישיון">
            <RowInput value={s.license ?? ""} onChange={(v) => set({ license: v })} dir="ltr" />
          </Row>
        </Group>

        {/* Two registrations, one person. טופס 8 prints both, three times
            over — in the expert's table, beside the signature, and in the
            details table. */}
        <GroupHeader>מורשה נגישות — פנקס הרשם</GroupHeader>
        <Group>
          <Row label='מתו"ס'>
            <RowInput value={s.accessibilityMatosRegistration ?? ""}
              onChange={(v) => set({ accessibilityMatosRegistration: v || undefined })} dir="ltr" />
          </Row>
          <Row label='שם הפנקס — מתו"ס'>
            <RowInput value={s.accessibilityMatosRegistry ?? ""}
              onChange={(v) => set({ accessibilityMatosRegistry: v || undefined })} />
          </Row>
          <Row label="שירות">
            <RowInput value={s.accessibilityServiceRegistration ?? ""}
              onChange={(v) => set({ accessibilityServiceRegistration: v || undefined })} dir="ltr" />
          </Row>
          <Row label="שם הפנקס — שירות">
            <RowInput value={s.accessibilityServiceRegistry ?? ""}
              onChange={(v) => set({ accessibilityServiceRegistry: v || undefined })} />
          </Row>
        </Group>

        <div className="pt-5">
          <Group>
            <Row label="סוגי דוחות" onClick={() => navigate("/settings/types")} />
          </Group>
        </div>

        <Button onClick={save} disabled={saving} className="mt-5 h-12 w-full gap-2 rounded-xl text-base font-bold">
          <Save className="h-4 w-4" />
          {saving ? "שומר..." : "שמור"}
        </Button>

        <GroupHeader>החשבון</GroupHeader>
        <Group>
          <Row label="מצב תצוגה"><ThemeToggle /></Row>
        </Group>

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
