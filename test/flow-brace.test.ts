import { describe, expect, it } from "vitest";
import { braceGeometry, bracePath, computeBraces } from "../src/mindmap/flow/brace";
import { buildFlowState } from "../src/mindmap/flow/buildFlowState";
import type { MindMapDoc } from "../src/model/types";

// Brace-map fork geometry: the single source of truth shared by the canvas overlay and the SVG
// exporter, so testing it here pins canvas == export for the "{" connectors.

const parent = { x: 0, y: 40, w: 100, h: 40 }; // centre y = 60
const children = [
  { x: 200, y: 0, w: 80, h: 40 }, // centre y = 20
  { x: 220, y: 80, w: 80, h: 40 }, // centre y = 100
];

describe("flow brace map (pure geometry)", () => {
  it("spine spans the children's centres, set in beside the leftmost child (BRACE_GAP)", () => {
    const g = braceGeometry(parent, children);
    expect(g.spineX).toBe(178); // min child left (200) - 22
    expect(g.spineTop).toBe(20);
    expect(g.spineBottom).toBe(100);
    expect(g.parentRightX).toBe(100);
    expect(g.parentTeeY).toBe(60); // parent centre, within [20,100]
    expect(g.stubs).toEqual([
      { y: 20, fromX: 178, toX: 200 },
      { y: 100, fromX: 178, toX: 220 },
    ]);
  });

  it("draws the spine as far as a parent beyond its children", () => {
    const g = braceGeometry({ x: 0, y: 500, w: 100, h: 40 }, children);
    expect(g).toMatchObject({ parentTeeY: 520, spineTop: 20, spineBottom: 520 });
  });

  it("bracePath emits a parent tee, a spine, and one stub per child", () => {
    const d = bracePath(braceGeometry(parent, children));
    expect((d.match(/M /g) ?? []).length).toBe(4); // tee + spine + 2 stubs
    expect(d).toContain("M 100 60 L 178 60"); // parent tee
    expect(d).toContain("M 178 20 L 178 100"); // spine
  });

  it("computeBraces yields one group per visible parent-with-children, skipping collapsed", () => {
    const doc: MindMapDoc = {
      schemaVersion: 1,
      id: "d",
      title: "R",
      root: {
        id: "r",
        topic: "R",
        children: [
          { id: "a", topic: "A", children: [{ id: "a1", topic: "A1", children: [] }] },
          {
            id: "b",
            topic: "B",
            collapsed: true,
            children: [{ id: "b1", topic: "B1", children: [] }],
          },
        ],
      },
    };
    const groups = computeBraces(doc, "brace");
    expect(groups.map((g) => g.parentId).sort()).toEqual(["a", "r"]); // b collapsed → skipped
    expect(groups.find((g) => g.parentId === "r")?.childIds).toEqual(["a", "b"]);
  });

  it("a branch with a layout of its own has ribbons instead", () => {
    const leaf = (id: string) => ({ id, topic: id, children: [] });
    const doc: MindMapDoc = {
      schemaVersion: 1,
      id: "d",
      title: "R",
      root: {
        id: "r",
        topic: "R",
        children: [
          { id: "a", topic: "A", children: [leaf("a1")] },
          {
            id: "b",
            topic: "B",
            layout: "org-down",
            children: [{ id: "b1", topic: "B1", children: [leaf("b2")] }],
          },
        ],
      },
    };
    expect(computeBraces(doc, "brace").map((g) => g.parentId)).toEqual(["r", "a"]);
    const { edges } = buildFlowState({
      doc,
      palette: ["#111111"],
      numbered: false,
      kind: "brace",
      measured: [],
      selectedIds: new Set(),
      selectedEdgeId: null,
      litIds: null,
      hideUnmatched: false,
    });
    expect(edges.filter((e) => !e.hidden).map((e) => e.target)).toEqual(["b1", "b2"]);
  });

  it("a branch laid out as a brace map has forks in any map", () => {
    const leaf = (id: string) => ({ id, topic: id, children: [] });
    const a = { id: "a", topic: "A", layout: "brace", children: [leaf("a1")] };
    const b = { id: "b", topic: "B", children: [leaf("b1")] };
    const doc: MindMapDoc = {
      schemaVersion: 1,
      id: "d",
      title: "R",
      root: { id: "r", topic: "R", children: [a, b] },
    };
    expect(computeBraces(doc, "side").map((g) => g.parentId)).toEqual(["a"]);
    expect(computeBraces(doc, "freeform")).toEqual([]);
  });
});
