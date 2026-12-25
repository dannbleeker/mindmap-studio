import { describe, expect, it } from "vitest";
import {
  addChild,
  addSibling,
  detachBranch,
  groupBranch,
  groupNodes,
  groupSummary,
  indentSelection,
  moveInTree,
  moveSelectionInTree,
  pasteBranch,
} from "../src/mindmap/flow/ops";
import type { MapNode, MindMapDoc } from "../src/model/types";

const n = (id: string, children: MapNode[] = []): MapNode => ({ id, topic: id, children });
const base = (): MindMapDoc => ({
  schemaVersion: 1,
  id: "d",
  title: "T",
  root: n("r", [n("a", [n("a1"), n("a2")]), n("b", [n("b1", [n("b11")])]), n("c")]),
});
const grouped = groupSummary(groupBranch(base(), "a").doc, "a").doc;
const held = (doc: MindMapDoc) => [doc.boundaries?.[0].nodeIds, doc.summaries?.[0].nodeIds];
const both = (...ids: string[]) => [ids, ids];

describe("boundaries and summaries follow their branch", () => {
  it("takes in new topics, at any depth", () => {
    const child = addChild(grouped, "a1");
    expect(held(child.doc)).toEqual(both("a", "a1", "a2", child.selectId as string));
    const sibling = addSibling(grouped, "a2");
    expect(held(sibling.doc)).toEqual(both("a", "a1", "a2", sibling.selectId as string));
    // Beside the branch, not in it.
    expect(held(addSibling(grouped, "a").doc)).toEqual(both("a", "a1", "a2"));
    expect(held(pasteBranch(grouped, "a", n("x", [n("y")])).doc)[0]).toHaveLength(5);
  });

  it("takes in a branch moved into it and lets go of one moved out", () => {
    expect(held(moveInTree(grouped, "b", "a", "child").doc)).toEqual(
      both("a", "a1", "a2", "b", "b1", "b11"),
    );
    expect(held(moveInTree(grouped, "a2", "b", "child").doc)).toEqual(both("a", "a1"));
    expect(held(detachBranch(grouped, "a1").doc)).toEqual(both("a", "a2"));
    // The whole of it moved: nothing changes.
    expect(held(moveInTree(grouped, "a", "b", "child").doc)).toEqual(both("a", "a1", "a2"));
    // Within the branch.
    expect(held(moveInTree(grouped, "a2", "a1", "child").doc)).toEqual(both("a", "a1", "a2"));
  });

  it("does so for several topics at once", () => {
    const out = moveSelectionInTree(grouped, ["a1", "a2"], "a1", "c", "child").doc;
    expect(held(out)).toEqual(both("a"));
    expect(held(indentSelection(grouped, ["b"]).doc)[0]).toHaveLength(6);
  });

  it("leaves a hand-picked part of a branch as it is", () => {
    const some = groupNodes(base(), ["b", "b1"]).doc;
    expect(addChild(some, "b").doc.boundaries).toEqual(some.boundaries);
    expect(moveInTree(some, "b1", "c", "child").doc.boundaries).toEqual(some.boundaries);
  });
});
