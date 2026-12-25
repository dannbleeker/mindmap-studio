// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useNoteEditor } from "../src/hooks/useNoteEditor";
import type { MindMapHandle } from "../src/mindmap";

// useNoteEditor owns the note-editing surface: a debounced draft committed to the selected node via
// the canvas handle, plus the "switch to Notes tab" nonce. Driven in isolation with a stub handle.

function setup() {
  const setNote = vi.fn();
  const mapRef = { current: { setNote } as unknown as MindMapHandle };
  const hook = renderHook(() => useNoteEditor(mapRef));
  act(() => hook.result.current.showNote("n1", ""));
  return { setNote, ...hook };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useNoteEditor", () => {
  it("updates the draft immediately and commits the note after the debounce", () => {
    const { result, setNote } = setup();
    act(() => result.current.onNoteChange("hel"));
    expect(result.current.noteDraft).toBe("hel"); // draft is live
    expect(setNote).not.toHaveBeenCalled(); // but not committed yet
    act(() => vi.advanceTimersByTime(400));
    expect(setNote).toHaveBeenCalledWith("n1", "hel");
  });

  it("coalesces rapid edits into a single commit (only the last value)", () => {
    const { result, setNote } = setup();
    act(() => result.current.onNoteChange("a"));
    act(() => vi.advanceTimersByTime(200));
    act(() => result.current.onNoteChange("ab")); // resets the debounce
    act(() => vi.advanceTimersByTime(399));
    expect(setNote).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(setNote).toHaveBeenCalledTimes(1);
    expect(setNote).toHaveBeenCalledWith("n1", "ab");
  });

  it("flushNote commits the current draft now and cancels any pending debounce", () => {
    const { result, setNote } = setup();
    act(() => result.current.showNote("n1", "final"));
    act(() => result.current.onNoteChange("typing")); // schedules a debounce
    act(() => result.current.flushNote()); // commit immediately + cancel
    expect(setNote).toHaveBeenLastCalledWith("n1", "typing"); // flush uses the live draft...
    const calls = setNote.mock.calls.length;
    act(() => vi.advanceTimersByTime(400)); // ...and the cancelled debounce must NOT fire again
    expect(setNote.mock.calls.length).toBe(calls);
  });

  it("commits to the topic it was typed for when the selection moves on", () => {
    const { result, setNote } = setup();
    act(() => result.current.onNoteChange("for n1"));
    act(() => result.current.showNote("n2", "n2's own"));
    act(() => vi.advanceTimersByTime(400));
    expect(setNote.mock.calls).toEqual([["n1", "for n1"]]);
    expect(result.current.noteDraft).toBe("n2's own");
  });

  it("writes nothing on blur without typing, and follows an outside change", () => {
    const { result, setNote } = setup();
    act(() => result.current.showNote("n1", "after undo"));
    act(() => result.current.flushNote());
    expect(setNote).not.toHaveBeenCalled();
    expect(result.current.noteDraft).toBe("after undo");
  });

  it("keeps uncommitted typing when the same topic is re-selected", () => {
    const { result } = setup();
    act(() => result.current.onNoteChange("typing"));
    act(() => result.current.showNote("n1", "old"));
    expect(result.current.noteDraft).toBe("typing");
  });

  it("bumpNoteNonce increments the Notes-tab nonce", () => {
    const { result } = setup();
    expect(result.current.noteNonce).toBe(0);
    act(() => result.current.bumpNoteNonce());
    act(() => result.current.bumpNoteNonce());
    expect(result.current.noteNonce).toBe(2);
  });

  it("discardNote drops typing meant for a map state that was replaced", () => {
    const { result, setNote } = setup();
    act(() => result.current.onNoteChange("old"));
    act(() => result.current.discardNote());
    act(() => vi.advanceTimersByTime(1000));
    act(() => result.current.showNote("n1", "new"));
    expect(setNote).not.toHaveBeenCalled();
    expect(result.current.noteDraft).toBe("new");
  });
});
