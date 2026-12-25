import { describe, expect, it } from "vitest";
import { TAB_H, boundaryBoxes } from "../src/mindmap/flow/boundaryGeometry";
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
    expect(boxes[0]).toMatchObject({ x: -BOUNDARY_PAD, y: -BOUNDARY_PAD, label: "", tabW: 0 });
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
      expect(outer.y).toBeLessThanOrEqual(inner.y - TAB_H);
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
});
