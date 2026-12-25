import { describe, expect, it } from "vitest";
import { duplicateOf, withTitle } from "../src/model/duplicate";
import type { MindMapDoc } from "../src/model/types";

const doc = (topic: string): MindMapDoc => ({
  schemaVersion: 1,
  id: "d",
  title: "Map",
  root: { id: "r", topic, topicRich: "<b>x</b>", children: [] },
});

describe("a map under another title", () => {
  it("takes the central topic along when that is the title", () => {
    const copy = duplicateOf(doc("Map"));
    expect(copy.id).not.toBe("d");
    expect(copy.title).toBe("Map (copy)");
    expect(copy.root).toMatchObject({ topic: "Map (copy)", topicRich: undefined });
  });

  it("keeps a central topic of its own, formatting included", () => {
    expect(duplicateOf(doc("Our plan")).root).toEqual(doc("Our plan").root);
    expect(withTitle(doc("Our plan"), "New").root).toEqual(doc("Our plan").root);
  });
});
