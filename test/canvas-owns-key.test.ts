// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { canvasOwnsKey } from "../src/mindmap/flow/canvasOwnsKey";

const press = (el: Element, init: KeyboardEventInit = {}): boolean => {
  let owns = false;
  const read = (e: KeyboardEvent) => {
    owns = canvasOwnsKey(e);
  };
  document.addEventListener("keydown", read, { once: true });
  el.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, ...init }));
  return owns;
};

afterEach(() => {
  document.body.innerHTML = "";
});

describe("canvasOwnsKey", () => {
  it("is true for the page itself", () => {
    expect(press(document.body)).toBe(true);
  });

  it("leaves plain keys to the outline tree, but keeps Ctrl shortcuts such as undo", () => {
    document.body.innerHTML = '<div role="tree"><div role="treeitem" id="row"></div></div>';
    const row = document.getElementById("row") as Element;
    expect(press(row)).toBe(false);
    expect(press(row, { ctrlKey: true })).toBe(true);
    // The tree moves its rows itself.
    expect(press(row, { key: "ArrowUp", ctrlKey: true, shiftKey: true })).toBe(false);
  });

  it("leaves the next key alone when the control it was used in goes away or is disabled", () => {
    for (const lose of [
      (b: HTMLButtonElement) => b.remove(),
      (b: HTMLButtonElement) => {
        b.disabled = true;
      },
    ]) {
      document.body.innerHTML = '<div class="react-flow"></div><button type="button"></button>';
      const button = document.querySelector("button") as HTMLButtonElement;
      button.focus();
      press(button, { key: "Enter" });
      button.blur();
      lose(button);
      expect(press(document.body, { key: "Enter" })).toBe(false);
      expect(press(document.body, { key: "z", ctrlKey: true })).toBe(true);
      document
        .querySelector(".react-flow")
        ?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      expect(press(document.body, { key: "Enter" })).toBe(true);
    }
  });

  it("goes on in the canvas with another key, or after a dialog", () => {
    document.body.innerHTML =
      '<div class="react-flow"></div><button type="button"></button><dialog><button type="button" id="ok"></button></dialog>';
    const ok = document.getElementById("ok") as HTMLButtonElement;
    press(ok, { key: "Enter" });
    ok.remove();
    expect(press(document.body)).toBe(true);
    const button = document.querySelector("button") as HTMLButtonElement;
    press(button, { key: "Enter" });
    button.remove();
    expect(press(document.body, { key: "Enter" })).toBe(false);
    expect(press(document.body, { key: "Tab" })).toBe(false); // on to the next control
    expect(press(document.body, { key: "ArrowDown" })).toBe(true);
    expect(press(document.body, { key: "Tab" })).toBe(true);
    expect(press(document.body, { key: "Enter" })).toBe(true);
  });

  it("goes on in the canvas at once from the start screen, the board, or a button back to the map", () => {
    for (const html of [
      '<button type="button"></button>',
      '<div class="react-flow"></div><div data-covers-map><button type="button"></button></div>',
      '<div class="react-flow"></div><button type="button" data-to-map></button>',
    ]) {
      document.body.innerHTML = html;
      press(document.querySelector("button") as Element, { key: "Enter" });
      document.body.innerHTML = '<div class="react-flow"></div>';
      expect(press(document.body, { key: "Enter" })).toBe(true);
    }
  });

  it("is false while a modal covers the map", () => {
    document.body.innerHTML = '<div role="dialog" aria-modal="true"></div>';
    expect(press(document.body, { ctrlKey: true })).toBe(false);
  });
});
