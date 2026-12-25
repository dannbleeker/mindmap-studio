import { describe, expect, it } from "vitest";
import { boundaryBoxes, nesting } from "../src/mindmap/flow/boundaryGeometry";
import { placeSummaries } from "../src/mindmap/flow/summaryGeometry";
import { wrapText } from "../src/mindmap/flow/text";

describe("nesting", () => {
  it("finds every set that lies within another, also by way of a third", () => {
    const { order, within } = nesting([
      new Set(["a", "b", "c"]),
      new Set(["a"]),
      new Set(["a", "b"]),
      new Set(["c", "d"]),
    ]);
    expect(order).toEqual([1, 2, 3, 0]);
    expect([...within[0]].sort()).toEqual([1, 2]);
    expect([...within[2]]).toEqual([1]);
    expect(within[3].size).toBe(0);
  });

  it("copes with very many boundaries and summaries over the same topics", () => {
    const ids = Array.from({ length: 200 }, (_, i) => `t${i}`);
    const rects = new Map(ids.map((id, i) => [id, { x: 0, y: i * 40, w: 80, h: 30 }]));
    const many = Array.from({ length: 1000 }, (_, i) => ({ id: `o${i}`, nodeIds: ids }));
    const start = performance.now();
    expect(boundaryBoxes(many, rects)).toHaveLength(1000);
    expect(placeSummaries(many, rects, "t0", "right")).toHaveLength(1000);
    expect(performance.now() - start).toBeLessThan(2500); // took 6 s each
  });
});

it("wraps a very long line at once", () => {
  const start = performance.now();
  expect(wrapText("a ".repeat(20_000), 320, 0.0001)).toHaveLength(1);
  expect(performance.now() - start).toBeLessThan(1000); // took 20 s in the browser
});
