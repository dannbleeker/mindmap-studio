// What covers or has taken over the page, for the listeners that sit on `window` or `document` and so
// hear every key and paste.

/** Whether a modal (a dialog, the command palette, the presentation) covers the map. */
export function modalOpen(): boolean {
  return document.querySelector('dialog[open], [aria-modal="true"]') !== null;
}

/** Whether something hides the map from view: a modal, or the board that is laid over it. */
export function mapCovered(): boolean {
  return modalOpen() || document.querySelector("[data-covers-map]") !== null;
}

const TEXT_FIELD =
  'textarea, input:not([type="range"], [type="checkbox"], [type="radio"], [type="button"])';

/** Whether Escape already has something to close: a modal, a menu, or the field being typed in. */
function escapeTaken(): boolean {
  const el = document.activeElement;
  if (el instanceof HTMLElement && (el.isContentEditable || el.matches(TEXT_FIELD))) return true;
  return modalOpen() || document.querySelector('[role="menu"]') !== null;
}

// The modes that wait for Escape, by how far in front they are.
const waiting = new Set<{ front: number }>();

/** Call `act` when Escape is pressed with nothing in front of the map to close; returns the cleanup.
 *  Of several modes only the ones furthest in `front` hear it.
 *  That is settled before anyone else hears the key: by the time it gets back up to `window`, the menu
 *  or editor it closed is gone, and the same press would also leave the mode behind it. */
export function onBackgroundEscape(act: () => void, front = 0): () => void {
  const self = { front };
  waiting.add(self);
  let taken = true; // until the first press: one that began before this was set up isn't for it
  const before = (e: KeyboardEvent) => {
    if (e.key === "Escape") taken = escapeTaken() || [...waiting].some((w) => w.front > front);
  };
  const after = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !taken) act();
  };
  window.addEventListener("keydown", before, true);
  window.addEventListener("keydown", after);
  return () => {
    waiting.delete(self);
    window.removeEventListener("keydown", before, true);
    window.removeEventListener("keydown", after);
  };
}
