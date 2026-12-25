import { type RefObject, useRef, useState } from "react";
import type { MindMapHandle } from "../mindmap";

// The note-editing surface: a debounced draft committed to the node it was typed for via the canvas
// handle, plus a "switch to the Notes tab" nonce bumped when a node's 📝 indicator is clicked. Lifted
// out of App so the shell isn't carrying the debounce + draft plumbing inline.
//
// The draft follows the selection from outside: App's selection handler calls `showNote(id, note)`.

const COMMIT_DELAY_MS = 400;

export function useNoteEditor(mapRef: RefObject<MindMapHandle | null>) {
  // Bumped when a node's 📝 indicator is clicked → the InfoPanel switches to its Notes tab.
  const [noteNonce, setNoteNonce] = useState(0);
  const [noteDraft, setNoteDraft] = useState("");
  const shownId = useRef<string | null>(null);
  // Typing not yet written to the map, with the topic it belongs to: the selection can move on before
  // the debounce fires.
  const pending = useRef<{ id: string; note: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Write any uncommitted typing now (on blur, before the selection or the map changes). */
  const flushNote = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const edit = pending.current;
    pending.current = null;
    if (edit) mapRef.current?.setNote(edit.id, edit.note);
  };

  /** Forget uncommitted typing: a newer state of the same map is replacing the one it was typed into. */
  const discardNote = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pending.current = null;
  };

  /** Typing in the editor: update the draft, and debounce the write so it doesn't commit per keystroke. */
  const onNoteChange = (note: string) => {
    setNoteDraft(note);
    if (!shownId.current) return;
    pending.current = { id: shownId.current, note };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flushNote, COMMIT_DELAY_MS);
  };

  /** Show the selected node's note (null id = nothing selected). A re-fired selection of the same node
   *  keeps uncommitted typing, but does pick up an outside change such as an undo. */
  const showNote = (id: string | null, note: string) => {
    if (id !== shownId.current) flushNote();
    shownId.current = id;
    if (!pending.current) setNoteDraft(note);
  };

  const bumpNoteNonce = () => setNoteNonce((n) => n + 1);

  return { noteNonce, noteDraft, showNote, onNoteChange, flushNote, discardNote, bumpNoteNonce };
}
