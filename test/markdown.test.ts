import { describe, expect, it } from "vitest";
import { fromMarkdown, toMarkdown } from "../src/io/markdown";
import type { MapNode, MindMapDoc } from "../src/model/types";

const node = (id: string, topic: string, children: MapNode[] = []): MapNode => ({
  id,
  topic,
  children,
});

const sample: MindMapDoc = {
  schemaVersion: 1,
  id: "d",
  title: "Plan",
  root: node("r", "Plan", [
    node("a", "Strategy", [node("a1", "Grow EU"), node("a2", "Cut costs")]),
    node("b", "People"),
  ]),
};

// Compare topic-tree shape, ignoring ids (fromMarkdown mints fresh ones).
function shape(n: MapNode): { topic: string; children: unknown[] } {
  return { topic: n.topic, children: n.children.map(shape) };
}

describe("markdown io", () => {
  it("serialises to an H1 root + nested bullets", () => {
    expect(toMarkdown(sample)).toBe(
      ["# Plan", "- Strategy", "  - Grow EU", "  - Cut costs", "- People", ""].join("\n"),
    );
  });

  it("round-trips the topic tree", () => {
    expect(shape(fromMarkdown(toMarkdown(sample)).root)).toEqual(shape(sample.root));
  });

  it("bakes outline numbers into each topic when a numbers map is given", () => {
    const numbers = new Map([
      ["a", "1"],
      ["a1", "1.1"],
      ["a2", "1.2"],
      ["b", "2"],
    ]);
    expect(toMarkdown(sample, numbers)).toBe(
      ["# Plan", "- 1 Strategy", "  - 1.1 Grow EU", "  - 1.2 Cut costs", "- 2 People", ""].join(
        "\n",
      ),
    );
  });

  it("reads the H1 as the root title", () => {
    const doc = fromMarkdown("# My Map\n- one\n- two\n");
    expect(doc.title).toBe("My Map");
    expect(doc.root.children.map((c) => c.topic)).toEqual(["one", "two"]);
  });

  it("nests by indentation and tolerates tabs and *", () => {
    const doc = fromMarkdown("# Root\n* a\n\t* a1\n* b");
    expect(doc.root.children[0].children.map((c) => c.topic)).toEqual(["a1"]);
    expect(doc.root.children.map((c) => c.topic)).toEqual(["a", "b"]);
  });

  it("defaults the title when no heading is present", () => {
    const doc = fromMarkdown("- lonely");
    expect(doc.title).toBe("Untitled map");
    expect(doc.root.children.map((c) => c.topic)).toEqual(["lonely"]);
  });

  it("keeps the default title for an empty heading", () => {
    // "#   " matches the heading regex but yields an empty title — it must fall
    // back to the default rather than blanking the root.
    const doc = fromMarkdown("#   \n- x");
    expect(doc.title).toBe("Untitled map");
    expect(doc.root.children.map((c) => c.topic)).toEqual(["x"]);
  });

  it("builds hierarchy from multi-level headings, with bullets under the current heading", () => {
    // # root, ## sections, bullets nested below them (the real Markdown/Markmap shape).
    const doc = fromMarkdown("# Root\n## Branch A\n- Leaf 1\n- Leaf 2\n## Branch B\n### Deep\n- x");
    expect(doc.title).toBe("Root");
    expect(shape(doc.root)).toEqual({
      topic: "Root",
      children: [
        {
          topic: "Branch A",
          children: [
            { topic: "Leaf 1", children: [] },
            { topic: "Leaf 2", children: [] },
          ],
        },
        {
          topic: "Branch B",
          children: [{ topic: "Deep", children: [{ topic: "x", children: [] }] }],
        },
      ],
    });
  });

  it("attaches headings under the root when there is no H1", () => {
    const doc = fromMarkdown("## A\n## B\n- b1");
    expect(doc.title).toBe("Untitled map");
    expect(doc.root.children.map((c) => c.topic)).toEqual(["A", "B"]);
    expect(doc.root.children[1].children.map((c) => c.topic)).toEqual(["b1"]);
  });

  it("collapses newlines in a topic to a single space so the bullet line stays intact", () => {
    // A multi-line topic must not split into a broken bullet + an orphaned line that re-import drops.
    const multiline: MindMapDoc = {
      schemaVersion: 1,
      id: "d",
      title: "T",
      root: node("r", "Root\nwith break", [node("a", "Help\n\nPlease  now")]),
    };
    const md = toMarkdown(multiline);
    expect(md).toBe(["# Root with break", "- Help Please now", ""].join("\n"));
    // And it round-trips cleanly (no content lost on re-import).
    expect(shape(fromMarkdown(md).root)).toEqual({
      topic: "Root with break",
      children: [{ topic: "Help Please now", children: [] }],
    });
  });

  it("attaches an over-indented bullet (no shallower parent) to the root", () => {
    // A first bullet indented past level 1 has no parent on the stack; it should
    // anchor to the root rather than crash.
    const doc = fromMarkdown("# Root\n      - orphan");
    expect(doc.root.children.map((c) => c.topic)).toEqual(["orphan"]);
  });
});

describe("fromMarkdown headings of the other kind", () => {
  it("keeps a heading within a list item there, and goes on with the list after it", () => {
    const { root } = fromMarkdown(
      "# Setup\n\n1. Install\n\n   ### Windows\n\n   - run it\n\n   ### Mac\n   - drag it\n\n2. Configure\n",
    );
    expect(root.children.map((c) => c.topic)).toEqual(["Install", "Configure"]);
    expect(root.children[0].children).toMatchObject([
      { topic: "Windows", children: [{ topic: "run it" }] },
      { topic: "Mac", children: [{ topic: "drag it" }] },
    ]);
  });

  it("keeps a heading in a list item that is set in further, but not code", () => {
    const flat = (n: MapNode): string =>
      n.topic + (n.children.length ? `(${n.children.map(flat).join(",")})` : "");
    const read = (md: string) => flat(fromMarkdown(md).root);
    expect(read("# G\n\n1. In\n\n    ## Win\n\n    Text.\n\n    ## Mac\n\n2. Run\n")).toBe(
      "G(In(Win,Mac),Run)",
    );
    expect(read("# T\n- a\n  - b\n\n    ### H\n\n    - c\n- d\n")).toBe("T(a(b(H(c))),d)");
    expect(read("# T\n- a\n\t## H\n- b\n")).toBe("T(a(H),b)");
    expect(read("# T\n- a\n\n    Sec\n    ---\n    - x\n- b\n")).toBe("T(a(Sec(x)),b)");
    expect(read("# T\n- a\n\n      # code\n- b\n")).toBe("T(a,b)");
    expect(read("# T\n\n    ## code\n\n- b\n")).toBe("T(b)");
  });

  it("reads headings behind up to three spaces, and ones right under another heading", () => {
    const flat = (n: MapNode): string =>
      n.topic + (n.children.length ? `(${n.children.map(flat).join(",")})` : "");
    const read = (md: string) => flat(fromMarkdown(md).root);
    expect(read(" # Title\n\n  ## Sec\n - a\n   - b\n")).toBe("Title(Sec(a(b)))");
    expect(read("# T\n## A\n- x\n ## B\n- y\n")).toBe("T(A(x),B(y))");
    expect(read("# T\nA\n---\nB\n---\n- x\n")).toBe("T(A,B(x))");
    expect(read("# T\n---\n---\n- x\n")).toBe("T(x)");
  });

  it("reads an underlined heading and drops closing marks", () => {
    const { root } = fromMarkdown("Title\n=====\n\nSec\n---\n- a\n\n## H ##\n- C#\n");
    expect(root.topic).toBe("Title");
    expect(root.children.map((c) => c.topic)).toEqual(["Sec", "H"]);
    expect(root.children[0].children.map((c) => c.topic)).toEqual(["a"]);
    expect(root.children[1].children.map((c) => c.topic)).toEqual(["C#"]);
  });

  it("takes a line of dashes under a paragraph, a list or a blank line for a rule", () => {
    const { root } = fromMarkdown("# T\n\none\ntwo\n---\n\n- a\n---\n\n---\n- b\n");
    expect(root.children.map((c) => c.topic)).toEqual(["a", "b"]);
  });
});

describe("fromMarkdown comments", () => {
  const topics = (md: string) => fromMarkdown(md).root.children.map((n) => n.topic);

  it("leaves comments out, over several lines too", () => {
    expect(topics("# T\n<!--\n# old\n- hidden\n-->\n- a <!-- markmap: fold -->\n- b")).toEqual([
      "a",
      "b",
    ]);
    expect(topics("# T\n## S <!-- fold -->")).toEqual(["S"]);
    expect(topics("# T\n- a\n- <!-- hidden\n  - child -->\n- b").filter(Boolean)).toEqual([
      "a",
      "b",
    ]);
  });

  it("keeps one that is not closed, or stands in code", () => {
    expect(topics("- a <!-- b\n- c")).toEqual(["a <!-- b", "c"]);
    expect(topics("- use ``<!-- x -->`` here")).toEqual(["use ``<!-- x -->`` here"]);
    expect(topics("- `<!-- x -->`")).toEqual(["`<!-- x -->`"]);
  });

  it("leaves out only what one that begins inside a topic's paragraph closes", () => {
    const md =
      "- Write <!-- to start\n- Two\n\n```mermaid\nA --> B\n```\n- a <!-- x\n  y --> b\n<!-- p\n- q\n\n--><!--\n-->\n- c";
    expect(topics(md)).toEqual(["Write <!-- to start", "Two", "a  b", "c"]);
  });

  it.each([
    ["never close", "- <!--\n".repeat(40_000)],
    ["close on the same line", `- ${"a<!---->".repeat(100_000)}`],
    ["stand after a backtick", `- \`${"<!--".repeat(100_000)}-->`],
    ["run on from line to line", `- a ${"<!--\n-->".repeat(40_000)}`],
    ["close only after the paragraph", `${"a <!--\n".repeat(40_000)}\n-->`],
    ["are open many times over on one line", `- ${"<!--".repeat(100_000)}\n\n-->`],
  ])("is quick about a file full of comments that %s", (_, md) => {
    const start = performance.now();
    fromMarkdown(md);
    expect(performance.now() - start).toBeLessThan(1500); // these took 1.5 to 15 s
  });

  it("keeps a topic that looks like one through an export", () => {
    const doc = fromMarkdown("# T\n- x");
    doc.root.children[0].topic = "<!-- note -->";
    expect(topics(toMarkdown(doc))).toEqual(["<!-- note -->"]);
  });
});

describe("fromMarkdown list dialects", () => {
  it("keeps a number that is no list marker", () => {
    const { root } = fromMarkdown("# T\n24. december\n31. december\n\n1. One\n2. Two");
    expect(root.children.map((n) => n.topic)).toEqual([
      "24. december",
      "31. december",
      "One",
      "Two",
    ]);
  });

  const outline = (n: MapNode): unknown[] => [n.topic, ...n.children.map(outline)];

  it("nests by relative indent, so 3- and 4-space lists keep their depth", () => {
    expect(outline(fromMarkdown("# R\n- a\n    - b\n        - c\n- d").root)).toEqual([
      "R",
      ["a", ["b", ["c"]]],
      ["d"],
    ]);
    expect(outline(fromMarkdown("# R\n1. a\n   - b\n2. c").root)).toEqual([
      "R",
      ["a", ["b"]],
      ["c"],
    ]);
  });

  it("reads ordered and + bullets, and ignores fenced code", () => {
    const md = "# R\n1. one\n2) two\n+ three\n```sh\n# not a heading\n- not a bullet\n```\n- four";
    expect(outline(fromMarkdown(md).root)).toEqual(["R", ["one"], ["two"], ["three"], ["four"]]);
  });

  it("closes a fence only on a bare fence of the same kind, at least as long", () => {
    const md = "# R\n````\n```\n# code\n```\n~~~\n````\n- a\n~~~js\n```\n- code\n~~~\n- b";
    expect(outline(fromMarkdown(md).root)).toEqual(["R", ["a"], ["b"]]);
  });

  it("doesn't take inline code in triple backticks for a fence", () => {
    expect(outline(fromMarkdown("# R\n```npm install```\n- a").root)).toContainEqual(["a"]);
  });
});

describe("fromMarkdown code in a list item", () => {
  it("skips a fence that opens right after the list marker", () => {
    const { root } = fromMarkdown(
      "# R\n- a\n- ```js\n  # not a heading\n  - not a bullet\n  ```\n- b",
    );
    expect(root.children.map((c) => c.topic)).toEqual(["a", "b"]);
  });
});

describe("a topic that starts like a code fence", () => {
  it("doesn't swallow the topics after it", () => {
    const { root } = fromMarkdown("# T\n- ~~~ wavy\n- next\n  - ```\n- last\n");
    expect(root.children.map((c) => c.topic)).toEqual(["~~~ wavy", "next", "last"]);
    expect(root.children[1].children.map((c) => c.topic)).toEqual(["```"]);
  });

  it("is still a code block when it closes within the item", () => {
    const { root } = fromMarkdown("# T\n- ```js\n  # not a heading\n\n  ```\n- next\n");
    expect(root.children.map((c) => c.topic)).toEqual(["next"]);
  });
});

describe("fromMarkdown with other line endings", () => {
  it("reads a file with carriage returns only, and a bullet with a Unicode separator in it", () => {
    const { root } = fromMarkdown("# Plan\r- One\u2029more\r- Two");
    expect([root.topic, ...root.children.map((c) => c.topic)]).toEqual(["Plan", "One more", "Two"]);
  });
});

describe("a topic of dashes or stars alone", () => {
  it.each(["---", "***", "_ _ _", "-"])(
    "%s survives a round trip with what is below it",
    (topic) => {
      const root = node("r", "R", [node("a", "A"), node("b", topic, [node("c", "child")])]);
      const back = fromMarkdown(toMarkdown({ schemaVersion: 1, id: "d", title: "R", root })).root;
      expect(shape(back)).toEqual(shape(root));
    },
  );
});

describe("a bullet broken over several lines", () => {
  const topics = (md: string) => fromMarkdown(md).root.children.map((c) => c.topic);

  it("doesn't take in an empty bullet", () => {
    expect(topics("- a\n-\n- b")).toEqual(["a", "", "b"]);
    expect(topics("1. a\n2.\n3. c")).toEqual(["a", "", "c"]);
  });

  it("is one topic", () => {
    expect(topics("- first line that\n  goes on\n  here\n- second")).toEqual([
      "first line that goes on here",
      "second",
    ]);
  });

  it("ends at a blank line, a rule, a heading, a table or a fence", () => {
    for (const rest of ["\ntext", "---\ntext", "## H\ntext", "| a | b |", "```\nx\n```\ntext"])
      expect(topics(`# T\n- a\n${rest}`)[0]).toBe("a");
  });
});

it("reads nested bullets that open a code block which never closes without going over them again", () => {
  const nested = Array.from({ length: 1000 }, (_, i) => `${" ".repeat(i)}- \`\`\`a`).join("\n");
  const start = performance.now();
  const doc = fromMarkdown(`# r\n${nested}${"\n".repeat(200_000)}- z\n`);
  expect(performance.now() - start).toBeLessThan(1500); // took 7 s
  expect(doc.root.children.map((n) => n.topic)).toEqual(["```a", "z"]);
});

describe("a code block left open inside a list item", () => {
  const top = (md: string) => fromMarkdown(md).root.children.map((n) => n.topic);

  it("ends with that item, so the topics after it stay", () => {
    expect(top("# r\n- a\n  ```js\n  x\n- b\n- c")).toEqual(["a", "b", "c"]);
    expect(top("# r\n- a\n  ```\n  x\n# H\n- c").slice(0, 2)).toEqual(["a", "H"]);
    expect(top("# r\n- <!-- c --> ```js\n  - code\n  ```\n- b\n- c").slice(-2)).toEqual(["b", "c"]);
  });

  it("is still one when it closes, and one that isn't indented goes on to the end", () => {
    expect(top("# r\n- a\n  ```\n  - x\nless\n  ```\n- b")).toEqual(["a", "b"]);
    expect(top("# r\n- a\n```\n- b\n- c")).toEqual(["a"]);
  });

  it("reads a very long line of dashes at once", () => {
    const start = performance.now();
    top(`- \\${"-".repeat(100_000)}x`);
    expect(performance.now() - start).toBeLessThan(1000); // took 7 s
  });
});
