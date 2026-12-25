import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildDocx } from "../src/io/docx";
import { toFreemind } from "../src/io/freemind";
import { buildInteractiveHtml } from "../src/io/interactiveHtml";
import { toMarkdown } from "../src/io/markdown";
import { toMermaid } from "../src/io/mermaid";
import { toOpml } from "../src/io/opml";
import { singleTree } from "../src/io/singleTree";
import { mapToTsv } from "../src/io/tableExport";
import type { MindMapDoc } from "../src/model/types";

const doc: MindMapDoc = {
  schemaVersion: 1,
  id: "d",
  title: "R",
  root: { id: "r", topic: "R", children: [{ id: "a", topic: "A", children: [] }] },
  floatingTopics: [{ id: "f", topic: "Loose end", children: [] }],
};

describe("floating topics in formats with one tree", () => {
  it.each<[string, (d: MindMapDoc) => string]>([
    ["Markdown", (d) => toMarkdown(d)],
    ["OPML", toOpml],
    ["FreeMind", toFreemind],
    ["Mermaid", toMermaid],
    ["a table", mapToTsv],
    ["interactive HTML", (d) => buildInteractiveHtml(d)],
    ["Word", (d) => strFromU8(unzipSync(buildDocx(d))["word/document.xml"])],
  ])("are under a branch of their own in %s", (_, write) => {
    expect(write(doc)).toMatch(/Floating topics[\s\S]*Loose end/);
    expect(write({ ...doc, floatingTopics: [] })).not.toContain("Floating topics");
  });

  it("leaves the map itself as it was", () => {
    expect(singleTree(doc).children).toHaveLength(2);
    expect(doc.root.children).toHaveLength(1);
  });
});
