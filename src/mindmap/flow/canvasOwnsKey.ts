import { mapCovered, modalOpen } from "../../modal";

// The canvas listens for keys on `document`, so it also hears keys meant for something else on the page.
// Widgets that run their own keyboard model: the outline tree, menus, tab strips, resize handles.
const KEY_WIDGET = '[role="tree"], [role="menu"], [role="tablist"], [role="separator"]';

// What the last key was pressed in, if that was a control outside the canvas. Where using it removes or disables
// it, the browser drops the focus to the page, and the next press of the same key would edit the map.
let pressed: Element | null = null;
const NOT_A_PANEL =
  '.react-flow, .mm-find-overlay, dialog, [role="dialog"], [role="menu"], [role="listbox"]';
if (typeof document !== "undefined") {
  document.addEventListener(
    "keydown",
    (e) => {
      const at = e.target;
      if (e.key === "Escape") pressed = null;
      else if (at instanceof Element && at !== document.body)
        pressed = at.closest(NOT_A_PANEL) ? null : at;
    },
    true,
  );
  document.addEventListener(
    "pointerdown",
    () => {
      pressed = null;
    },
    true,
  );
}
const focusWasLost = () =>
  pressed !== null &&
  (document.activeElement ?? document.body) === document.body &&
  (!pressed.isConnected || pressed.matches(":disabled"));

/** Whether a document-level keydown is the canvas's to act on. False while a modal (a dialog, the
 *  command palette, the presentation) covers the map, and for an unmodified key pressed inside a widget
 *  that handles its own keys, or after the control that had the focus went away; Ctrl/⌘ shortcuts such as undo
 *  still work from there. */
export function canvasOwnsKey(e: KeyboardEvent): boolean {
  if (modalOpen()) return false;
  // The board edits the map too, so undo and redo still work from there.
  if (mapCovered()) return (e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key);
  const inWidget = e.target instanceof Element && e.target.closest(KEY_WIDGET) !== null;
  return !(inWidget || focusWasLost()) || e.ctrlKey || e.metaKey;
}
