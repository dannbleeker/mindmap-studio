// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { unwrappedLabel } from "../src/mindmap/flow/exportMeasure";

// unwrappedLabel (#187): reads from the canvas DOM whether the browser laid a topic label out on one
// line. jsdom has no layout, so the Range's client rects are stubbed per case.

const label = (html: string) => {
  const el = document.createElement("span");
  el.innerHTML = html;
  return el;
};
const rangeWith = (rects: { top: number; height: number }[]) =>
  ({ selectNodeContents: () => {}, getClientRects: () => rects }) as unknown as Range;

describe("unwrappedLabel", () => {
  it("returns the text when every fragment sits on one line", () => {
    const r = rangeWith([
      { top: 10, height: 18 },
      { top: 11.5, height: 18 },
    ]); // emoji fallback nudge
    expect(unwrappedLabel(label("Project 🚀"), r)).toBe("Project 🚀");
  });
  it("returns undefined when the label wrapped", () => {
    const r = rangeWith([
      { top: 10, height: 18 },
      { top: 28, height: 18 },
    ]);
    expect(unwrappedLabel(label("Milestones"), r)).toBeUndefined();
  });
  it("leaves the outline number out so it matches the title", () => {
    const r = rangeWith([{ top: 10, height: 18 }]);
    const el = label('<span data-export-number="">1.2</span>Goals');
    expect(unwrappedLabel(el, r)).toBe("Goals");
  });
  it("returns undefined when nothing was laid out", () => {
    expect(unwrappedLabel(label("Hidden"), rangeWith([]))).toBeUndefined();
  });
});

describe("unwrappedLabel: a label with line breaks of its own", () => {
  it("counts as unwrapped as long as the browser added none", () => {
    const el = label("One\nTwo longer");
    const two = [
      { top: 10, height: 18 },
      { top: 28, height: 18 },
    ];
    expect(unwrappedLabel(el, rangeWith(two))).toBe("One\nTwo longer");
    expect(unwrappedLabel(el, rangeWith([...two, { top: 46, height: 18 }]))).toBeUndefined();
  });
});
