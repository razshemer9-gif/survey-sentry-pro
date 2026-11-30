import { useEffect, useSyncExternalStore } from "react";
import { engUiPreferred, subscribeEngUi } from "@/lib/eng-ui";

/**
 * Whether the current design is showing.
 *
 * It used to depend on who was signed in, because two people were trying the
 * design out ahead of everybody else. That list is gone: the design is the
 * app's, and all that is left is whether this device has been switched back.
 */
export function useEngUi(): boolean {
  return useSyncExternalStore(subscribeEngUi, engUiPreferred, () => true);
}

/** Keeps the `eng-ui` class on <html> in step with useEngUi(). */
export function EngUiRoot() {
  const on = useEngUi();
  useEffect(() => {
    document.documentElement.classList.toggle("eng-ui", on);
  }, [on]);
  return null;
}
