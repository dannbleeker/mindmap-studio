import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { MindMapDoc } from "../model/types";
import { saveMap, saveMapLeaving, setLastOpened } from "../store/mapStore";

/** The live autosave status, surfaced in the toolbar badge so "Saved locally" can't lie: `saving`
 *  while a debounced/in-flight write is pending, `saved` once it lands, `error` if the write throws
 *  (quota exceeded / private-mode / disk full) instead of silently swallowing it. */
export type SaveState = "idle" | "saving" | "saved" | "error";

// The IndexedDB autosave path: a debounced write-through of the live doc to the library (the always-on
// safety net), plus the guards that keep an edit from being lost on tab close. Lifted out of App so the
// shell isn't carrying the debounce + lifecycle effects inline.
//
// Ordering note: `persist` feeds the version-history auto-snapshot (`maybeSnapshot`, which comes from
// useVersionHistory) and App's `load` calls `persist` — so this hook is wired *after* useVersionHistory
// and *before* `load`.

interface Options {
  /** The live (uncommitted) doc — read by ref so the handlers always see the latest. */
  liveDocRef: RefObject<MindMapDoc>;
  /** Mirror of the file-dirty flag (drives the beforeunload guard). */
  dirtyRef: RefObject<boolean>;
  /** Refresh the library list after a save (App-owned). */
  refreshMaps: () => Promise<void> | void;
  /** Edit-driven saves feed the throttled version-history snapshot. */
  maybeSnapshot: (doc: MindMapDoc) => void;
  /** Commit any debounced typing to the live doc, so a flush on leaving the page includes it. */
  flushEdits?: () => void;
}

export function useIdbAutosave({
  liveDocRef,
  dirtyRef,
  refreshMaps,
  maybeSnapshot,
  flushEdits,
}: Options) {
  const flushEditsRef = useRef(flushEdits);
  flushEditsRef.current = flushEdits;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  // The doc the library was last given: when it is still the live one, there is nothing to write.
  const savedDoc = useRef<MindMapDoc | null>(null);
  // Mirror of "the last IndexedDB save failed", readable from the beforeunload handler.
  const errored = useRef(false);
  // The live map holds edits that no save has stored yet.
  const edited = useRef(false);

  const persist = useCallback(
    // `snapshot` is true only on edit-driven saves — opening/switching a map shouldn't create a
    // version, or pure reloads would spam the history.
    async (d: MindMapDoc, snapshot = false, save = saveMap) => {
      setSaveState("saving");
      if (!snapshot) edited.current = false;
      try {
        await save(d);
        savedDoc.current = d;
        if (d === liveDocRef.current) edited.current = false;
        // A save flushed while leaving a map can land after the next one opened: don't let it win.
        if (d.id === liveDocRef.current.id) await setLastOpened(d.id);
        await refreshMaps();
        // Edit-driven saves feed the version-history auto-snapshot (throttle lives inside that hook).
        if (snapshot) maybeSnapshot(d);
        // An edit made while this save ran has its own save pending: keep "Saving…" for that one.
        errored.current = false;
        if (!saveTimer.current) setSaveState("saved");
      } catch {
        // Don't swallow it silently — a quota/private-mode failure must reach the badge so the user
        // doesn't trust "Saved locally" while nothing persisted.
        errored.current = true;
        setSaveState("error");
      }
    },
    [refreshMaps, maybeSnapshot, liveDocRef],
  );

  const scheduleSave = useCallback(() => {
    edited.current = true;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSaveState("saving"); // a pending edit → show "Saving…" right away, before the debounce fires
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null; // mark not-pending so the hidden-flush below skips an already-saved doc
      persist(liveDocRef.current, true);
    }, 500);
  }, [persist, liveDocRef]);

  /** Drop a pending autosave (the live doc is about to be deleted or superseded). */
  const cancelPendingSave = useCallback(() => {
    edited.current = false;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
  }, []);

  /** Write a pending autosave now, or try one that failed again. Called before another map replaces the live doc: the debounce reads
   *  `liveDocRef` when it fires, so it would save the new map and lose the last edits to this one. */
  const flushPendingSave = useCallback(() => {
    if (!saveTimer.current && !(errored.current && edited.current)) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    void persist(liveDocRef.current, true);
  }, [persist, liveDocRef]);

  /** The same as the page goes away, also for a save that has begun: it may not get to its end. */
  const saveLeaving = useCallback(() => {
    if (!edited.current) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    void persist(liveDocRef.current, true, saveMapLeaving);
  }, [persist, liveDocRef]);

  /** Save the live doc now, waiting for it. Rejects when that fails. An unchanged map is left alone: another
   *  tab may have saved a newer copy of it. */
  const saveLiveDoc = useCallback(async () => {
    const live = liveDocRef.current;
    if (savedDoc.current === live) return;
    await saveMap(live);
    savedDoc.current = live;
    if (live === liveDocRef.current) edited.current = false;
    if (errored.current) {
      errored.current = false;
      setSaveState("saved");
    }
  }, [liveDocRef]);

  const hasUnsavedEdits = useCallback(() => edited.current, []);

  // Warn before leaving with changes that aren't safely stored: a linked file that's behind
  // (dirtyRef), or an IndexedDB autosave that FAILED (quota / private mode — the edits live only in
  // this tab). A healthy library-only map autosaves, so it never blocks the unload.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current || errored.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirtyRef]);

  // A library-only map autosaves to IndexedDB on a 500ms debounce, so an edit made just before the tab
  // is hidden/closed would be lost if that debounce hasn't fired yet. Flush a pending autosave the
  // moment the page is hidden — visibilitychange is the reliable persistence signal (beforeunload can't
  // run async work and is unreliable on mobile). The disk write-through is intentionally NOT flushed
  // here: it needs a live permission grant and FS writes from a hidden page aren't reliable; the
  // IndexedDB copy stays the record of truth.
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState !== "hidden") return;
      flushEditsRef.current?.();
      saveLeaving();
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, [saveLeaving]);

  return {
    persist,
    scheduleSave,
    saveLiveDoc,
    hasUnsavedEdits,
    flushPendingSave,
    cancelPendingSave,
    saveState,
  };
}
