import { describe, expect, it } from "vitest";
import type { LayoutKind } from "../src/mindmap/contract";
import { placeSummary } from "../src/mindmap/flow/summaryGeometry";

const box = (x: number, y: number) => ({ x, y, w: 80, h: 30 });
const side = (
  kind: LayoutKind,
  topics: Record<string, { x: number; y: number }>,
  label = "Sum",
) => {
  const rects = new Map(Object.entries(topics).map(([id, p]) => [id, box(p.x, p.y)]));
  return placeSummary(["a"], rects, "root", kind, label)?.side;
};
const root = { x: 0, y: 0 };

describe("placeSummary", () => {
  it("goes away from the root, or past the far end where branches stand side by side", () => {
    expect(side("side", { root, a: { x: 300, y: 0 } })).toBe("right");
    expect(side("side", { root, a: { x: -300, y: 0 } })).toBe("left");
    expect(side("org-down", { root, a: { x: 0, y: 120 } })).toBe("bottom");
    expect(side("org-up", { root, a: { x: 0, y: -120 } })).toBe("top");
    expect(side("fishbone", { root, a: { x: -200, y: -150 } })).toBe("top");
    expect(side("fishbone", { root, a: { x: -200, y: 150 } })).toBe("bottom");
  });

  it("takes a side with room when a topic is in the way", () => {
    // Free layout, arranged as an org chart: the next branch is right beside it.
    const org = { root, a: { x: 100, y: 120 }, b: { x: 206, y: 120 } };
    expect(side("freeform", org)).toBe("bottom");
    // A sticky note right under it.
    expect(side("org-down", { root, a: { x: 300, y: 120 }, note: { x: 300, y: 190 } })).toBe(
      "right",
    );
  });

  it("keeps its usual side when there is a topic on every one", () => {
    const crowd = {
      root,
      a: { x: 300, y: 300 },
      r: { x: 400, y: 300 },
      l: { x: 200, y: 300 },
      t: { x: 300, y: 250 },
      b: { x: 300, y: 350 },
    };
    expect(side("side", crowd)).toBe("right");
  });

  it("has no place without a topic on the canvas", () => {
    expect(side("side", { root })).toBeUndefined();
  });
});
