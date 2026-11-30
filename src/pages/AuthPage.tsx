import { useState, FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { sendPasswordReset, signIn } from "@/lib/auth";
import { authErrorMessage } from "@/lib/auth-errors";
import AuthShell from "./AuthShell";

/** Which of the two things this page does is on screen. */
type Mode = "login" | "forgot" | "sent";

export default function AuthPage() {
  const navigate = useNavigate();

  const [mode, setMode] = useState<Mode>("login");

  const [loginEmail,    setLoginEmail]    = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginLoading,  setLoginLoading]  = useState(false);
  const [loginError,    setLoginError]    = useState("");
  const [showLoginPwd,  setShowLoginPwd]  = useState(false);

  const [resetEmail,   setResetEmail]   = useState("");
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError,   setResetError]   = useState("");

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setLoginError("");
    setLoginLoading(true);
    try {
      const timeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("הבקשה לקחה יותר מדי זמן — בדוק חיבור לאינטרנט ונסה שוב")), 12000)
      );
      await Promise.race([signIn(loginEmail, loginPassword), timeout]);
      navigate("/");
    } catch (err: unknown) {
      setLoginError(authErrorMessage(err));
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleReset(e: FormEvent) {
    e.preventDefault();
    setResetError("");
    setResetLoading(true);
    try {
      await sendPasswordReset(resetEmail);
      setMode("sent");
    } catch (err: unknown) {
      setResetError(authErrorMessage(err));
    } finally {
      setResetLoading(false);
    }
  }

  /** Carry a typed address between the two forms, so nobody types it twice. */
  function goToForgot() {
    setResetEmail(loginEmail);
    setResetError("");
    setMode("forgot");
  }

  function goToLogin() {
    setLoginError("");
    setMode("login");
  }

  const title =
    mode === "login" ? "התחברות" : mode === "forgot" ? "שחזור סיסמה" : "נשלח אליך מייל";

  return (
    <AuthShell title={title}>

      {/* Accounts are opened by the owner from ניהול משתמשים, not from this
          page. Signing in and recovering a forgotten password are the only
          two things it does. */}

      {mode === "login" && (
        <form onSubmit={handleLogin} className="ap-form">
          <div className="ap-field">
            <label htmlFor="login-email" className="ap-label">דואר אלקטרוני</label>
            <input
              id="login-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              dir="ltr"
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              required
              disabled={loginLoading}
              className="ap-input"
              placeholder="your@email.com"
            />
          </div>

          <div className="ap-field">
            <label htmlFor="login-password" className="ap-label">סיסמה</label>
            <input
              id="login-password"
              type={showLoginPwd ? "text" : "password"}
              autoComplete="current-password"
              dir="ltr"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              required
              disabled={loginLoading}
              className="ap-input"
              placeholder="••••••••"
            />
            <label className="ap-show-pwd">
              <input
                type="checkbox"
                checked={showLoginPwd}
                onChange={(e) => setShowLoginPwd(e.target.checked)}
              />
              הצג סיסמה
            </label>
          </div>

          {loginError && <p className="ap-error">{loginError}</p>}

          <button type="submit" className="ap-btn" disabled={loginLoading}>
            {loginLoading ? "מתחבר..." : "התחבר"}
          </button>

          <button type="button" className="ap-link" onClick={goToForgot}>
            שכחתי סיסמה
          </button>
        </form>
      )}

      {mode === "forgot" && (
        <form onSubmit={handleReset} className="ap-form">
          <p className="ap-note">
            הזן את כתובת הדואר האלקטרוני שלך ונשלח אליה קישור לקביעת סיסמה חדשה.
          </p>

          <div className="ap-field">
            <label htmlFor="reset-email" className="ap-label">דואר אלקטרוני</label>
            <input
              id="reset-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              dir="ltr"
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              required
              disabled={resetLoading}
              className="ap-input"
              placeholder="your@email.com"
            />
          </div>

          {resetError && <p className="ap-error">{resetError}</p>}

          <button type="submit" className="ap-btn" disabled={resetLoading}>
            {resetLoading ? "שולח..." : "שלח קישור"}
          </button>

          <button type="button" className="ap-link" onClick={goToLogin}>
            חזרה להתחברות
          </button>
        </form>
      )}

      {mode === "sent" && (
        <div className="ap-form">
          {/* Says the same thing whether or not the address has an account.
              The server answers identically, and so does this: "there is no
              account for that address" would tell anyone who asks who works
              at the company. */}
          <div className="ap-success">
            <div className="ap-success-title">הקישור נשלח</div>
            <div className="ap-success-sub">
              אם הכתובת רשומה במערכת, יישלח אליה קישור לקביעת סיסמה חדשה.
              בדוק גם בתיקיית הספאם. הקישור תקף לזמן מוגבל.
            </div>
          </div>

          <button type="button" className="ap-btn" onClick={goToLogin}>
            חזרה להתחברות
          </button>
        </div>
      )}

    </AuthShell>
  );
}
