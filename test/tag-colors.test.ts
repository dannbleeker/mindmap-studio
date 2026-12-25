import { describe, expect, it } from "vitest";
import { deleteTag, renameTag } from "../src/mindmap/flow/ops";
import type { ConditionalRule, MapNode } from "../src/model/types";
import { matchesRule } from "../src/rules";
import { setTagColor, tagColor, tagColorMap } from "../src/tagColors";

const node = (tags: string[]): MapNode => ({ id: "n", topic: "N", tags, children: [] });

describe("tagColors", () => {
  it("setTagColor upserts a kind:tag rule whose background tints matching topics", () => {
    const rules = setTagColor(undefined, "risk", "#ff0000");
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({
      kind: "tag",
      value: "risk",
      style: { background: "#ff0000" },
    });
    // The rule actually matches a topic carrying the tag.
    expect(matchesRule(node(["risk"]), rules[0])).toBe(true);
    expect(matchesRule(node(["other"]), rules[0])).toBe(false);
  });

  it("re-colouring a tag replaces its rule (no stacking) and reads back via tagColor", () => {
    let rules = setTagColor(undefined, "risk", "#ff0000");
    rules = setTagColor(rules, "risk", "#00ff00");
    expect(rules).toHaveLength(1);
    expect(tagColor(rules, "risk")).toBe("#00ff00");
  });

  it("setTagColor with an empty colour clears the tag's rule but leaves others", () => {
    let rules = setTagColor(undefined, "risk", "#ff0000");
    rules = setTagColor(rules, "idea", "#0000ff");
    rules = setTagColor(rules, "risk", undefined);
    expect(tagColor(rules, "risk")).toBeUndefined();
    expect(tagColor(rules, "idea")).toBe("#0000ff");
  });

  it("does not disturb unrelated hand-built rules", () => {
    const manual: ConditionalRule = {
      id: "manual-1",
      kind: "tag",
      value: "risk",
      style: { border: "#000000" },
    };
    const rules = setTagColor([manual], "risk", "#ff0000");
    expect(rules).toHaveLength(2);
    expect(rules.find((r) => r.id === "manual-1")).toBe(manual);
  });

  it("tagColorMap returns every mapped tag → colour pair", () => {
    let rules = setTagColor(undefined, "risk", "#ff0000");
    rules = setTagColor(rules, "idea", "#0000ff");
    expect(tagColorMap(rules)).toEqual({ risk: "#ff0000", idea: "#0000ff" });
  });
});

describe("renaming and deleting a tag", () => {
  const rules = [
    ...setTagColor(undefined, "urgent", "#f00"),
    {
      id: "r",
      kind: "textContains" as const,
      value: "x",
      also: [{ kind: "tag" as const, value: "urgent" }],
      style: {},
    },
  ];
  const doc = {
    schemaVersion: 1 as const,
    id: "d",
    title: "D",
    root: { id: "r", topic: "R", tags: ["urgent"], children: [] },
    rules,
  };

  it("takes the colour and the rules along", () => {
    const { rules: after } = renameTag(doc, "urgent", "critical").doc;
    expect(tagColor(after, "critical")).toBe("#f00");
    expect(tagColor(after, "urgent")).toBeUndefined();
    expect(after?.find((r) => r.id === "r")?.also?.[0].value).toBe("critical");
  });

  it("keeps the colour of the tag it is merged into", () => {
    const both = { ...doc, rules: setTagColor(rules, "critical", "#00f") };
    const { rules: after } = renameTag(both, "urgent", "critical").doc;
    expect(after?.filter((r) => r.id === "tag-color:critical")).toHaveLength(1);
    expect(tagColor(after, "critical")).toBe("#00f");
  });

  it("drops a deleted tag's colour", () => {
    expect(tagColor(deleteTag(doc, "urgent").doc.rules, "urgent")).toBeUndefined();
  });
});
