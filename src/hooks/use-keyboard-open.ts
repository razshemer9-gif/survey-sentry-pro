import { useEffect, useState } from "react";

/** Input types that are tapped, not typed into: no keyboard comes up for them. */
const NOT_TYPED = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);

/** Whether focus in this element brings up the on-screen keyboard. */
export function takesText(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) return !el.readOnly && !el.disabled && !NOT_TYPED.has(el.type);
  return false;
}

/** How much shorter the visible screen must be before it counts as a keyboard. */
const KEYBOARD_MIN_PX = 120;

/**
 * Whether the phone's keyboard is up.
 *
 * A bar pinned to the foot of the screen does not stay at the foot when the
 * keyboard opens: on an iPhone it is left floating over the middle of the
 * form, on top of the very field being typed into. Whatever is pinned there
 * can ask this, and step aside while the writing goes on.
 *
 * True only on a touch screen, with a text field in focus, and — where the
 * browser reports it — with the visible part of the screen actually shorter.
 */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia?.("(pointer: coarse)").matches) return;
    const viewport = window.visualViewport;
    let frame = 0;

    const check = () => {
      cancelAnimationFrame(frame);
      // After the focus has settled: moving from one field to the next
      // passes through a moment with nothing in focus.
      frame = requestAnimationFrame(() => {
        const typing = takesText(document.activeElement);
        const shorter = viewport ? window.innerHeight - viewport.height > KEYBOARD_MIN_PX : true;
        setOpen(typing && shorter);
      });
    };

    document.addEventListener("focusin", check);
    document.addEventListener("focusout", check);
    viewport?.addEventListener("resize", check);
    check();
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("focusin", check);
      document.removeEventListener("focusout", check);
      viewport?.removeEventListener("resize", check);
    };
  }, []);

  return open;
}
