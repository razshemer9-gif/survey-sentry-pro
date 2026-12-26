/**
 * Telling "the database has no room left" from every other failed save.
 *
 * Nothing is deleted when that happens (owner, 26.12.2026). The report stays
 * on the device, is sent again later, and the consultant is told — see
 * ./sync-engine.
 */

/**
 * Postgres says it has no room in one of these ways. Supabase also puts the
 * whole database into read-only once the plan's ceiling is passed, which
 * arrives as 25006.
 */
const OUT_OF_SPACE_CODES = new Set([
  "53100", // disk_full
  "53200", // out_of_memory
  "25006", // read_only_sql_transaction — how a passed storage ceiling arrives
]);

/**
 * Matched against the message only when there is no code to go by. Each
 * phrase is specific enough that nothing else produces it: the bare words
 * "quota" or "exceeded" are deliberately not here, because a rate limit
 * would match them and a burst of traffic would be reported as a full server.
 */
const OUT_OF_SPACE_PHRASES = [
  "read-only transaction",
  "read only transaction",
  "read-only mode",
  "disk full",
  "no space left on device",
  "disk quota exceeded",
  "database size limit",
];

export function isOutOfSpace(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; message?: unknown };

  if (typeof e.code === "string" && OUT_OF_SPACE_CODES.has(e.code)) return true;

  const message = typeof e.message === "string" ? e.message.toLowerCase() : "";
  return OUT_OF_SPACE_PHRASES.some((p) => message.includes(p));
}
