import { describe, expect, it } from "vitest";
import { parseMmap } from "../src/import/mmap";
import { fromFreemind, toFreemind } from "../src/io/freemind";
import { toMmap } from "../src/io/mmap";
import { fromSmmx, toSmmx } from "../src/io/smmx";
import { fromXmind, toXmind } from "../src/io/xmind";
import { addSubtree, applyRollups, newMapFromBranch } from "../src/mindmap/flow/ops";
import { relinkTopics } from "../src/model/topicLinks";
import type { MindMapDoc } from "../src/model/types";

// Links between topics name a topic's id, and importing, pasting and copying give topics new ids.

const doc = (): MindMapDoc => ({
  schemaVersion: 1,
  id: "d",
  title: "R",
  root: {
    id: "r",
    topic: "R",
    children: [
      {
        id: "plan",
        topic: "Plan",
        children: [
          {
            id: "sm-2", // an id that the file format itself will give to another topic
            topic: "A",
            hyperlink: "#node=b",
            note: "see [B](#node=b)",
            children: [],
          },
          { id: "b", topic: "B", hyperlink: "#node=r", children: [] },
        ],
      },
    ],
  },
});

const formats: [string, (d: MindMapDoc) => MindMapDoc][] = [
  ["smmx", (d) => fromSmmx(toSmmx(d))],
  ["mmap", (d) => parseMmap(toMmap(d)).doc],
  ["xmind", (d) => fromXmind(toXmind(d))],
  ["freemind", (d) => fromFreemind(toFreemind(d))],
];

describe("links between topics", () => {
  it.each(formats)("still lead to the same topics after a round trip through %s", (_, trip) => {
    const before = doc();
    const { root } = trip(before);
    const [a, b] = root.children[0].children;
    expect(a.hyperlink).toBe(`#node=${b.id}`);
    expect(a.note).toBe(`see [B](#node=${b.id})`);
    expect(b.hyperlink).toBe(`#node=${root.id}`);
    expect(before).toEqual(doc()); // an export leaves the map alone
  });

  it("lead to the copies in a copied branch, and outside it to the topic itself", () => {
    const [plan] = doc().root.children;
    const check = (copy: typeof plan, outside: string) => {
      const [a, b] = copy.children;
      expect(b.id).not.toBe("b");
      expect(a.hyperlink).toBe(`#node=${b.id}`);
      expect(a.note).toBe(`see [B](#node=${b.id})`);
      expect(b.hyperlink).toBe(outside);
    };
    check((newMapFromBranch(doc(), "plan") as MindMapDoc).root, "#map=d&node=r");
    check(addSubtree(doc(), "r", [plan]).doc.root.children[1], "#node=r");
    const rollup = doc();
    rollup.root.children = [{ id: "h", topic: "H", rollup: "m", children: [] }];
    check(
      applyRollups(rollup, new Map([["m", [plan]]])).doc.root.children[0].children[0],
      "#map=m&node=r",
    );
  });
});

describe("relinkTopics", () => {
  it("is quick about a crafted note", () => {
    const start = performance.now();
    const note = "](#node=".repeat(50_000);
    relinkTopics(
      [{ id: "a", topic: "A", note, children: [] }],
      () => undefined,
      () => undefined,
    );
    expect(performance.now() - start).toBeLessThan(1000); // took 10 s
  });
});
