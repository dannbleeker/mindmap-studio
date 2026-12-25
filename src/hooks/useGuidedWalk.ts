import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { MindMapHandle } from "../mindmap";
import { findAnyNode } from "../mindmap/flow/ops";
import { mapCovered, onBackgroundEscape } from "../modal";
import type { MapNode, MindMapDoc } from "../model/types";
import { outlineRows } from "../outline";

// Guided walk (presentation tour): step through every topic in depth-first outline order with a
// spotlight + speaker notes. Lifted out of App; behaviour is verbatim. The hook owns the step index +
// the keyboard handling (Escape exits the overlay; ←/→ step while walking), and coordinates the
// spotlight by driving App's focus (and clearing its drill on Escape) via the passed setters.

type FocusTarget = { id: string; topic: string };

export interface UseGuidedWalk {
  /** Current step index (0-based), or null when the walk is off. */
  index: number | null;
  /** Total topics in the walk order. */
  total: number;
  /** The topic at the current step, or null. */
  node: MapNode | null;
  /** Start the walk at the first topic (no-op on an empty map). */
  start: () => void;
  /** Exit the walk and clear the spotlight. */
  exit: () => void;
  /** Move `delta` steps (clamped to the ends); no-op when not walking. */
  step: (delta: number) => void;
  /** Move to a topic's step. False when it has none. */
  goTo: (id: string) => boolean;
  /** Cinematic mode: frame each step's whole branch with an animated zoom (Prezi-style) instead of
   *  centring the single topic at 100%. Remembered across sessions. */
  cinematic: boolean;
  toggleCinematic: () => void;
}

const CINEMATIC_KEY = "mindmap-cinematic-walk";

export function useGuidedWalk(opts: {
  liveDoc: MindMapDoc;
  liveDocRef: RefObject<MindMapDoc>;
  mapRef: RefObject<MindMapHandle | null>;
  setFocus: Dispatch<SetStateAction<FocusTarget | null>>;
  setDrillId: Dispatch<SetStateAction<string | null>>;
}): UseGuidedWalk {
  const { liveDoc, liveDocRef, mapRef, setFocus, setDrillId } = opts;
  const [at, setWalk] = useState<number | null>(null);
  const walkedMap = useRef<string | null>(null); // the map `walk` is a position in
  const [cinematic, setCinematic] = useState<boolean>(() => {
    try {
      return localStorage.getItem(CINEMATIC_KEY) === "on";
    } catch {
      return false;
    }
  });
  const toggleCinematic = useCallback(() => {
    setCinematic((c) => {
      const next = !c;
      try {
        localStorage.setItem(CINEMATIC_KEY, next ? "on" : "off");
      } catch {
        // best-effort
      }
      return next;
    });
  }, []);
  const walkOrder = useMemo(() => outlineRows(liveDoc.root).map((r) => r.id), [liveDoc]);
  // Deleting topics can leave it past the end: the walk is then at the last one.
  const walk = at == null || walkOrder.length === 0 ? null : Math.min(at, walkOrder.length - 1);
  const node = walk != null ? findAnyNode(liveDoc, walkOrder[walk] ?? "") : null;

  const start = useCallback(() => {
    walkedMap.current = liveDocRef.current.id;
    if (walkOrder.length > 0) setWalk(0);
    setDrillId(null); // it goes through the whole map
  }, [walkOrder.length, liveDocRef, setDrillId]);
  const exit = useCallback(() => {
    setWalk(null);
    setFocus(null);
  }, [setFocus]);
  const step = useCallback(
    (delta: number) =>
      setWalk((i) => {
        const last = walkOrder.length - 1;
        return i == null ? i : Math.max(0, Math.min(last, Math.min(last, i) + delta));
      }),
    [walkOrder.length],
  );

  const goTo = useCallback(
    (id: string) => {
      const place = walkOrder.indexOf(id);
      if (place >= 0) setWalk(place);
      return place >= 0;
    },
    [walkOrder],
  );

  // Opening another map ends the walk.
  // biome-ignore lint/correctness/useExhaustiveDependencies: liveDoc.id is the trigger, not read in the effect
  useEffect(() => exit(), [liveDoc.id, exit]);

  // On each step: spotlight the topic (reuse the focus dim pipeline) and move the camera to it. In
  // cinematic mode the camera frames the topic's whole branch with an animated zoom (a Prezi-style
  // fly); otherwise it centres the single topic at 100%. (Reads the doc via liveDocRef so it re-runs
  // only when the step / mode changes, not on every edit.)
  const walkId = walk == null || walkedMap.current !== liveDoc.id ? undefined : walkOrder[walk];
  useEffect(() => {
    const id = walkId;
    const found = id ? findAnyNode(liveDocRef.current, id) : null;
    if (!id || !found) return;
    setFocus({ id, topic: found.topic });
    setDrillId(null); // the topic can lie outside the branch shown alone since
    // The second frame: by then the canvas has drawn a topic that a folded branch was hiding.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (cinematic) mapRef.current?.frameBranch(id, { duration: 550 });
        else mapRef.current?.focusNode(id);
      }),
    );
  }, [walkId, liveDocRef, mapRef, setFocus, setDrillId, cinematic]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      const typing =
        el instanceof HTMLElement &&
        (el.isContentEditable ||
          el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT");
      if (typing) return; // the field's own key
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return; // indenting a topic, say
      // While walking, ←/→ step through topics.
      if (walk != null && !mapCovered() && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
        e.preventDefault();
        step(e.key === "ArrowRight" ? 1 : -1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [walk, step]);

  useEffect(
    () =>
      onBackgroundEscape(() => {
        setFocus(null);
        setDrillId(null);
        setWalk(null);
      }),
    [setFocus, setDrillId],
  );

  return {
    index: walk,
    total: walkOrder.length,
    node,
    start,
    exit,
    step,
    goTo,
    cinematic,
    toggleCinematic,
  };
}
