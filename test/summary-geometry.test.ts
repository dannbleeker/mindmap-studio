import { describe, expect, it } from "vitest";
import type { LayoutKind } from "../src/mindmap/contract";
import { boundaryBoxes } from "../src/mindmap/flow/boundaryGeometry";
import { placeSummaries } from "../src/mindmap/flow/summaryGeometry";

const box = (x: number, y: number) => ({ x, y, w: 80, h: 30 });
const side = (
  kind: LayoutKind,
  topics: Record<string, { x: number; y: number }>,
  label = "Sum",
) => {
  const rects = new Map(Object.entries(topics).map(([id, p]) => [id, box(p.x, p.y)]));
  return placeSummaries([{ nodeIds: ["a"], label }], rects, "root", kind)[0]?.side;
};
const root = { x: 0, y: 0 };

describe("placeSummaries", () => {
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

  it("puts a summary outside the one over a part of its topics", () => {
    const rects = new Map([
      ["root", box(0, 0)],
      ["a", box(300, 0)],
      ["b", box(300, 60)],
    ]);
    const [outer, inner] = placeSummaries(
      [
        { nodeIds: ["a", "b"], label: "Phase 2" },
        { nodeIds: ["b"], label: "Later" },
      ],
      rects,
      "root",
      "side",
    );
    expect(inner?.side).toBe("right");
    expect(outer?.bracket.x).toBeGreaterThan((inner?.label.x ?? 0) + (inner?.label.w ?? 0));
  });

  it("goes over the title-tab of a boundary around the same topics", () => {
    const rects = new Map([
      ["root", box(0, 0)],
      ["a", box(0, -120)],
    ]);
    const boundaries = [{ id: "b", nodeIds: ["a"], label: "Titled group" }];
    const tab = boundaryBoxes(boundaries, rects)[0].tab;
    const place = (over: Parameters<typeof placeSummaries>[4]) =>
      placeSummaries([{ nodeIds: ["a"], label: "Sum" }], rects, "root", "org-up", over)[0];
    const bottom = (p: ReturnType<typeof place>) => (p?.bracket.y ?? 0) + (p?.bracket.h ?? 0);
    expect(bottom(place([]))).toBeGreaterThan(tab?.y ?? 0);
    const over = place(boundaries);
    expect(bottom(over)).toBeLessThan(tab?.y ?? 0);
    expect((over?.label.y ?? 0) + (over?.label.h ?? 0)).toBeLessThan(over?.bracket.y ?? 0);
  });
});
