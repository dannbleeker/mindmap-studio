import { describe, expect, it } from "vitest";
import { parseMdShorthand, parseOutline } from "../src/io/pasteOutline";
import type { MapNode } from "../src/model/types";

// Compare structure (topic + children) without caring about generated ids.
type Shape = { topic: string; children: Shape[] };
const shape = (nodes: MapNode[]): Shape[] =>
  nodes.map((n) => ({ topic: n.topic, children: shape(n.children) }));
const leaf = (topic: string): Shape => ({ topic, children: [] });

describe("parseOutline", () => {
  it("keeps a heading in a list item there, and goes on with the list after it", () => {
    const flat = (n: MapNode): string =>
      n.topic + (n.children.length ? `(${n.children.map(flat).join(",")})` : "");
    const read = (text: string) => parseOutline(text).map(flat).join(",");
    expect(read("# T\n1. In\n\n    ### Win\n\n    - run\n\n2. Next\n")).toBe(
      "T(In(Win(run)),Next)",
    );
    expect(read("# T\n- a\n  ## B\n  ### C\n  - x\n- z\n")).toBe("T(a(B,C(x)),z)");
  });

  it("nests an indented bullet list (mixed -/* markers)", () => {
    expect(shape(parseOutline("- A\n  - B\n  * C\n- D"))).toEqual([
      { topic: "A", children: [leaf("B"), leaf("C")] },
      leaf("D"),
    ]);
  });

  it("leaves out the closing marks of a heading", () => {
    const [top] = parseOutline("# Top ##\n## C# ##\n- a #");
    expect([top.topic, top.children[0].topic, top.children[0].children[0].topic]).toEqual([
      "Top",
      "C#",
      "a #",
    ]);
  });

  it("uses heading levels for depth", () => {
    expect(shape(parseOutline("# A\n## B\n## C\n### D"))).toEqual([
      { topic: "A", children: [leaf("B"), { topic: "C", children: [leaf("D")] }] },
    ]);
  });

  it("strips numbered markers and treats tabs as indentation", () => {
    expect(shape(parseOutline("1. A\n\t2. B\n3. C"))).toEqual([
      { topic: "A", children: [leaf("B")] },
      leaf("C"),
    ]);
  });

  it("keeps a number that is no list marker", () => {
    const topics = (text: string) => parseOutline(text).map((n) => n.topic);
    expect(topics("24. december: Juleaften\n31. december: Nytår")).toEqual([
      "24. december: Juleaften",
      "31. december: Nytår",
    ]);
    expect(topics("1. One\n2. Two\n3) Three")).toEqual(["One", "Two", "Three"]);
    expect(topics("1. A\n2. B\n4. D\n5. E")).toEqual(["A", "B", "D", "E"]); // one was taken out
    expect(topics("1. A\n2. B\n2. C\n3. D")).toEqual(["A", "B", "C", "D"]);
    expect(topics("1. One\n1. Two\n1. Three")).toEqual(["One", "Two", "Three"]);
  });

  it("nests bullets under the nearest heading and ignores blank lines", () => {
    expect(shape(parseOutline("# Root\n\n- one\n- two\n  - sub\n"))).toEqual([
      { topic: "Root", children: [leaf("one"), { topic: "two", children: [leaf("sub")] }] },
    ]);
  });

  it("handles plain indented lines (no markers) and empty input", () => {
    expect(shape(parseOutline("A\n  B\n  C"))).toEqual([
      { topic: "A", children: [leaf("B"), leaf("C")] },
    ]);
    expect(parseOutline("   \n\n")).toEqual([]);
  });

  it("generates unique ids", () => {
    const collectIds = (ns: MapNode[]): string[] =>
      ns.flatMap((n) => [n.id, ...collectIds(n.children)]);
    const ids = collectIds(parseOutline("- A\n  - B\n- C"));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("applies markdown shorthand: checkbox → task, whole-line link → hyperlink, emphasis stripped", () => {
    const nodes = parseOutline(
      "- [ ] Todo item\n- [x] Done item\n- [Docs](https://x.test/d)\n- **Bold** and `code`",
    );
    expect(nodes.map((n) => n.topic)).toEqual(["Todo item", "Done item", "Docs", "Bold and code"]);
    expect(nodes[0].task?.progress).toBe(0);
    expect(nodes[1].task?.progress).toBe(1);
    expect(nodes[2].hyperlink).toBe("https://x.test/d");
    expect(nodes[2].task).toBeUndefined();
  });
});

describe("parseMdShorthand", () => {
  it("parses tasks, links, and emphasis; rejects unsafe link schemes", () => {
    expect(parseMdShorthand("[x] Ship it")).toEqual({
      topic: "Ship it",
      task: { progress: 1 },
      hyperlink: undefined,
    });
    expect(parseMdShorthand("[Site](https://x.test)")).toMatchObject({
      topic: "Site",
      hyperlink: "https://x.test",
    });
    // A javascript: URL is not a recognised safe scheme → left as literal topic text, no hyperlink.
    expect(parseMdShorthand("[x](javascript:alert(1))")).toMatchObject({ hyperlink: undefined });
    expect(parseMdShorthand("plain topic")).toEqual({
      topic: "plain topic",
      task: undefined,
      hyperlink: undefined,
    });
  });
});

describe("parseMdShorthand asterisks", () => {
  it("drops emphasis markers but not multiplication signs", () => {
    expect(parseMdShorthand("an *important* one").topic).toBe("an important one");
    expect(parseMdShorthand("2 * 3 * 4").topic).toBe("2 * 3 * 4");
  });
});

describe("parseOutline with other line endings", () => {
  it("splits at a lone carriage return, and keeps a line with a Unicode separator in it", () => {
    expect(shape(parseOutline("- One\r  - Two\r- Three"))).toEqual([
      { topic: "One", children: [leaf("Two")] },
      leaf("Three"),
    ]);
    expect(shape(parseOutline("- One\u2028more\n- Two"))).toEqual([leaf("One more"), leaf("Two")]);
  });
});

describe("parseMdShorthand: signs that aren't emphasis", () => {
  it.each(["MY__VAR__NAME", "https://x.y/a__b__c", "2 ** 3 ** 4"])("leaves %s alone", (text) => {
    expect(parseMdShorthand(text).topic).toBe(text);
  });
  it("takes a code span as it is, and still reads emphasis beside it", () => {
    expect(parseMdShorthand("`__init__.py` is **bold** and __too__").topic).toBe(
      "__init__.py is bold and too",
    );
    expect(parseMdShorthand("`**kw**`").topic).toBe("**kw**");
  });
});

describe("parseMdShorthand: emphasis around code", () => {
  it.each([
    ["**`npm run`** starts it", "npm run starts it"],
    ["**Use `x` now**: y", "Use x now: y"],
    ["*see `a`* and `**b**`", "see a and **b**"],
  ])("reads %s", (text, topic) => {
    expect(parseMdShorthand(text).topic).toBe(topic);
  });
});

describe("parseOutline: lines that aren't topics", () => {
  const topics = (text: string) => parseOutline(text).map((n) => n.topic);

  it("skips empty bullets, empty checkboxes and horizontal rules", () => {
    expect(topics("- one\n- \n- [ ]\n[x]\n---\n* * *\n- two")).toEqual(["one", "two"]);
  });

  it("skips the line under the head of a table", () => {
    const table = "| Plan | Price |\n| --- | :-: |\n| Basic | 10 |\na | b\n--|--";
    expect(parseOutline(table).map((n) => n.topic)).toEqual([
      "| Plan | Price |",
      "| Basic | 10 |",
      "a | b",
    ]);
  });

  it("skips the line under a heading", () => {
    expect(topics("Plan\n=====\n- one")).toEqual(["Plan", "one"]);
  });

  it("drops italics inside bold", () => {
    expect(topics("**Step *one* now**\n***both***\n2 * 3 * 4")).toEqual([
      "Step one now",
      "both",
      "2 * 3 * 4",
    ]);
  });
});

describe("stars that are not emphasis", () => {
  it("keeps the ones in a product, a file pattern and code", () => {
    for (const text of ["2*3*4", "30*40*50 cm", "file_*.txt and *.md", "f(*args, **kwargs)"])
      expect(parseMdShorthand(text).topic).toBe(text);
    expect(parseMdShorthand("(*really*) **so**").topic).toBe("(really) so");
  });
});
