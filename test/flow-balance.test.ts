import { describe, expect, it } from "vitest";
import { balanceMap, findNode, setNodeSide } from "../src/mindmap/flow/ops";
import { type SideHint, project, recordSides, withSideHint } from "../src/mindmap/flow/project";
import type { MapNode, MindMapDoc } from "../src/model/types";

// Two-sided ("side") map balancing: main branches are split left/right by subtree weight using
// Longest-Processing-Time (assignSides), honouring any pinned side; setNodeSide pins a branch and
// balanceMap clears every pin so the auto-balance reasserts.

const PALETTE = ["#E8593C", "#3B8BD4", "#27500A"];
const leaf = (id: string, side?: "left" | "right"): MapNode => ({
  id,
  topic: id,
  children: [],
  ...(side ? { side } : {}),
});
const branch = (id: string, kids: number, side?: "left" | "right"): MapNode => ({
  id,
  topic: id,
  children: Array.from({ length: kids }, (_, i) => leaf(`${id}${i}`)),
  ...(side ? { side } : {}),
});
const rootWith = (children: MapNode[]): MindMapDoc => ({
  schemaVersion: 1,
  id: "d",
  title: "R",
  root: { id: "r", topic: "R", children },
});
const sub = (n: MapNode): number => 1 + n.children.reduce((s, c) => s + sub(c), 0);

function sideById(doc: MindMapDoc): Map<string, "left" | "right" | undefined> {
  const proj = project(doc, PALETTE, false, "side");
  return new Map(proj.nodes.map((n) => [n.id, n.data.side]));
}
function sideWeights(doc: MindMapDoc): { left: number; right: number } {
  const sides = sideById(doc);
  let left = 0;
  let right = 0;
  for (const c of doc.root.children) {
    if (sides.get(c.id) === "left") left += sub(c);
    else right += sub(c);
  }
  return { left, right };
}

describe("two-sided map balancing", () => {
  it("balances main branches by subtree weight regardless of order (LPT, not in-order greedy)", () => {
    // Four size-1 branches THEN one size-5 branch. In-order greedy lands 7/2; LPT lands 5/4.
    const doc = rootWith([leaf("a"), leaf("b"), leaf("c"), leaf("d"), branch("e", 4)]);
    const { left, right } = sideWeights(doc);
    expect(left + right).toBe(9);
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1); // optimal split — only LPT achieves this
  });

  it("honours a pinned branch and balances the rest around it", () => {
    const doc = rootWith([branch("a", 4, "left"), leaf("b"), leaf("c")]); // a (size 5) pinned left
    const sides = sideById(doc);
    expect(sides.get("a")).toBe("left"); // pin honoured
    // b + c (size 1 each) go right to counterbalance the heavy left pin
    expect(sides.get("b")).toBe("right");
    expect(sides.get("c")).toBe("right");
  });

  it("setNodeSide pins a branch; undefined clears it", () => {
    const doc = rootWith([leaf("a"), leaf("b")]);
    expect(findNode(setNodeSide(doc, "a", "left").doc, "a")?.side).toBe("left");
    const pinned = setNodeSide(doc, "a", "right").doc;
    expect(findNode(setNodeSide(pinned, "a", undefined).doc, "a")?.side).toBeUndefined();
  });

  it("balanceMap clears every main branch's pin; no-op when nothing is pinned", () => {
    const doc = rootWith([leaf("a", "left"), leaf("b", "right")]);
    const balanced = balanceMap(doc).doc;
    expect(balanced.root.children.every((c) => c.side === undefined)).toBe(true);
    const clean = rootWith([leaf("a"), leaf("b")]);
    expect(balanceMap(clean).doc).toBe(clean); // same ref → no spurious undo step
  });
});

// #184: the canvas remembers where each main branch was drawn (a SideHint) and feeds it back into the
// next render, so an edit that changes subtree weights doesn't flip existing branches across the root.
describe("side hint (stable sides across edits, #184)", () => {
  const sidesOf = (doc: MindMapDoc, hint: SideHint = new Map()) => {
    const nodes = project(withSideHint(doc, hint), PALETTE).nodes;
    const at = (id: string) => nodes.find((n) => n.id === id)?.data.side;
    return { nodes, at };
  };

  it("pins the bug: without a hint, adding a child to B swaps A and B", () => {
    expect(sidesOf(rootWith([leaf("A"), leaf("B")])).at("B")).toBe("left");
    const after = sidesOf(rootWith([leaf("A"), branch("B", 1)]));
    expect([after.at("A"), after.at("B")]).toEqual(["left", "right"]);
  });

  it("keeps existing branches on their side when one grows", () => {
    const before = rootWith([leaf("A"), leaf("B")]);
    const hint = recordSides(new Map(), before, sidesOf(before).nodes);
    expect(hint).toEqual(
      new Map([
        ["A", "right"],
        ["B", "left"],
      ]),
    );
    const after = sidesOf(rootWith([leaf("A"), branch("B", 3)]), hint);
    expect([after.at("A"), after.at("B")]).toEqual(["right", "left"]);
  });

  it("remembers where a branch was before it was pinned, so undoing the pin takes it back", () => {
    const before = rootWith([leaf("A"), leaf("B")]);
    const hint = recordSides(new Map(), before, sidesOf(before).nodes);
    const pinned = rootWith([leaf("B"), leaf("A", "left")]);
    const kept = recordSides(hint, pinned, sidesOf(pinned, hint).nodes);
    expect(sidesOf(before, kept).at("A")).toBe("right");
  });

  it("balances only a new branch, against the kept ones", () => {
    const hint: SideHint = new Map([
      ["A", "right"],
      ["B", "left"],
    ]);
    // B is the heavier side, so the new C goes right.
    const r = sidesOf(rootWith([leaf("A"), branch("B", 3), leaf("C")]), hint);
    expect([r.at("A"), r.at("B"), r.at("C")]).toEqual(["right", "left", "right"]);
  });

  it("lets an explicit pin win over the hint, and never writes to the model", () => {
    const doc = rootWith([leaf("A", "left"), leaf("B")]);
    const hint: SideHint = new Map([
      ["A", "right"],
      ["B", "right"],
    ]);
    const hinted = withSideHint(doc, hint);
    expect(hinted.root.children.map((c) => c.side)).toEqual(["left", "right"]);
    expect(doc.root.children.map((c) => c.side)).toEqual(["left", undefined]);
    expect(withSideHint(doc, new Map())).toBe(doc);
  });

  it("keeps entries for branches not drawn this time (collapsed root / drilled view)", () => {
    const doc = {
      ...rootWith([leaf("A"), leaf("B")]),
      root: { ...rootWith([leaf("A"), leaf("B")]).root, collapsed: true },
    };
    const prev: SideHint = new Map([["A", "left"]]);
    expect(recordSides(prev, doc, project(doc, PALETTE).nodes)).toEqual(prev);
  });
});
