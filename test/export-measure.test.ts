// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { singleLineLabel } from "../src/mindmap/flow/exportMeasure";

// singleLineLabel (#187): reads from the canvas DOM whether the browser laid a topic label out on one
// line. jsdom has no layout, so the Range's client rects are stubbed per case.

const label = (html: string) => {
  const el = document.createElement("span");
  el.innerHTML = html;
  return el;
};
const rangeWith = (rects: { top: number; height: number }[]) =>
  ({ selectNodeContents: () => {}, getClientRects: () => rects }) as unknown as Range;

describe("singleLineLabel", () => {
  it("returns the text when every fragment sits on one line", () => {
    const r = rangeWith([
      { top: 10, height: 18 },
      { top: 11.5, height: 18 },
    ]); // emoji fallback nudge
    expect(singleLineLabel(label("Project 🚀"), r)).toBe("Project 🚀");
  });
  it("returns undefined when the label wrapped", () => {
    const r = rangeWith([
      { top: 10, height: 18 },
      { top: 28, height: 18 },
    ]);
    expect(singleLineLabel(label("Milestones"), r)).toBeUndefined();
  });
  it("leaves the outline number out so it matches the title", () => {
    const r = rangeWith([{ top: 10, height: 18 }]);
    const el = label('<span data-export-number="">1.2</span>Goals');
    expect(singleLineLabel(el, r)).toBe("Goals");
  });
  it("returns undefined when nothing was laid out", () => {
    expect(singleLineLabel(label("Hidden"), rangeWith([]))).toBeUndefined();
  });
});
