import type { KeyboardEvent } from "react";

const CONTROL =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [contenteditable="true"], [tabindex]';

/** For a panel's `onKeyDownCapture`. What a key does can take away the control it was pressed in: a field that
 *  is made anew with its new value, a chip that is removed, a button that becomes disabled. The browser then
 *  drops the focus to the page, where the next Backspace would delete the selected topic. So it goes to the
 *  field that came in its place, or to the control that is now where the lost one was. */
export function keepFocus(e: KeyboardEvent<HTMLElement>): void {
  const panel = e.currentTarget;
  const at = e.target;
  if (e.key === "Escape" || e.key === "Tab" || !(at instanceof HTMLElement)) return;
  const controls = () =>
    [...panel.querySelectorAll<HTMLElement>(CONTROL)].filter((el) => el === at || el.tabIndex >= 0);
  const place = controls().indexOf(at);
  const name = at.getAttribute("aria-label");
  if (place < 0) return;
  setTimeout(() => {
    // (A button that became disabled still counts as focused for a moment.)
    const lost = document.activeElement === document.body || at.matches(":disabled:focus");
    if (!lost || !panel.isConnected) return;
    const now = controls();
    const same = now.includes(at)
      ? at
      : now.find(
          (el) => name && el.tagName === at.tagName && el.getAttribute("aria-label") === name,
        );
    (same ?? now[Math.min(place, now.length - 1)])?.focus();
  });
}
