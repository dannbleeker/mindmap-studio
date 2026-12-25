// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useFiledThoughts, useInbox } from "../src/hooks/useInbox";
import type { MindMapDoc } from "../src/model/types";
import { getInbox, updateInbox } from "../src/store/mapStore";

const onLost = vi.fn();

// The fake IndexedDB is shared across this file, so clear the inbox before each test for isolation.
beforeEach(async () => {
  await updateInbox(() => []);
});

// Mount, then flush the async mount-load microtask so a later resolve can't clobber our mutations.
async function mounted() {
  const hook = renderHook(() => useInbox(onLost));
  await act(async () => {});
  return hook;
}

describe("useInbox", () => {
  it("tells when a capture couldn't be stored", async () => {
    const { result } = await mounted();
    onLost.mockClear();
    const full = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    act(() => result.current.add("idea"));
    await waitFor(() => expect(onLost).toHaveBeenCalled());
    full.mockRestore();
  });

  it("captures, persists, and orders newest-first", async () => {
    const { result } = await mounted();
    act(() => result.current.add("first"));
    act(() => result.current.add("second"));
    expect(result.current.items.map((i) => i.text)).toEqual(["second", "first"]);
    await waitFor(async () => {
      expect((await getInbox()).map((i) => i.text)).toEqual(["second", "first"]);
    });
  });

  it("ignores a blank capture", async () => {
    const { result } = await mounted();
    act(() => result.current.add("   "));
    expect(result.current.items).toHaveLength(0);
  });

  it("removes one item and clears all", async () => {
    const { result } = await mounted();
    act(() => result.current.add("keep"));
    act(() => result.current.add("drop"));
    const dropId = result.current.items.find((i) => i.text === "drop")?.id;
    if (!dropId) throw new Error("missing item");
    act(() => result.current.remove(dropId));
    expect(result.current.items.map((i) => i.text)).toEqual(["keep"]);
    act(() => result.current.clear());
    expect(result.current.items).toHaveLength(0);
    await waitFor(async () => expect(await getInbox()).toHaveLength(0));
  });

  it("loads persisted items on mount", async () => {
    const first = await mounted();
    act(() => first.result.current.add("persisted"));
    await waitFor(async () => expect((await getInbox()).length).toBeGreaterThan(0));
    first.unmount();
    const second = await mounted();
    await waitFor(() =>
      expect(second.result.current.items.some((i) => i.text === "persisted")).toBe(true),
    );
  });
});

describe("useFiledThoughts", () => {
  const map = (topics: string[]): MindMapDoc => ({
    schemaVersion: 1,
    title: "Map",
    root: { id: "r", topic: "Map", children: [] },
    id: "m",
    floatingTopics: topics.map((id) => ({ id, topic: id, children: [] })),
  });

  it("brings a thought back when its filing is undone, not when its topic is deleted", () => {
    const add = vi.fn(() => "item");
    const remove = vi.fn();
    const inbox = { add, remove };
    const { result, rerender } = renderHook(
      ({ doc, canRedo }) => useFiledThoughts(inbox, doc, canRedo),
      { initialProps: { doc: map([]), canRedo: false } },
    );
    result.current("t", "Thought");
    rerender({ doc: map(["t"]), canRedo: false });
    rerender({ doc: map([]), canRedo: false }); // deleted
    expect(add).not.toHaveBeenCalled();
    rerender({ doc: map(["t"]), canRedo: true }); // undone, and then the filing too
    rerender({ doc: map([]), canRedo: true });
    expect(add).toHaveBeenCalledExactlyOnceWith("Thought");
    rerender({ doc: map(["t"]), canRedo: false }); // redone
    expect(remove).toHaveBeenCalledExactlyOnceWith("item");
  });
});

describe("useInbox in two tabs", () => {
  it("adds to what the other one stored", async () => {
    const one = await mounted();
    const two = await mounted();
    act(() => one.result.current.add("from one"));
    await waitFor(async () => expect(await getInbox()).toHaveLength(1));
    act(() => two.result.current.add("from two"));
    await waitFor(() =>
      expect(two.result.current.items.map((i) => i.text)).toEqual(["from two", "from one"]),
    );
    expect(await getInbox()).toHaveLength(2);
  });
});
