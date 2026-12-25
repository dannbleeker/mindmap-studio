// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { labelLines } from "../src/mindmap/flow/exportMeasure";

// labelLines (#187): reads from the canvas DOM where the browser broke a topic label. jsdom has no layout,
// so the Range is stubbed: `topAt` says how far down the character at an offset of the label is drawn.

const label = (html: string) => {
  const el = document.createElement("span");
  el.innerHTML = html;
  document.body.append(el);
  return el;
};
const rangeOver = (el: Element, topAt: (offset: number) => number) => {
  const offsetOf = (node: Node, at: number) => {
    const before = document.createRange();
    before.setStart(el, 0);
    before.setEnd(node, at);
    return before.toString().length;
  };
  let from = 0;
  let to = 0;
  return {
    selectNodeContents: () => {
      from = 0;
      to = el.textContent?.length ?? 0;
    },
    setStart: (node: Node, at: number) => {
      from = offsetOf(node, at);
    },
    setEnd: (node: Node, at: number) => {
      to = offsetOf(node, at);
    },
    getClientRects: () =>
      Array.from({ length: to - from }, (_, i) => ({ top: topAt(from + i), height: 18 })),
  } as unknown as Range;
};
const linesOf = (html: string, topAt: (offset: number) => number) => {
  const el = label(html);
  return labelLines(el, rangeOver(el, topAt));
};

describe("labelLines", () => {
  it("is one line when every fragment sits on it, give or take an emoji's nudge", () => {
    expect(linesOf("Project 🚀", (i) => (i > 7 ? 11.5 : 10))).toEqual(["Project 🚀"]);
  });
  it("breaks where the browser did, also inside formatting", () => {
    const wrapped = (i: number) => (i < 8 ? 10 : 28);
    expect(linesOf("Leaf at forty pixels", wrapped)).toEqual(["Leaf at", "forty pixels"]);
    expect(linesOf("Leaf <b>at forty</b> pixels", wrapped)).toEqual(["Leaf at", "forty pixels"]);
  });
  it("breaks a long word that the browser broke", () => {
    expect(linesOf("Donaudampf", (i) => (i < 5 ? 10 : 28))).toEqual(["Donau", "dampf"]);
  });
  it("keeps the label's own line breaks", () => {
    expect(linesOf("One\n\nTwo", (i) => (i < 4 ? 10 : 46))).toEqual(["One", "", "Two"]);
  });
  it("is undefined when nothing was laid out", () => {
    const el = label("Hidden");
    const range = { selectNodeContents: () => {}, getClientRects: () => [] } as unknown as Range;
    expect(labelLines(el, range)).toBeUndefined();
  });
});
