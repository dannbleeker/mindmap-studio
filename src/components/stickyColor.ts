import { STICKY_NOTE_COLORS, type StickyNoteColor } from "../mindmap/flow/ops";

// The preferred sticky-note colour (item 17): the last colour the user picked becomes the default for
// a plain "Sticky note", from the toolbar and from ⌘K. Best-effort localStorage, validated against the
// palette on read.
const STICKY_COLOR_KEY = "mindmap-sticky-color";

export function loadStickyColor(): StickyNoteColor {
  try {
    const v = localStorage.getItem(STICKY_COLOR_KEY);
    if (v && Object.hasOwn(STICKY_NOTE_COLORS, v)) return v as StickyNoteColor;
  } catch {
    // ignore — fall through to the default
  }
  return "amber";
}

export function saveStickyColor(color: StickyNoteColor) {
  try {
    localStorage.setItem(STICKY_COLOR_KEY, color);
  } catch {
    // best-effort — the preference just won't persist
  }
}
