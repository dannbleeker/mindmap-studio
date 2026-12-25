// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useFocusHotkey } from "../src/hooks/useFocusHotkey";
import { onBackgroundEscape } from "../src/modal";

// Focus mode (#9): Ctrl/⌘+. drills into the selected topic / exits if already drilled; Esc exits.

const press = (key: string, opts: Partial<KeyboardEvent> = {}) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key, ...opts }));
  });

afterEach(() => {
  document.body.innerHTML = "";
});

describe("useFocusHotkey", () => {
  it.each(['<div role="menu"></div>', '<div aria-modal="true"></div>', "<textarea></textarea>"])(
    "leaves Esc to what is in front, even when that is gone by the time the key gets here: %s",
    (html) => {
      const setDrillId = vi.fn();
      renderHook(() =>
        useFocusHotkey({ enabled: true, drillId: "n1", selectedId: null, setDrillId }),
      );
      document.body.innerHTML = html;
      const front = document.body.firstElementChild as HTMLElement;
      front.focus();
      front.addEventListener("keydown", () => front.remove());
      const esc = () => new KeyboardEvent("keydown", { key: "Escape", bubbles: true });
      act(() => void front.dispatchEvent(esc()));
      expect(setDrillId).not.toHaveBeenCalled();
      act(() => void document.body.dispatchEvent(esc()));
      expect(setDrillId).toHaveBeenCalledWith(null);
    },
  );

  it("leaves Esc alone when that very press changes the selection, as dropping an empty new topic does", () => {
    const setDrillId = vi.fn();
    const at = (selectedId: string) => ({ enabled: true, drillId: "n1", selectedId, setDrillId });
    const { rerender } = renderHook(useFocusHotkey, { initialProps: at("new") });
    const field = document.createElement("textarea");
    document.body.append(field);
    field.focus();
    field.addEventListener("keydown", () => {
      field.remove();
      rerender(at("n2"));
    });
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(setDrillId).not.toHaveBeenCalled();
    press("Escape");
    expect(setDrillId).toHaveBeenCalledWith(null);
  });

  it("Ctrl/⌘+. focuses the selected topic when not drilled", () => {
    const setDrillId = vi.fn();
    renderHook(() =>
      useFocusHotkey({ enabled: true, drillId: null, selectedId: "n1", setDrillId }),
    );
    press(".", { ctrlKey: true });
    expect(setDrillId).toHaveBeenCalledWith("n1");
  });

  it("Ctrl/⌘+. exits when already drilled, and so does Esc", () => {
    const setDrillId = vi.fn();
    renderHook(() =>
      useFocusHotkey({ enabled: true, drillId: "n1", selectedId: "n2", setDrillId }),
    );
    press(".", { metaKey: true });
    expect(setDrillId).toHaveBeenLastCalledWith(null);
    press("Escape");
    expect(setDrillId).toHaveBeenLastCalledWith(null);
  });

  it("Esc does nothing when not drilled", () => {
    const setDrillId = vi.fn();
    renderHook(() =>
      useFocusHotkey({ enabled: true, drillId: null, selectedId: "n1", setDrillId }),
    );
    press("Escape");
    expect(setDrillId).not.toHaveBeenCalled();
  });

  it("is inert when disabled, and ignores the key while typing in a field", () => {
    const setDrillId = vi.fn();
    const { rerender } = renderHook(
      (props: { enabled: boolean }) =>
        useFocusHotkey({ ...props, drillId: null, selectedId: "n1", setDrillId }),
      { initialProps: { enabled: false } },
    );
    press(".", { ctrlKey: true });
    expect(setDrillId).not.toHaveBeenCalled();

    rerender({ enabled: true });
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    press(".", { ctrlKey: true });
    expect(setDrillId).not.toHaveBeenCalled();
  });
});

it("Esc goes to the mode furthest in front", () => {
  const [drill, playback] = [vi.fn(), vi.fn()];
  const offs = [onBackgroundEscape(playback, 1), onBackgroundEscape(drill)];
  press("Escape");
  offs[0]();
  expect([playback, drill].map((f) => f.mock.calls.length)).toEqual([1, 0]);
  press("Escape");
  offs[1]();
  expect(drill).toHaveBeenCalledOnce();
});

it("leaves the map alone behind a dialog", () => {
  const setDrillId = vi.fn();
  renderHook(() => useFocusHotkey({ enabled: true, drillId: null, selectedId: "n1", setDrillId }));
  document.body.innerHTML = '<div aria-modal="true"></div>';
  press(".", { ctrlKey: true });
  expect(setDrillId).not.toHaveBeenCalled();
});
