import { createContext, useContext, useEffect, useRef, useState, ReactNode } from "react";
import { User } from "@supabase/supabase-js";
import { storedSessionUser } from "@/lib/stored-session";
import { supabase } from "@/lib/supabase";
import { withTimeout } from "@/lib/async";
import { cacheRole, readCachedRole } from "@/lib/role-cache";

export type UserRole = "owner" | "admin" | "employee";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  role: UserRole | null;
  isAdmin: boolean;
  /**
   * Reports belong to the person who wrote them, and only the owner reads
   * across accounts. An admin manages people — users, standards, hours — but
   * a manager is not a reader of other people's surveys, so דוחות החברה is
   * the owner's alone. Kept apart from isAdmin so that narrowing one does not
   * quietly narrow the other.
   */
  isOwner: boolean;
  refreshRole: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  role: null,
  isAdmin: false,
  isOwner: false,
  refreshRole: async () => {},
});

/**
 * The account's role, or null when the question could not be answered.
 *
 * Null is not "employee". A timeout on a weak connection used to demote an
 * owner, who then found דוחות החברה missing from the bar; the caller now
 * keeps what it knew instead. See lib/role-cache.
 */
async function fetchRole(userId: string): Promise<UserRole | null> {
  try {
    // Narrowed to the one field this reads: the builder is thenable rather
    // than a Promise, and its full response type has no shape a timeout
    // fallback could stand in for.
    const TIMED_OUT = Symbol("timeout");
    const result = await withTimeout<{ data: { role?: string } | null } | typeof TIMED_OUT>(
      (async () => {
        const res = await supabase.from("profiles").select("role").eq("user_id", userId).single();
        if (res.error) throw res.error;
        return { data: res.data as { role?: string } | null };
      })(),
      5000,
      TIMED_OUT,
    );
    if (result === TIMED_OUT) return null;
    const role = result.data?.role;
    // A row with no role is a real answer, and it means the plainest one.
    return role === "owner" || role === "admin" || role === "employee" ? role : "employee";
  } catch {
    return null;
  }
}

/**
 * Whoever the device still holds a session for, when the library hands over
 * none.
 *
 * The sign-in token lasts an hour. Opened after that with no signal — a
 * basement, a lift, a site with one bar — the library cannot renew it, and
 * says "no session": to the first question asked of it, and in the event it
 * sends when the app starts. That used to be read as "signed out", and a
 * consultant in the middle of a survey was put on the sign-in screen, which
 * needs the same network to let them back in.
 *
 * The library itself knows the difference: it deletes the stored session
 * when the server refuses it or somebody signs out, and keeps it when the
 * server simply could not be reached. So a session still in storage means
 * still signed in, and an empty one means what it says.
 */
function stillSignedIn(): User | null {
  return storedSessionUser();
}

/**
 * The same person, told again, is not a change. The app is drawn from what
 * the device holds and the server confirms a moment later; without this,
 * every screen would load its data a second time for the same account.
 */
function keepIfSame(prev: User | null, next: User | null): User | null {
  return prev && next && prev.id === next.id && prev.updated_at === next.updated_at ? prev : next;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState]  = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [role, setRole]       = useState<UserRole | null>(null);
  const mounted = useRef(true);
  const setUser = (next: User | null) => setUserState((prev) => keepIfSame(prev, next));

  async function loadRole(u: User | null) {
    if (!u) {
      // The remembered role is deliberately NOT cleared here. This runs
      // whenever the app does not know who is signed in, and during an
      // outage that is a passing state, not a decision — clearing it is how
      // an owner came back from a dropped connection as an employee, with
      // דוחות החברה gone and no server to ask. It is keyed by account, so
      // keeping it offers nothing to anyone else, and what the account may
      // actually read stays with RLS either way. signOut clears it, because
      // that is the moment somebody meant it.
      if (mounted.current) setRole(null);
      return;
    }
    // What the device remembers, right away, so the bar is right before the
    // network has said anything.
    const remembered = readCachedRole(u.id);
    if (remembered && mounted.current) setRole(remembered);

    const fresh = await fetchRole(u.id);
    if (fresh) {
      cacheRole(u.id, fresh);
      if (mounted.current) setRole(fresh);
    } else if (!remembered && mounted.current) {
      // Nothing known and nothing to be had: the least the app can offer.
      setRole("employee");
    }
  }

  async function refreshRole() {
    if (!user) return;
    const fresh = await fetchRole(user.id);
    if (!fresh) return;
    cacheRole(user.id, fresh);
    setRole(fresh);
  }

  useEffect(() => {
    mounted.current = true;

    const init = async () => {
      // A session the device already holds, in case the server cannot be
      // reached. Taken before the call, so the answer to "did it come back
      // in time" is never confused with "is anybody signed in".
      const known = storedSessionUser();
      // Somebody this device already knows, with a role it remembers: the
      // app is drawn now, and the server confirms behind it.
      //
      // It used to wait here for two answers from the server — who is signed
      // in, which needs the network whenever the hour-long token has run out,
      // and then their role — with a spinner over the whole app meanwhile.
      // That was every launch, and on a weak connection it was many seconds
      // of looking at nothing. Neither answer changes what is drawn in the
      // ordinary case; when one does (signed out elsewhere, a role changed),
      // the lines below still apply it the moment it arrives.
      const remembered = known ? readCachedRole(known.id) : null;
      if (known && remembered) {
        setUser(known);
        setRole(remembered);
        setLoading(false);
      }
      try {
        // The fallback is what this device already knows, so a call that
        // does not come back leaves the person exactly as signed in as they
        // were. It used to be "no session", which is why a server that went
        // quiet signed everybody out — and sent them to a login screen that
        // could not let them back in, being served by the same server.
        const u = await withTimeout(
          // "No session" from a call that could not reach the server is not
          // an answer — see stillSignedIn.
          supabase.auth.getSession().then((r) => r.data.session?.user ?? stillSignedIn()),
          8000,
          known,
        );
        if (!mounted.current) return;
        setUser(u);
        await loadRole(u);
      } catch {
        // Unreachable is not signed out.
        if (!mounted.current) return;
        setUser(known);
        await loadRole(known);
      } finally {
        if (mounted.current) setLoading(false);
      }
    };

    init();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        const u = session?.user ?? (event === "SIGNED_OUT" ? null : stillSignedIn());
        if (mounted.current) setUser(u);
        // Not awaited, and not even started inside this callback. The
        // library calls it while it still holds its own session lock, and
        // loadRole asks the database, which needs that same lock to read
        // the token: awaited here, the two waited on each other until the
        // five-second timeout in fetchRole let go — a five-second spinner
        // on every launch, whatever the connection.
        setTimeout(() => { void loadRole(u); }, 0);
      },
    );

    return () => {
      mounted.current = false;
      subscription.unsubscribe();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const isAdmin = role === "owner" || role === "admin";
  const isOwner = role === "owner";

  return (
    <AuthContext.Provider value={{ user, loading, role, isAdmin, isOwner, refreshRole }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
