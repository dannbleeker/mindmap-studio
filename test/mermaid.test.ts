import { describe, expect, it } from "vitest";
import { fromMermaid, toMermaid } from "../src/io/mermaid";
import type { MapNode, MindMapDoc } from "../src/model/types";

const doc: MindMapDoc = {
  schemaVersion: 1,
  id: "d1",
  title: "Root",
  root: {
    id: "r",
    topic: "Root",
    children: [
      {
        id: "a",
        topic: "Branch (A)",
        children: [
          { id: "a1", topic: "Leaf 1", children: [] },
          { id: "a2", topic: "Leaf 2", children: [] },
        ],
      },
      { id: "b", topic: "Branch B", children: [] },
    ],
  },
};

const topics = (n: MapNode): unknown => [n.topic, ...n.children.map(topics)];

describe("fromMermaid empty topics", () => {
  it("keeps an empty root and an empty child as nodes instead of shifting the tree", () => {
    const doc = fromMermaid('mindmap\n  root((""))\n    [""]\n      ["leaf"]\n    ["B"]\n');
    expect(doc.root.topic).toBe("");
    expect(doc.root.children.map((c) => c.topic)).toEqual(["", "B"]);
    expect(doc.root.children[0].children.map((c) => c.topic)).toEqual(["leaf"]);
  });
});

describe("fromMermaid decorators", () => {
  it("reads a label with very many comment marks at once", () => {
    const start = performance.now();
    fromMermaid(`mindmap\n  a b["\`${" %%".repeat(100_000)}\nend\`"]`);
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it("reads ids in any script, and leaves out comments and the end of a code block", () => {
    const text =
      '```mermaid\nmindmap\n  root((Plan)) %% main\n    øl[Øl og mad]\n    n.1["50 %% off"]\n    q[Foo] %% see [1]\n    Foo (bar)\n```\nAfter';
    const { root } = fromMermaid(text);
    expect([root.topic, ...root.children.map((c) => c.topic)]).toEqual([
      "Plan",
      "Øl og mad",
      "50 %% off",
      "Foo",
      "Foo (bar)",
    ]);
  });

  it("ignores ::icon(…) / :::class lines instead of importing them as topics", () => {
    const doc = fromMermaid(
      "mindmap\n  root((R))\n    A\n    ::icon(fa fa-book)\n    B\n    :::urgent\n",
    );
    expect(doc.root.children.map((c) => c.topic)).toEqual(["A", "B"]);
  });
});

describe("Mermaid mindmap round-trip", () => {
  it("starts with the mindmap header and a circle root", () => {
    const out = toMermaid(doc);
    expect(out.startsWith("mindmap\n")).toBe(true);
    expect(out).toContain('root(("Root"))');
  });

  it("never writes an empty label, which Mermaid refuses", () => {
    const empty = {
      ...doc,
      root: { ...doc.root, topic: "", children: [{ id: "e", topic: "", children: [] }] },
    };
    const out = toMermaid(empty);
    expect(out).toContain('root((" "))');
    expect(out).toContain('[" "]');
  });

  it("preserves the topic tree, including parens in a topic", () => {
    const back = fromMermaid(toMermaid(doc));
    expect(topics(back.root)).toEqual(topics(doc.root));
  });

  it("round-trips topics containing double-quotes and brackets (entity-escaped, not backslash)", () => {
    // The exporter quotes node text and encodes embedded `"` as &quot; (the form Mermaid renders as
    // a literal quote); the importer decodes it. Brackets survive because the node text is quoted.
    // This pins the deliberate choice: backslash escaping would NOT round-trip through Mermaid.
    const tricky: MindMapDoc = {
      schemaVersion: 1,
      id: "q",
      title: "T",
      root: {
        id: "r",
        topic: "Root",
        children: [{ id: "n", topic: 'Say "Hi" [done]', children: [] }],
      },
    };
    const out = toMermaid(tricky);
    expect(out).toContain("&quot;"); // entity-escaped, not a raw or backslashed quote
    expect(out).not.toContain('\\"');
    expect(topics(fromMermaid(out).root)).toEqual(topics(tricky.root)); // exact round-trip
  });

  it("parses a hand-written mindmap with mixed shapes and indentation", () => {
    const text = `mindmap
  root((Central))
    [First]
      Grandchild
    Second`;
    const out = fromMermaid(text);
    expect(out.root.topic).toBe("Central");
    expect(out.root.children.map((c) => c.topic)).toEqual(["First", "Second"]);
    expect(out.root.children[0].children[0].topic).toBe("Grandchild");
  });

  it("treats a deeper sibling indentation correctly (no false nesting)", () => {
    const text = `mindmap
  Root
    A
    B`;
    const out = fromMermaid(text);
    expect(out.root.children.map((c) => c.topic)).toEqual(["A", "B"]);
  });

  it("rejects input with no nodes", () => {
    expect(() => fromMermaid("mindmap\n")).toThrow();
  });
});

describe("mermaid — entities and shapes", () => {
  it("round-trips a topic that contains an entity", () => {
    const topic = 'A &quot; b & "c" &amp; d';
    const doc: MindMapDoc = {
      schemaVersion: 1,
      id: "d",
      title: topic,
      root: { id: "r", topic, children: [] },
    };
    expect(fromMermaid(toMermaid(doc)).root.topic).toBe(topic);
  });

  it("unwraps the bang and cloud shapes", () => {
    const doc = fromMermaid("mindmap\n  root\n    a))bang((\n    b)cloud(\n");
    expect(doc.root.children.map((c) => c.topic)).toEqual(["bang", "cloud"]);
  });
});

describe("Mermaid's own label syntax", () => {
  it("reads line breaks and Markdown strings that span lines as one topic", () => {
    const { root } = fromMermaid(
      'mindmap\n    id1["`**Root** with\na second line`"]\n      id2["`The *dog* in 2 * 3`"]\n      One<br/>Two\n        Below',
    );
    expect(root.topic).toBe("Root with\na second line");
    expect(root.children.map((n) => n.topic)).toEqual(["The dog in 2 * 3", "One\nTwo"]);
    expect(root.children[1].children[0].topic).toBe("Below");
  });

  it("keeps topics with code in them apart, and as they are", () => {
    const topic = (id: string, text: string) => ({ id, topic: text, children: [] });
    const texts = ["`npm test` first", "Budget", "`a` or `b`", "`code`", "#quot; &#35; #35;"];
    const doc = {
      schemaVersion: 1 as const,
      id: "m",
      title: "Release",
      root: { ...topic("r", "Release"), children: texts.map((text, i) => topic(`t${i}`, text)) },
    };
    expect(fromMermaid(toMermaid(doc)).root.children.map((c) => c.topic)).toEqual(texts);
    // The same from before the backtick was escaped.
    const old = fromMermaid('mindmap\n  r\n    ["`npm test` first"]\n    ["B"]\n    ["run `x`"]\n');
    expect(old.root.children.map((c) => c.topic)).toEqual(["`npm test` first", "B", "run `x`"]);
  });

  it("reads Mermaid's entity codes, and skips the settings above the map", () => {
    const { root } = fromMermaid(
      '---\nconfig:\n  mindmap:\n    padding: 10\n---\nmindmap\n  root((Plan))\n    ["#quot;Hi#quot; #9829;"]\n',
    );
    expect(root.topic).toBe("Plan");
    expect(root.children.map((c) => c.topic)).toEqual(['"Hi" ♥']);
  });

  it("keeps angle brackets, and reads them from other makers' files", () => {
    const topics = ["a <br> b", "&lt;p&gt;", "x < 5 && y > 3"];
    const children = topics.map((topic, i) => ({ id: `n${i}`, topic, children: [] }));
    const doc = {
      schemaVersion: 1 as const,
      id: "d",
      title: "R",
      root: { id: "r", topic: "R", children },
    };
    expect(fromMermaid(toMermaid(doc)).root.children.map((c) => c.topic)).toEqual(topics);
    const { root } = fromMermaid('mindmap\n  A["x &lt; 5<br>y"]');
    expect(root.topic).toBe("x < 5\ny");
  });

  it("leaves a string that never ends as it is", () => {
    const { root } = fromMermaid('mindmap\n  a["`open\n    b');
    expect(root.children.map((n) => n.topic)).toEqual(["b"]);
  });
});

it("refuses other diagrams, but not topics that are called like one", () => {
  const other = "```mermaid\n---\ntitle: x\n---\n%% c\nflowchart TD\n  A[Start] --> B{OK?}\n```";
  expect(() => fromMermaid(other)).toThrow();
  for (const text of [
    "%%{init: {\n  'theme': 'base'\n}}%%\nflowchart LR\n  A --> B",
    "graph LR; A-->B",
    "gitGraph LR:\n  commit",
    "sequenceDiagram %% x\n  A->>B: hi",
  ])
    expect(() => fromMermaid(text), text).toThrow();
  expect(() => fromMermaid("sequenceDiagram\n  A->>B: hi")).toThrow();
  expect(fromMermaid("Plan\n  timeline\n  gantt").root.children).toHaveLength(2);
  expect(fromMermaid("mindmap\n  gantt").root.topic).toBe("gantt");
});
