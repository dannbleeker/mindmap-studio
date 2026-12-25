import { useCallback, useEffect, useState } from "react";
import { type InboxItem, getInbox, updateInbox } from "../store/mapStore";

// Quick-capture inbox state: a map-independent "Unfiled" bucket loaded from IndexedDB once, then
// kept in sync on every mutation. Persistence is best-effort, like the rest of the local-first store: a
// change shows at once, then what is stored with it, which another tab may have added to. Newest-first order is maintained by add().
export interface UseInbox {
  items: InboxItem[];
  /** Capture a snippet (trimmed; a blank string is ignored). No-op on whitespace-only input. */
  add: (text: string) => void;
  /** Remove one item (e.g. after filing it onto a map, or discarding it). */
  remove: (id: string) => void;
  /** Empty the whole inbox. */
  clear: () => void;
}

/** `onLost` is told when a change couldn't be stored (storage full, private mode). */
export function useInbox(onLost: () => void): UseInbox {
  const [items, setItems] = useState<InboxItem[]>([]);

  // Load once on mount. What another tab adds later shows up with the next change here.
  useEffect(() => {
    let live = true;
    void getInbox().then((loaded) => {
      if (live) setItems(loaded);
    });
    return () => {
      live = false;
    };
  }, []);

  // One writer: every mutation goes through this so persistence can't drift from state.
  const commit = useCallback(
    (change: (items: InboxItem[]) => InboxItem[]) => {
      setItems(change);
      void updateInbox(change).then(setItems, onLost);
    },
    [onLost],
  );

  const add = useCallback(
    (text: string) => {
      const t = text.trim();
      if (!t) return;
      const item: InboxItem = { id: crypto.randomUUID(), text: t, ts: Date.now() };
      // Prepend — newest first, matching getInbox's sort.
      commit((items) => [item, ...items]);
    },
    [commit],
  );

  const remove = useCallback(
    (id: string) => commit((items) => items.filter((i) => i.id !== id)),
    [commit],
  );

  const clear = useCallback(() => commit(() => []), [commit]);

  return { items, add, remove, clear };
}
