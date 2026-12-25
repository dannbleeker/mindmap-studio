// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import type { RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGuidedWalk } from "../src/hooks/useGuidedWalk";
import type { MindMapHandle } from "../src/mindmap";
import type { MindMapDoc } from "../src/model/types";

// Guided walk hook — outline-order stepping with a spotlight, ←/→ + Esc keyboard handling.

const doc: MindMapDoc = {
  schemaVersion: 1,
  id: "d",
  title: "R",
  root: {
    id: "r",
    topic: "R",
    children: [
      { id: "a", topic: "A", children: [{ id: "a1", topic: "A1", children: [] }] },
      { id: "b", topic: "B", children: [] },
    ],
  },
};

function setup() {
  const setFocus = vi.fn();
  const setDrillId = vi.fn();
  const focusNode = vi.fn();
  const frameBranch = vi.fn();
  const liveDocRef = { current: doc } as RefObject<MindMapDoc>;
  const mapRef = {
    current: { focusNode, frameBranch } as unknown as MindMapHandle,
  } as RefObject<MindMapHandle | null>;
  const hook = renderHook(() =>
    useGuidedWalk({ liveDoc: doc, liveDocRef, mapRef, setFocus, setDrillId }),
  );
  return { hook, setFocus, setDrillId, focusNode, frameBranch };
}

const key = (k: string) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  });

beforeEach(() => {
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  }) as typeof globalThis.requestAnimationFrame;
  try {
    localStorage.removeItem("mindmap-cinematic-walk"); // each test starts with cinematic off
  } catch {
    // ignore
  }
});
afterEach(() => vi.restoreAllMocks());

describe("useGuidedWalk", () => {
  it("starts at the first topic and spotlights it (focus + canvas centre)", () => {
    const { hook, setFocus, focusNode } = setup();
    expect(hook.result.current.index).toBeNull();
    expect(hook.result.current.total).toBe(4); // r, a, a1, b (depth-first outline)
    act(() => hook.result.current.start());
    expect(hook.result.current.index).toBe(0);
    expect(hook.result.current.node?.id).toBe("r");
    expect(setFocus).toHaveBeenCalledWith({ id: "r", topic: "R" });
    expect(focusNode).toHaveBeenCalledWith("r");
  });

  it("leaves a branch view, so every topic it visits is on the canvas", () => {
    const { hook, setDrillId } = setup();
    act(() => hook.result.current.start());
    expect(setDrillId).toHaveBeenCalledWith(null);
    setDrillId.mockClear(); // a branch shown alone on the way
    act(() => hook.result.current.step(1));
    expect(setDrillId).toHaveBeenCalledWith(null);
  });

  it("keeps going when the topics it stood on are deleted", () => {
    const still = { mapRef: { current: null }, setFocus: vi.fn(), setDrillId: vi.fn() };
    const hook = renderHook(
      ({ d }: { d: MindMapDoc }) =>
        useGuidedWalk({
          liveDoc: d,
          liveDocRef: { current: d },
          ...still,
        }),
      { initialProps: { d: doc } },
    );
    act(() => hook.result.current.start());
    act(() => hook.result.current.step(99));
    expect(hook.result.current.node?.id).toBe("b");
    hook.rerender({ d: { ...doc, root: { ...doc.root, children: [doc.root.children[0]] } } });
    expect(hook.result.current.index).toBe(2);
    expect(hook.result.current.node?.id).toBe("a1");
  });

  it("leaves arrow keys with a modifier to the canvas", () => {
    const { hook } = setup();
    act(() => hook.result.current.start());
    const press = (init: KeyboardEventInit) =>
      act(() => void window.dispatchEvent(new KeyboardEvent("keydown", init)));
    press({ key: "ArrowRight", altKey: true, shiftKey: true });
    expect(hook.result.current.index).toBe(0);
    press({ key: "ArrowRight" });
    expect(hook.result.current.index).toBe(1);
  });

  it("steps forward/back (clamped) and exposes the current node", () => {
    const { hook } = setup();
    act(() => hook.result.current.start());
    act(() => hook.result.current.step(1));
    expect(hook.result.current.node?.id).toBe("a");
    act(() => hook.result.current.step(99)); // clamps to the last topic
    expect(hook.result.current.index).toBe(3);
    expect(hook.result.current.node?.id).toBe("b");
    act(() => hook.result.current.step(-99)); // clamps to the first
    expect(hook.result.current.index).toBe(0);
  });

  it("←/→ keys step while walking; ignored when not walking", () => {
    const { hook } = setup();
    key("ArrowRight"); // not walking → no-op
    expect(hook.result.current.index).toBeNull();
    act(() => hook.result.current.start());
    key("ArrowRight");
    expect(hook.result.current.index).toBe(1);
    key("ArrowLeft");
    expect(hook.result.current.index).toBe(0);
  });

  it("goes to a topic's step, if it has one", () => {
    const { hook } = setup();
    act(() => hook.result.current.start());
    act(() => expect(hook.result.current.goTo("nope")).toBe(false));
    expect(hook.result.current.index).toBe(0);
    act(() => expect(hook.result.current.goTo(doc.root.children[0].id)).toBe(true));
    expect(hook.result.current.node?.id).toBe(doc.root.children[0].id);
  });

  it("Esc exits the walk and clears the spotlight + drill", () => {
    const { hook, setFocus, setDrillId } = setup();
    act(() => hook.result.current.start());
    key("Escape");
    expect(hook.result.current.index).toBeNull();
    expect(setFocus).toHaveBeenLastCalledWith(null);
    expect(setDrillId).toHaveBeenCalledWith(null);
  });

  it("exit() turns the walk off and clears focus", () => {
    const { hook, setFocus } = setup();
    act(() => hook.result.current.start());
    act(() => hook.result.current.exit());
    expect(hook.result.current.index).toBeNull();
    expect(setFocus).toHaveBeenLastCalledWith(null);
  });

  it("cinematic mode frames each branch (vs centring the topic) and persists the choice", () => {
    const { hook, focusNode, frameBranch } = setup();
    expect(hook.result.current.cinematic).toBe(false);
    act(() => hook.result.current.start());
    expect(focusNode).toHaveBeenCalledWith("r"); // flat: centre the topic
    expect(frameBranch).not.toHaveBeenCalled();

    act(() => hook.result.current.toggleCinematic());
    expect(hook.result.current.cinematic).toBe(true);
    expect(localStorage.getItem("mindmap-cinematic-walk")).toBe("on"); // remembered
    // Toggling re-frames the current step cinematically.
    expect(frameBranch).toHaveBeenCalledWith("r", { duration: 550 });

    frameBranch.mockClear();
    focusNode.mockClear();
    act(() => hook.result.current.step(1)); // → "a"
    expect(frameBranch).toHaveBeenCalledWith("a", { duration: 550 });
    expect(focusNode).not.toHaveBeenCalled();
  });

  it("restores cinematic mode from a previous session", () => {
    localStorage.setItem("mindmap-cinematic-walk", "on");
    const { hook } = setup();
    expect(hook.result.current.cinematic).toBe(true);
  });

  it("leaves Escape to a focused text field", () => {
    const { hook } = setup();
    act(() => hook.result.current.start());
    const input = document.body.appendChild(document.createElement("input"));
    input.focus();
    key("Escape");
    expect(hook.result.current.index).toBe(0);
    input.remove();
  });
});

describe("useGuidedWalk across maps", () => {
  it("ends the walk when another map opens", () => {
    const setFocus = vi.fn();
    const mapRef = {
      current: { focusNode: vi.fn(), frameBranch: vi.fn() } as unknown as MindMapHandle,
    } as RefObject<MindMapHandle | null>;
    const { result, rerender } = renderHook(
      ({ d }) =>
        useGuidedWalk({
          liveDoc: d,
          liveDocRef: { current: d },
          mapRef,
          setFocus,
          setDrillId: vi.fn(),
        }),
      { initialProps: { d: doc } },
    );
    act(() => result.current.start());
    rerender({ d: { ...doc, title: "Edited" } });
    expect(result.current.index).toBe(0); // an edit doesn't end it
    rerender({ d: { ...doc, id: "other" } });
    expect(result.current.index).toBeNull();
    expect(setFocus).toHaveBeenLastCalledWith(null);
  });
});
