import { useCallback, useEffect, useRef, useState } from "react";
import { findAnyNode } from "../mindmap/flow/ops";
import type { MindMapDoc } from "../model/types";
import { type InboxItem, getInbox, updateInbox } from "../store/mapStore";

// Quick-capture inbox state: a map-independent "Unfiled" bucket loaded from IndexedDB once, then
// kept in sync on every mutation. Persistence is best-effort, like the rest of the local-first store: a
// change shows at once, then what is stored with it, which another tab may have added to. Newest-first order is maintained by add().
export interface UseInbox {
  items: InboxItem[];
  /** Capture a snippet (trimmed; a blank string is ignored). Gives the id of the new item. */
  add: (text: string) => string | undefined;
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
      return item.id;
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

/** A thought filed onto the map, and where it is now: a topic, deleted, or back in the Inbox as that item. */
interface Filed {
  topicId: string;
  text: string;
  gone?: true | { itemId: string | undefined };
}

/** Undoing the filing of a thought would lose it: it goes back to the Inbox, and out again with a redo.
 *  A deleted topic stays deleted. That leaves nothing to redo, unlike an undo. */
export function useFiledThoughts(
  { add, remove }: Pick<UseInbox, "add" | "remove">,
  doc: MindMapDoc,
  canRedo: boolean,
): (topicId: string, text: string) => void {
  const filed = useRef<{ mapId: string; thoughts: Filed[] }>({ mapId: doc.id, thoughts: [] });
  useEffect(() => {
    if (filed.current.mapId !== doc.id) filed.current = { mapId: doc.id, thoughts: [] };
    for (const thought of filed.current.thoughts) {
      const { topicId, text, gone } = thought;
      if (findAnyNode(doc, topicId)) {
        if (typeof gone === "object" && gone.itemId) remove(gone.itemId);
        thought.gone = undefined;
      } else if (!gone) thought.gone = canRedo ? { itemId: add(text) } : true;
    }
  }, [doc, canRedo, add, remove]);
  return useCallback((topicId, text) => void filed.current.thoughts.push({ topicId, text }), []);
}
