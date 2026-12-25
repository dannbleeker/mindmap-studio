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
  });

  it("is false while a modal covers the map", () => {
    document.body.innerHTML = '<div role="dialog" aria-modal="true"></div>';
    expect(press(document.body, { ctrlKey: true })).toBe(false);
  });
});
