import { describe, expect, it } from "vitest";
import { boundaryBoxes } from "../src/mindmap/flow/boundaryGeometry";
import { BOUNDARY_PAD } from "../src/mindmap/flow/style";

const rects = new Map([
  ["a", { x: 200, y: 50, w: 80, h: 30 }],
  ["a1", { x: 0, y: 0, w: 100, h: 30 }],
  ["a2", { x: 0, y: 100, w: 100, h: 30 }],
]);

describe("boundaryBoxes", () => {
  it("pads the topics that are drawn, and leaves out a boundary with none", () => {
    const boxes = boundaryBoxes(
      [
        { id: "x", nodeIds: ["a1", "gone"] },
        { id: "y", nodeIds: ["gone"] },
      ],
      rects,
    );
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toMatchObject({ x: -BOUNDARY_PAD, y: -BOUNDARY_PAD, label: "", tab: null });
  });

  it("puts the name of a boundary clear of the name of one inside it", () => {
    for (const nodeIds of [["a", "a1", "a2"], ["a1"]]) {
      const [outer, inner] = boundaryBoxes(
        [
          { id: "o", nodeIds, label: "Outer" },
          { id: "i", nodeIds: ["a1"], label: "Inner" },
        ],
        rects,
      ).sort((p, q) => p.y - q.y);
      expect(outer.y).toBeLessThanOrEqual(inner.tab?.y ?? 0);
      expect(outer.x).toBeLessThan(inner.x);
    }
  });

  it("does not grow a boundary that already has room for the one inside", () => {
    const [outer] = boundaryBoxes(
      [
        { id: "o", nodeIds: ["a", "a1", "a2"] },
        { id: "i", nodeIds: ["a"], label: "Inner" },
      ],
      rects,
    );
    expect(outer).toMatchObject({ x: -BOUNDARY_PAD, y: -BOUNDARY_PAD });
  });

  it("puts the name where it covers no other topic", () => {
    const list = new Map([
      ["one", { x: 0, y: 0, w: 60, h: 30 }],
      ["two", { x: 0, y: 48, w: 60, h: 30 }],
      ["sub", { x: 120, y: 48, w: 60, h: 30 }],
    ]);
    const tab = (nodeIds: string[], label = "Group") =>
      boundaryBoxes([{ id: "g", nodeIds, label }], list)[0].tab;
    expect(tab(["one"])).toMatchObject({ x: -2, y: -16 - 19 }); // free above it
    expect(tab(["two", "sub"])?.x).toBeGreaterThan(60); // to the right of "one"
    expect(tab(["two", "sub"])?.y).toBe(48 - 16 - 19);
    expect(tab(["two"])?.y).toBe(48 - 16); // no room above: inside
  });
});
