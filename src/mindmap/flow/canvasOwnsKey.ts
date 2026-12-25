import { mapCovered, modalOpen } from "../../modal";

// The canvas listens for keys on `document`, so it also hears keys meant for something else on the page.
// Widgets that run their own keyboard model: the outline tree, menus, tab strips, resize handles.
const KEY_WIDGET = '[role="tree"], [role="menu"], [role="tablist"], [role="separator"]';

// What the last key was pressed in, if that was a control outside the canvas. Where using it removes or disables
// it, the browser drops the focus to the page, and the next press of the same key would edit the map.
let pressed: { at: Element; key: string } | null = null;
// `data-to-map`: a button that leads back to the map, so what is pressed next is meant for that.
const NOT_A_PANEL =
  '.react-flow, .mm-find-overlay, dialog, [role="dialog"], [role="menu"], [role="listbox"], [data-to-map]';
if (typeof document !== "undefined") {
  document.addEventListener(
    "keydown",
    (e) => {
      const at = e.target;
      if (at instanceof Element && at !== document.body)
        // From the board or the start screen the next key is meant for the map that shows then.
        pressed =
          at.closest(NOT_A_PANEL) || mapCovered() || !document.querySelector(".react-flow")
            ? null
            : { at, key: e.key };
      else if (e.key !== pressed?.key && e.key !== "Tab") pressed = null;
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
const repeatsLostKey = (e: KeyboardEvent) =>
  !!pressed &&
  (pressed.key === e.key || e.key === "Tab") && // Tab goes on to the control that came next
  (document.activeElement ?? document.body) === document.body &&
  (!pressed.at.isConnected || pressed.at.matches(":disabled"));

/** Whether a document-level keydown is the canvas's to act on. False while a modal (a dialog, the
 *  command palette, the presentation) covers the map, and for an unmodified key pressed inside a widget
 *  that handles its own keys, or for the key that made the focused control go away, pressed again, or Tab after it; Ctrl/⌘
 *  shortcuts such as undo still work from there. */
export function canvasOwnsKey(e: KeyboardEvent): boolean {
  if (modalOpen()) return false;
  // The board edits the map too, so undo and redo still work from there.
  if (mapCovered()) return (e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key);
  const inWidget = e.target instanceof Element && e.target.closest(KEY_WIDGET) !== null;
  // The outline moves its own rows, with Ctrl/⌘ held as well.
  if (inWidget && e.key.startsWith("Arrow")) return false;
  return !(inWidget || repeatsLostKey(e)) || e.ctrlKey || e.metaKey;
}
