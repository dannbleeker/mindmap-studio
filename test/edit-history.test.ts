// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditHistory } from "../src/editHistory";

let root: HTMLDivElement;
let history: EditHistory;
const put = (html: string, typed = false) => {
  root.innerHTML = html;
  history.record(root, typed);
};

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = "<div></div>";
  root = document.body.firstChild as HTMLDivElement;
  root.innerHTML = "<p>start</p>";
  history = new EditHistory();
  history.reset(root);
});
afterEach(() => vi.useRealTimers());

it("goes back over each change and forward again", () => {
  put("<p>a</p>");
  put("<p>b</p>");
  expect(history.go(root, -1)).toBe(true);
  expect(root.innerHTML).toBe("<p>a</p>");
  history.go(root, -1);
  expect(root.innerHTML).toBe("<p>start</p>");
  expect(history.go(root, -1)).toBe(false);
  history.go(root, 1);
  history.go(root, 1);
  expect(root.innerHTML).toBe("<p>b</p>");
  expect(history.go(root, 1)).toBe(false);
});

it("drops what was undone after another change", () => {
  put("<p>a</p>");
  history.go(root, -1);
  put("<p>c</p>");
  expect(history.go(root, 1)).toBe(false);
  expect(root.innerHTML).toBe("<p>c</p>");
});

it("takes quick typing as one step, apart from a command", () => {
  put("<p>h</p>", true);
  put("<p>he</p>", true);
  put("<h1>he</h1>");
  put("<h1>hey</h1>", true);
  history.go(root, -1);
  expect(root.innerHTML).toBe("<h1>he</h1>");
  history.go(root, -1);
  expect(root.innerHTML).toBe("<p>he</p>");
  history.go(root, -1);
  expect(root.innerHTML).toBe("<p>start</p>");
});

it("puts the selection back where the command found it", () => {
  window
    .getSelection()
    ?.setBaseAndExtent(
      root.firstChild?.firstChild as Node,
      1,
      root.firstChild?.firstChild as Node,
      3,
    );
  history.mark(root);
  put("<ul><li>start</li></ul>");
  history.go(root, -1);
  expect(window.getSelection()?.toString()).toBe("ta");
});

it("forgets the oldest steps of a long session", () => {
  for (let i = 0; i < 300; i++) put(`<p>${i}</p>`);
  let steps = 0;
  while (history.go(root, -1)) steps++;
  expect(steps).toBe(199);
});
