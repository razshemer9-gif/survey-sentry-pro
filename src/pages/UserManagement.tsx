import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { KeyRound, RefreshCw, Stamp, UserPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { AppShell } from "@/components/AppShell";
import { Field, Hint, PageHeader, Section } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";

type Profile = {
  user_id: string;
  email: string;
  full_name: string | null;
  role: "owner" | "admin" | "employee";
  created_at: string;
};

const ROLE_LABELS: Record<string, string> = {
  owner: "בעלים",
  admin: "מנהל",
  employee: "עובד",
};

const ROLE_COLORS: Record<string, string> = {
  owner: "bg-amber-100 text-amber-800",
  admin: "bg-blue-100 text-blue-800",
  employee: "bg-gray-100 text-gray-700",
};

export default function UserManagement() {
  const navigate = useNavigate();
  const { user: currentUser, refreshRole, role: viewerRole } = useAuth();
  // Only the owner changes roles (the database refuses anyone else since the
  // role-escalation fix), so nobody else is shown the choice.
  const viewerIsOwner = viewerRole === "owner";
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading]   = useState(true);
  const [updating, setUpdating] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [creating, setCreating] = useState(false);
  // The row whose password box is open, and what is typed in it.
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [resetPw, setResetPw] = useState("");
  const [resetting, setResetting] = useState(false);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("profiles")
      .select("user_id, email, full_name, role, created_at")
      .order("created_at");
    if (error) toast.error("שגיאה בטעינת משתמשים");
    else setProfiles((data as Profile[]) ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const changeRole = async (userId: string, newRole: string) => {
    setUpdating(userId);
    const { error } = await supabase
      .from("profiles")
      .update({ role: newRole })
      .eq("user_id", userId);
    if (error) {
      toast.error("שגיאה בעדכון תפקיד");
    } else {
      toast.success("תפקיד עודכן");
      if (userId === currentUser?.id) await refreshRole();
      await load();
    }
    setUpdating(null);
  };

  /**
   * Name an account, or rename one.
   *
   * Only the owner does this (owner decision 13.12.2026; the database refuses
   * anyone else, and the box is disabled for them).
   *
   * This is the name the person is greeted by, and it is set here so that
   * nobody has to set it for themselves: a consultant who has never opened
   * הגדרות is still greeted by name on their first launch. Whoever wants to
   * be called something else can still say so there, and that wins.
   */
  const changeName = async (userId: string, name: string) => {
    const trimmed = name.trim();
    setUpdating(userId);
    const { error } = await supabase
      .from("profiles")
      .update({ full_name: trimmed || null })
      .eq("user_id", userId);
    if (error) toast.error("שגיאה בעדכון השם");
    else {
      toast.success(trimmed ? `השם עודכן ל"${trimmed}"` : "השם הוסר");
      await load();
    }
    setUpdating(null);
  };

  /**
   * Opening an account is done by the server, not here.
   * The key that can create a user has full run of the database, and this app
   * is a static site — anything it holds is readable by anyone who opens the
   * page. So the request goes to the create-user function, which checks that
   * the caller is the owner before it uses that key (only the owner opens
   * accounts, owner decision 05.12.2026).
   */
  const createUser = async () => {
    const email = newEmail.trim().toLowerCase();
    if (!email || newPassword.length < 8) {
      toast.error("יש להזין דוא\"ל וסיסמה באורך 8 תווים לפחות");
      return;
    }
    setCreating(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-user", {
        body: { email, password: newPassword },
      });
      // A refused request carries its reason in the body, not in `error`.
      const failure = (data as { error?: string } | null)?.error;
      if (error || failure) throw new Error(failure || error?.message || "שגיאה");

      // The name goes on straight after, as a second step rather than inside
      // the function: the owner may write any profile row, so this
      // needs nothing the page does not already have. If it fails the account
      // still exists and can be named from the list below — better than
      // refusing to open an account over a greeting.
      const createdId = (data as { user_id?: string } | null)?.user_id;
      const name = newName.trim();
      if (createdId && name) {
        const { error: nameErr } = await supabase
          .from("profiles").update({ full_name: name }).eq("user_id", createdId);
        if (nameErr) toast.warning("החשבון נפתח, אך השם לא נשמר. אפשר להזין אותו ברשימה.");
      }

      toast.success(name ? `נפתח חשבון עבור ${name}` : `נפתח חשבון עבור ${email}`);
      setNewEmail("");
      setNewName("");
      setNewPassword("");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "שגיאה בפתיחת החשבון");
    } finally {
      setCreating(false);
    }
  };

  /**
   * Give an employee a new password. Employees have no settings screen of
   * their own (owner decision 20.12.2026), so this is how a forgotten
   * password is replaced. Done by the set-user-password function, which
   * checks that the caller is the owner, for the same reason as createUser.
   */
  const resetPassword = async (userId: string, label: string) => {
    if (resetPw.length < 8) {
      toast.error("הסיסמה חייבת להיות באורך 8 תווים לפחות");
      return;
    }
    setResetting(true);
    try {
      const { data, error } = await supabase.functions.invoke("set-user-password", {
        body: { user_id: userId, password: resetPw },
      });
      const failure = (data as { error?: string } | null)?.error;
      if (error || failure) throw new Error(failure || error?.message || "שגיאה");
      toast.success(`הסיסמה של ${label} עודכנה`);
      setResetFor(null);
      setResetPw("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "שגיאה באיפוס הסיסמה");
    } finally {
      setResetting(false);
    }
  };

  return (
    <AppShell>
      <PageHeader
        title="משתמשים והרשאות"
        subtitle={`${profiles.length} משתמשים`}
        onBack={() => navigate("/settings")}
        backLabel="חזרה להגדרות"
        actions={
          <button
            onClick={load}
            className="toolbar-action grid h-10 w-10 place-items-center rounded-full transition-colors"
            aria-label="רענן"
            title="רענן"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        }
      />

      <div className="ds-stack px-4 pt-4 pb-8" dir="rtl">

        {/* Opening an account. Registration is closed to the public, so this
            is the way in for a new member of the team. Only the owner opens
            accounts; the server function refuses anyone else. */}
        {viewerIsOwner && (
        <Section title="פתיחת חשבון חדש" icon={UserPlus}>
          <Hint>המשתמש ייפתח כ"עובד" ויוכל להתחבר מיד. אפשר לשנות לו הרשאה ברשימה שלמטה.</Hint>
          {/* The name first, because it is the only human thing on the form —
              and because filling it in here is what saves the new consultant
              from having to fill anything in at all. */}
          <Field label="שם לתצוגה">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              autoComplete="off"
              placeholder="איך לפנות אליו — למשל: זיו"
            />
          </Field>
          <Field label="דואר אלקטרוני">
            <Input
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              type="email"
              dir="ltr"
              autoComplete="off"
              placeholder="name@example.com"
            />
          </Field>
          <Field label="סיסמה ראשונית" hint="8 תווים לפחות">
            <Input
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              type="text"
              dir="ltr"
              autoComplete="off"
              placeholder="הסיסמה שתמסור לו"
            />
          </Field>
          <Button onClick={createUser} disabled={creating} className="w-full gap-2 rounded-md">
            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
            פתח חשבון
          </Button>
        </Section>
        )}

        {loading ? (
          <p className="text-center text-sm text-muted-foreground py-10">טוען...</p>
        ) : profiles.length === 0 ? (
          <p className="text-center text-sm text-muted-foreground py-10">אין משתמשים</p>
        ) : (
          profiles.map((p) => {
            const isSelf = p.user_id === currentUser?.id;
            const isOwner = p.role === "owner";
            return (
              <div
                key={p.user_id}
                className="ds-section p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {/* The name is typed here rather than read here. The four
                        accounts that existed before this field did have no
                        name at all, and asking each person to go and set
                        their own is the errand this screen exists to spare
                        them. Saved when the box loses focus, so there is no
                        button to find.
                        Keyed by the stored name so that a change made
                        elsewhere replaces what is in the box. */}
                    <div className="flex items-center gap-2">
                      <Input
                        key={p.full_name ?? ""}
                        defaultValue={p.full_name ?? ""}
                        placeholder="ללא שם — הקלד כדי להוסיף"
                        aria-label={`שם לתצוגה עבור ${p.email}`}
                        disabled={updating === p.user_id || !viewerIsOwner}
                        className="h-9 font-semibold"
                        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                        onBlur={(e) => {
                          const next = e.target.value.trim();
                          if (next !== (p.full_name ?? "").trim()) changeName(p.user_id, next);
                        }}
                      />
                      {isSelf && (
                        <span className="shrink-0 text-[10px] bg-primary/10 text-primary rounded-full px-2 py-0.5 font-semibold">
                          אני
                        </span>
                      )}
                    </div>
                    <p className="ds-hint mt-1 truncate" dir="ltr" style={{ textAlign: "right" }}>{p.email}</p>
                    <p className="ds-hint">
                      הצטרף: {new Date(p.created_at).toLocaleDateString("he-IL")}
                    </p>
                  </div>

                  {/* Own row, owner row, or a viewer who is not the owner — badge only */}
                  {isSelf || isOwner || !viewerIsOwner ? (
                    <span
                      className={`text-xs font-semibold rounded-full px-3 py-1 shrink-0 ${ROLE_COLORS[p.role]}`}
                    >
                      {ROLE_LABELS[p.role]}
                    </span>
                  ) : (
                    <Select
                      value={p.role}
                      onValueChange={(v) => changeRole(p.user_id, v)}
                      disabled={updating === p.user_id}
                    >
                      <SelectTrigger className="w-28 h-8 text-xs shrink-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent dir="rtl">
                        <SelectItem value="admin">מנהל</SelectItem>
                        <SelectItem value="employee">עובד</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </div>
                {/* The employee's details and stamps: entered here by the
                    owner, since the employee can no longer reach them. The
                    owner's own are on his הגדרות screen. */}
                {viewerIsOwner && !isSelf && (
                  <Button
                    variant="outline" size="sm"
                    className="mt-3 w-full gap-2 rounded-md"
                    onClick={() => navigate(`/admin/users/${p.user_id}/settings`)}
                  >
                    <Stamp className="h-4 w-4" />
                    פרטים וחותמות
                  </Button>
                )}
                {viewerIsOwner && !isSelf && !isOwner && (
                  resetFor !== p.user_id ? (
                    <Button
                      variant="outline" size="sm"
                      className="mt-2 w-full gap-2 rounded-md"
                      onClick={() => { setResetFor(p.user_id); setResetPw(""); }}
                    >
                      <KeyRound className="h-4 w-4" />
                      איפוס סיסמה
                    </Button>
                  ) : (
                    <div className="mt-2 space-y-2">
                      <Field label="סיסמה חדשה" hint="8 תווים לפחות">
                        <Input
                          value={resetPw}
                          onChange={(e) => setResetPw(e.target.value)}
                          type="text"
                          dir="ltr"
                          autoComplete="off"
                          placeholder="הסיסמה שתמסור לו"
                        />
                      </Field>
                      <div className="flex gap-2">
                        <Button size="sm" className="flex-1 gap-2 rounded-md" disabled={resetting}
                          onClick={() => resetPassword(p.user_id, p.full_name?.trim() || p.email)}>
                          {resetting ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                          שמור סיסמה
                        </Button>
                        <Button size="sm" variant="outline" className="rounded-md" disabled={resetting}
                          onClick={() => { setResetFor(null); setResetPw(""); }}>
                          ביטול
                        </Button>
                      </div>
                    </div>
                  )
                )}
              </div>
            );
          })
        )}


      </div>
    </AppShell>
  );
}
