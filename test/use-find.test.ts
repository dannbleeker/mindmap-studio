// @vitest-environment jsdom
//
// useFind owns the Find behaviour: match topics/notes, focus each on the canvas, and cycle through
// hits forward (Enter / Next) and backward (Shift+Enter / Prev). The pure matcher (findDocMatches)
// is tested in search.test; THIS file covers the hook's cursor + match-count state machine — the
// part the overlay test only exercises via mocks.
import { act, renderHook } from "@testing-library/react";
import type { FormEvent, RefObject } from "react";
import { describe, expect, it, vi } from "vitest";
import type { MindMapHandle } from "../src/mindmap";
import type { MindMapDoc } from "../src/model/types";
import { useFind } from "../src/useFind";

const doc: MindMapDoc = {
  schemaVersion: 1,
  id: "d",
  title: "T",
  root: {
    id: "r",
    topic: "root",
    children: [
      { id: "a", topic: "apple", children: [] },
      { id: "b", topic: "apricot", children: [] },
      { id: "c", topic: "banana", children: [] },
    ],
  },
};

// Enter in the Find box, or its Next button.
const submit = { preventDefault: () => {} } as FormEvent;

function setup() {
  const focusNode = vi.fn();
  const mapRef = { current: { focusNode } } as unknown as RefObject<MindMapHandle | null>;
  const { result } = renderHook(() => useFind(mapRef, () => doc));
  return { result, focusNode };
}

describe("useFind — cycling", () => {
  it("steps forward through matches and wraps, focusing each on the canvas", () => {
    const { result, focusNode } = setup();
    act(() => result.current.setQuery("ap")); // matches "apple", "apricot"
    act(() => result.current.runSearch(submit));
    expect(result.current.matchInfo).toBe("1/2");
    act(() => result.current.runSearch(submit));
    expect(result.current.matchInfo).toBe("2/2");
    act(() => result.current.runSearch(submit)); // wraps to the first
    expect(result.current.matchInfo).toBe("1/2");
    expect(focusNode).toHaveBeenCalledTimes(3);
    expect(focusNode).toHaveBeenLastCalledWith("a");
  });

  it("steps backward (Prev) and wraps to the last match", () => {
    const { result, focusNode } = setup();
    act(() => result.current.setQuery("ap"));
    act(() => result.current.findPrev()); // fresh query + back → last match
    expect(result.current.matchInfo).toBe("2/2");
    expect(focusNode).toHaveBeenLastCalledWith("b");
    act(() => result.current.findPrev()); // wraps back to the first
    expect(result.current.matchInfo).toBe("1/2");
  });

  it("reports 'no matches' / empty for a non-matching / blank query", () => {
    const { result } = setup();
    act(() => result.current.setQuery("zzz"));
    act(() => result.current.runSearch(submit));
    expect(result.current.matchInfo).toBe("no matches");
    act(() => result.current.setQuery(""));
    act(() => result.current.runSearch(submit));
    expect(result.current.matchInfo).toBe("");
  });

  it("runSearch (form submit) advances to the next match", () => {
    const { result } = setup();
    act(() => result.current.setQuery("ap"));
    act(() => result.current.runSearch({ preventDefault: () => {} } as React.FormEvent));
    expect(result.current.matchInfo).toBe("1/2");
  });
});

describe("useFind — match list + jump", () => {
  it("exposes the full match list (topic + breadcrumb) for the query", () => {
    const { result } = setup();
    act(() => result.current.setQuery("ap"));
    expect(result.current.matches.map((m) => m.nodeId)).toEqual(["a", "b"]);
    expect(result.current.matches[0].topic).toBe("apple");
    expect(result.current.matches[0].path).toEqual(["root"]); // root › apple
  });

  it("goTo jumps straight to a match, setting the active id + counter", () => {
    const { result, focusNode } = setup();
    act(() => result.current.setQuery("ap"));
    act(() => result.current.goTo("b"));
    expect(focusNode).toHaveBeenLastCalledWith("b");
    expect(result.current.activeId).toBe("b");
    expect(result.current.matchInfo).toBe("2/2");
  });

  it("tracks activeId as the cycler advances, and clears it on a new query", () => {
    const { result } = setup();
    act(() => result.current.setQuery("ap"));
    act(() => result.current.runSearch(submit));
    expect(result.current.activeId).toBe("a");
    act(() => result.current.setQuery("ban")); // a new query drops the stale highlight
    expect(result.current.activeId).toBeNull();
  });
});

describe("useFind — the map behind it", () => {
  it("finds in the map as it is now, and starts over on another one", () => {
    let live = doc;
    const mapRef = { current: { focusNode: vi.fn() } } as unknown as RefObject<MindMapHandle>;
    const { result, rerender } = renderHook(() => useFind(mapRef, () => live));
    act(() => result.current.setQuery("ap"));
    act(() => result.current.goTo("b"));
    live = { ...doc, root: { ...doc.root, children: [doc.root.children[0]] } };
    rerender();
    expect(result.current.matches.map((m) => m.nodeId)).toEqual(["a"]);
    act(() => result.current.findPrev()); // the current match is gone
    expect(result.current.activeId).toBe("a");
    live = { ...doc, id: "other" };
    rerender();
    expect(result.current.activeId).toBeNull();
    expect(result.current.matchInfo).toBe("");
  });

  it("claims nothing when the map turned the replacement down", () => {
    const mapRef = {
      current: { replaceTopics: () => null },
    } as unknown as RefObject<MindMapHandle>;
    const { result } = renderHook(() => useFind(mapRef, () => doc));
    act(() => result.current.setQuery("ap"));
    act(() => result.current.runReplace());
    expect(result.current.matchInfo).toBe("");
  });
});
