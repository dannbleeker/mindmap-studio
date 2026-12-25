import { type FormEvent, type RefObject, useEffect, useMemo, useState } from "react";
import { findPattern } from "./findPattern";
import type { MindMapHandle } from "./mindmap";
import type { MindMapDoc } from "./model/types";
import { findDocHits } from "./search";

// Header "Find" behaviour: match nodes by topic/note, focus each on the canvas,
// and cycle through hits on repeated Enter. Kept out of App as a self-contained
// hook; the matching itself lives in the pure, unit-tested `findDocHits`.
export type ReplaceScope = "topics" | "notes" | "both";

export function useFind(mapRef: RefObject<MindMapHandle | null>, getDoc: () => MindMapDoc) {
  const [query, setQuery] = useState("");
  const [replaceWith, setReplaceWith] = useState("");
  const [replaceScope, setReplaceScope] = useState<ReplaceScope>("topics");
  const [useRegex, setUseRegex] = useState(false);
  const [matchCase, setMatchCase] = useState(false);
  const [matchInfo, setMatchInfo] = useState("");
  // The id currently focused by the cycler / list — drives the active-row highlight in the overlay.
  const [activeId, setActiveId] = useState<string | null>(null);

  // The full match list (topic + breadcrumb + snippet), recomputed when the query changes — shared by
  // the next/prev cycler AND the overlay's "all matches" list, so the two can't disagree on order.
  // The live doc is a new object after every edit and map switch, so the list never points at old topics.
  const doc = getDoc();
  const matches = useMemo(
    () => findDocHits(doc, query, undefined, { regex: useRegex, matchCase }),
    [doc, query, useRegex, matchCase],
  );

  // A new query, way of reading it, or map starts the cycle fresh: drop the old highlight (its node may not even be a match
  // now) and its "3/12", so the next/prev step begins at the first/last hit rather than mid-list.
  // biome-ignore lint/correctness/useExhaustiveDependencies: intentional reset; the body reads nothing.
  useEffect(() => {
    setActiveId(null);
    setMatchInfo("");
  }, [query, useRegex, matchCase, doc.id]);

  // Focus a match by index, updating the cursor + counter + active highlight. Shared by the cycler
  // (step) and a direct list pick (goTo).
  function focusAt(i: number) {
    const id = matches[i].nodeId;
    setActiveId(id);
    mapRef.current?.focusNode(id);
    setMatchInfo(`${i + 1}/${matches.length}`);
  }

  // Move to the next (dir=1) or previous (dir=-1) match, cycling and restarting when the query
  // changes. Shared by Enter (next), the on-screen Next/Prev buttons, and Shift+Enter (prev).
  function step(dir: 1 | -1) {
    if (matches.length === 0) {
      const malformed = useRegex && !findPattern(query, { regex: true });
      setMatchInfo(!query.trim() ? "" : malformed ? "invalid regex" : "no matches");
      setActiveId(null);
      return;
    }
    const len = matches.length;
    const at = matches.findIndex((m) => m.nodeId === activeId); // -1: none yet, or edited away
    focusAt(at >= 0 ? (at + dir + len) % len : dir === 1 ? 0 : len - 1);
  }

  /** Jump straight to a specific match id (an "all matches" list click). */
  function goTo(id: string) {
    const i = matches.findIndex((m) => m.nodeId === id);
    if (i >= 0) focusAt(i);
  }

  function runSearch(event: FormEvent) {
    event.preventDefault();
    step(1);
  }
  const findPrev = () => step(-1);

  function runReplace() {
    const scope = {
      topics: replaceScope !== "notes",
      notes: replaceScope !== "topics",
      regex: useRegex,
      matchCase,
    };
    const n = mapRef.current?.replaceTopics(query, replaceWith, scope) ?? null;
    if (n === null) return setMatchInfo(""); // turned down: the canvas has said why
    // -1 signals a malformed regex pattern (only possible when `regex` is on).
    setMatchInfo(n < 0 ? "invalid regex" : n > 0 ? `replaced ${n}` : "no matches");
  }

  return {
    query,
    setQuery,
    replaceWith,
    setReplaceWith,
    replaceScope,
    setReplaceScope,
    useRegex,
    setUseRegex,
    matchCase,
    setMatchCase,
    matchInfo,
    matches,
    activeId,
    goTo,
    runSearch,
    findPrev,
    runReplace,
  };
}
