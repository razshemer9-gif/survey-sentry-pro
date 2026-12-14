import { lazy, Suspense } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { GAG_SEEN_KEY } from "./key";

/**
 * Who gets the one-time joke, and until when (owner, 14.12.2026).
 *
 * One account, once per device, and only until the end of the day it was
 * asked for — after that this renders nothing for anyone, and the whole
 * src/gag folder can be deleted.
 */
const TARGET_USER_ID = "730316ae-c66a-44b6-9f30-991cd66b9f20";
const EXPIRES_AT = Date.parse("2026-12-14T21:59:00Z"); // 23:59 in Israel


const OneTimeGag = lazy(() => import("./OneTimeGag"));

function alreadySeen(): boolean {
  try { return localStorage.getItem(GAG_SEEN_KEY) !== null; } catch { return true; }
}

// Read once per page load: the joke marks itself seen as it opens, and must
// not vanish on the re-render that follows.
const seenAtLoad = alreadySeen();

export function GagGate() {
  const { user } = useAuth();
  if (user?.id !== TARGET_USER_ID || seenAtLoad || Date.now() > EXPIRES_AT) return null;
  return <Suspense fallback={null}><OneTimeGag /></Suspense>;
}
