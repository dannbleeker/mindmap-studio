// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { edit, settle, startHistory } from "../src/editHistory";

let root: HTMLDivElement;
const type = (html: string) => {
  root.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText" }));
  root.innerHTML = html;
  root.dispatchEvent(new InputEvent("input", { inputType: "insertText" }));
};
const put = (html: string) =>
  edit(root, () => {
    root.innerHTML = html;
  });
const press = (key: string, shiftKey = false) =>
  root.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, ctrlKey: true }));
const undo = () => press("z");
const redo = () => press("Z", true);

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = "<div></div>";
  root = document.body.firstChild as HTMLDivElement;
  root.innerHTML = "<p>start</p>";
  startHistory(root);
});
afterEach(() => vi.useRealTimers());

it("goes back over each change and forward again, telling the owner", () => {
  put("<p>a</p>");
  put("<p>b</p>");
  const told = vi.fn();
  root.addEventListener("input", told);
  undo();
  expect(root.innerHTML).toBe("<p>a</p>");
  undo();
  undo();
  expect(root.innerHTML).toBe("<p>start</p>");
  redo();
  press("y");
  redo();
  expect(root.innerHTML).toBe("<p>b</p>");
  expect(told).toHaveBeenCalledTimes(4);
});

it("follows the browser's own undo command", () => {
  put("<p>a</p>");
  root.dispatchEvent(new InputEvent("beforeinput", { inputType: "historyUndo" }));
  expect(root.innerHTML).toBe("<p>start</p>");
});

it("drops what was undone after another change", () => {
  put("<p>a</p>");
  undo();
  put("<p>c</p>");
  redo();
  expect(root.innerHTML).toBe("<p>c</p>");
});

it("takes quick typing as one step, apart from a command", () => {
  type("<p>h</p>");
  type("<p>he</p>");
  put("<h1>he</h1>");
  type("<h1>hey</h1>");
  undo();
  expect(root.innerHTML).toBe("<h1>he</h1>");
  undo();
  expect(root.innerHTML).toBe("<p>he</p>");
  undo();
  expect(root.innerHTML).toBe("<p>start</p>");
});

it("puts the selection back where the change was made", () => {
  const text = root.firstChild?.firstChild as Text;
  window.getSelection()?.setBaseAndExtent(text, 1, text, 3);
  type("<p>sXrt</p>");
  undo();
  expect(window.getSelection()?.toString()).toBe("ta");
});

it("finds the place in text that was in several pieces", () => {
  root.innerHTML = "<p>say <b>big</b></p>";
  startHistory(root);
  const p = root.firstChild as HTMLElement;
  (p.firstChild as Text).splitText(2);
  const b = p.lastChild?.firstChild as Text;
  window.getSelection()?.collapse(b, 2);
  type("<p>x</p>");
  undo();
  const sel = window.getSelection();
  expect([sel?.anchorNode?.textContent, sel?.anchorOffset]).toEqual(["big", 2]);
});

it("forgets the oldest steps of a long session", () => {
  for (let i = 0; i < 300; i++) put(`<p>${i}</p>`);
  for (let i = 0; i < 300; i++) undo();
  expect(root.innerHTML).toBe("<p>100</p>");
});

it("undoes and redoes what was done elsewhere with a step, unless that is kept", () => {
  const also = vi.fn();
  edit(
    root,
    () => {
      root.innerHTML = "<p>linked</p>";
    },
    also,
  );
  type("<p>linked on</p>");
  undo();
  expect(also).not.toHaveBeenCalled();
  undo();
  redo();
  expect(also.mock.calls).toEqual([[false], [true]]);
  settle(root, false);
  settle(root, false);
  expect(also).toHaveBeenCalledTimes(3);
  expect(also).toHaveBeenLastCalledWith(false);
});
