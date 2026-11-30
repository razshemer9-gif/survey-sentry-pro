// The design the app wears.
//
// It began as "the engineering look", shown to two people while it was being
// tried out: a class on <html> (`eng-ui`) that every new style hangs off,
// plus a few screens that draw differently while it is on. It is now what
// everybody gets.
//
// The switch stays, and it is per device rather than per account. Nobody is
// told they must use a design because somebody else approved it, and a
// consultant standing on a site who finds something unreadable on their own
// phone can go back without waiting for a release.

// The choice is kept on the device, and the new design is what you get until
// you say otherwise.
const PREF_KEY = "ui:engineering";
const listeners = new Set<() => void>();

export function engUiPreferred(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setEngUiPreferred(on: boolean): void {
  try {
    localStorage.setItem(PREF_KEY, on ? "on" : "off");
  } catch { /* storage unavailable — the choice lasts for this visit only */ }
  listeners.forEach((l) => l());
}

export function subscribeEngUi(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
