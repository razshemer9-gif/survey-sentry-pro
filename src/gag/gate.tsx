import { lazy, Suspense, useMemo } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { GAG_SEEN_KEY } from "./key";

/**
 * Who gets the one-time joke, and until when (owner, 14.12.2026).
 *
 * One account (and the owner, who asked to see it), once per device, and only until the end of the day it was
 * asked for — after that this renders nothing for anyone, and the whole
 * src/gag folder can be deleted.
 */
const TARGET_USER_ID = "730316ae-c66a-44b6-9f30-991cd66b9f20";
const OWNER_USER_ID = "96ac8c30-9dcd-4b2b-ba0d-789040435ae6"; // asked to see how it came out

/**
 * The device's "already shown" mark for an account, or null when the joke is
 * not for that account. The owner's mark has its own name with a number in
 * it: raising the number shows it to the owner once more, and to nobody else.
 */
function seenKeyFor(userId: string | undefined): string | null {
  // Numbered too: the first showing had no sound, so it is shown once more.
  if (userId === TARGET_USER_ID) return `${GAG_SEEN_KEY}.target.2`;
  if (userId === OWNER_USER_ID) return `${GAG_SEEN_KEY}.owner.4`;
  return null;
}

const EXPIRES_AT = Date.parse("2026-12-14T21:59:00Z"); // 23:59 in Israel


const OneTimeGag = lazy(() => import("./OneTimeGag"));

function alreadySeen(key: string): boolean {
  try { return localStorage.getItem(key) !== null; } catch { return true; }
}

export function GagGate() {
  const { user } = useAuth();
  const seenKey = seenKeyFor(user?.id);
  // Read once per account: the joke marks itself seen as it opens, and must
  // not vanish on the re-render that follows.
  const show = useMemo(
    () => seenKey !== null && !alreadySeen(seenKey) && Date.now() <= EXPIRES_AT,
    [seenKey],
  );
  if (!show || seenKey === null) return null;
  return <Suspense fallback={null}><OneTimeGag seenKey={seenKey} /></Suspense>;
}
