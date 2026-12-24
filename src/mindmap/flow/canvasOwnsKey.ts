// The canvas listens for keys on `document`, so it also hears keys meant for something else on the page.
// Widgets that run their own keyboard model: the outline tree, menus, tab strips, resize handles.
const KEY_WIDGET = '[role="tree"], [role="menu"], [role="tablist"], [role="separator"]';

/** Whether a document-level keydown is the canvas's to act on. False while a modal (a dialog, the
 *  command palette, the presentation) covers the map, and for an unmodified key pressed inside a widget
 *  that handles its own keys; Ctrl/⌘ shortcuts such as undo still work from there. */
export function canvasOwnsKey(e: KeyboardEvent): boolean {
  if (document.querySelector('dialog[open], [aria-modal="true"]')) return false;
  const inWidget = e.target instanceof Element && e.target.closest(KEY_WIDGET) !== null;
  return !inWidget || e.ctrlKey || e.metaKey;
}
