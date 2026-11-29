import { FormEvent, useState } from "react";
import { setNewPassword } from "@/lib/auth";
import { authErrorMessage } from "@/lib/auth-errors";
import { MIN_PASSWORD_LENGTH, passwordProblem, type RecoveryCallback } from "@/lib/password-recovery";
import AuthShell from "./AuthShell";

/**
 * Choosing a new password after following the emailed link.
 *
 * Shown above the router rather than at a route of its own. The token arrives
 * in the same hash the router reads, so by the time a route could be matched
 * the address is either nonsense or already wiped — see lib/password-recovery
 * for the whole story. Living outside the router means this screen does not
 * depend on the address at all, and cannot be raced by it.
 *
 * It also sits outside AuthProvider, which is why it talks to lib/auth
 * directly: the session it needs is the one the link just established, and
 * the server is what judges it.
 */
export default function SetPasswordPage({
  callback,
  onDone,
}: {
  callback: Extract<RecoveryCallback, { kind: "recovery" } | { kind: "error" }>;
  onDone: (to: "app" | "signIn") => void;
}) {
  const [password, setPassword]   = useState("");
  const [confirm,  setConfirm]    = useState("");
  const [show,     setShow]       = useState(false);
  const [saving,   setSaving]     = useState(false);
  const [error,    setError]      = useState("");
  const [done,     setDone]       = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();

    // Judged here before the server is troubled, so the two commonest
    // mistakes — too short, and the two copies not matching — are answered
    // instantly and without a round trip.
    const problem = passwordProblem(password, confirm);
    if (problem) {
      setError(problem);
      return;
    }

    setError("");
    setSaving(true);
    try {
      await setNewPassword(password);
      setDone(true);
    } catch (err: unknown) {
      setError(authErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (callback.kind === "error") {
    return (
      <AuthShell title="הקישור אינו תקף">
        <div className="ap-form">
          <p className="ap-error">{callback.message}</p>
          <button type="button" className="ap-btn" onClick={() => onDone("signIn")}>
            חזרה להתחברות
          </button>
        </div>
      </AuthShell>
    );
  }

  if (done) {
    return (
      <AuthShell title="הסיסמה עודכנה">
        <div className="ap-form">
          <div className="ap-success">
            <div className="ap-success-title">הסיסמה החדשה נשמרה</div>
            <div className="ap-success-sub">
              מעתה התחבר איתה. אתה מחובר כרגע, אפשר להמשיך ישר לעבודה.
            </div>
          </div>
          <button type="button" className="ap-btn" onClick={() => onDone("app")}>
            המשך למערכת
          </button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="קביעת סיסמה חדשה">
      <form onSubmit={handleSubmit} className="ap-form">
        <p className="ap-note">בחר סיסמה חדשה לחשבון שלך.</p>

        <div className="ap-field">
          <label htmlFor="new-password" className="ap-label">סיסמה חדשה</label>
          <input
            id="new-password"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            dir="ltr"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            disabled={saving}
            className="ap-input"
            placeholder="••••••••"
          />
          <p className="ap-hint">{MIN_PASSWORD_LENGTH} תווים לפחות</p>
        </div>

        <div className="ap-field">
          <label htmlFor="confirm-password" className="ap-label">אימות סיסמה</label>
          <input
            id="confirm-password"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            dir="ltr"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
            disabled={saving}
            className="ap-input"
            placeholder="••••••••"
          />
          <label className="ap-show-pwd">
            <input
              type="checkbox"
              checked={show}
              onChange={(e) => setShow(e.target.checked)}
            />
            הצג סיסמה
          </label>
        </div>

        {error && <p className="ap-error">{error}</p>}

        <button type="submit" className="ap-btn" disabled={saving}>
          {saving ? "שומר..." : "שמור סיסמה"}
        </button>
      </form>
    </AuthShell>
  );
}
