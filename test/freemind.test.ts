import { describe, expect, it } from "vitest";
import { fromFreemind, toFreemind } from "../src/io/freemind";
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
        topic: "Alpha & <co>",
        hyperlink: "https://example.com",
        children: [{ id: "a1", topic: "Has note", note: "line one\nline two", children: [] }],
      },
      { id: "b", topic: 'Beta "quoted"', collapsed: true, children: [] },
    ],
  },
};

const topics = (n: MapNode): unknown => [n.topic, ...n.children.map(topics)];

describe("FreeMind .mm round-trip", () => {
  it("preserves the topic tree (including XML-special characters)", () => {
    const back = fromFreemind(toFreemind(doc));
    expect(topics(back.root)).toEqual(topics(doc.root));
  });

  it("preserves hyperlink, collapsed, and notes", () => {
    const back = fromFreemind(toFreemind(doc));
    const alpha = back.root.children[0];
    const beta = back.root.children[1];
    expect(alpha.hyperlink).toBe("https://example.com");
    expect(alpha.children[0].note).toBe("line one\nline two");
    expect(beta.collapsed).toBe(true);
  });

  it("drops a dangerous-scheme link on export and import", () => {
    const evil: MindMapDoc = {
      ...doc,
      root: {
        id: "r",
        topic: "R",
        children: [{ id: "x", topic: "x", hyperlink: "javascript:alert(1)", children: [] }],
      },
    };
    expect(toFreemind(evil)).not.toContain("javascript:");
    const raw = `<map version="1.0.1"><node TEXT="R"><node TEXT="x" LINK="javascript:alert(1)"/></node></map>`;
    expect(fromFreemind(raw).root.children[0].hyperlink).toBeUndefined();
  });

  it("parses a hand-written FreeMind file with a NOTE", () => {
    const raw = `<map version="1.0.1">
  <node TEXT="Plan">
    <node TEXT="Phase 1" FOLDED="true">
      <richcontent TYPE="NOTE"><html><head></head><body><p>Do the thing</p></body></html></richcontent>
    </node>
  </node>
</map>`;
    const out = fromFreemind(raw);
    expect(out.root.topic).toBe("Plan");
    expect(out.root.children[0].topic).toBe("Phase 1");
    expect(out.root.children[0].collapsed).toBe(true);
    expect(out.root.children[0].note).toBe("Do the thing");
  });

  it("rejects non-FreeMind input", () => {
    expect(() => fromFreemind("<html></html>")).toThrow();
  });
});

describe("FreeMind text fidelity", () => {
  it("decodes the numeric references FreeMind writes for non-ASCII text", () => {
    expect(fromFreemind('<map><node TEXT="K&#xf8;b &#xe6;g"/></map>').root.topic).toBe("Køb æg");
  });

  it("reads a formatted topic, which has rich content instead of TEXT", () => {
    const doc = fromFreemind(
      '<map><node TEXT="R"><node><richcontent TYPE="NODE"><html><head><style>p{}</style></head><body><p>Long <b>formatted</b> topic</p></body></html></richcontent></node></node></map>',
    );
    expect(doc.root.children[0].topic).toBe("Long formatted topic");
  });

  it("reads the HTML that FreeMind 0.8 kept in TEXT, closed or not", () => {
    const topic = (html: string) =>
      fromFreemind(`<map><node TEXT="${html.replace(/</g, "&lt;")}"/></map>`).root.topic;
    expect(topic("<html><body><p>Hi <b>you</b></p></body></html>")).toBe("Hi you");
    expect(topic("<html><b>Hello</b> world")).toBe("Hello world");
  });

  it("keeps a note's inline formatting in reading order and its numbers as typed", () => {
    const doc = fromFreemind(
      '<map><node TEXT="R"><richcontent TYPE="NOTE"><html><body>\n  <p>007</p>\n  <p>one <b>two</b> three</p></body></html></richcontent></node></map>',
    );
    expect(doc.root.note).toBe("007\none two three");
  });
});

describe("fromFreemind: links between topics", () => {
  it("points them at the imported topics, and drops one that leads nowhere", () => {
    const got = fromFreemind(
      '<map><node ID="ID_1" TEXT="R"><node ID="ID_2" TEXT="A" LINK="#ID_3"/><node ID="ID_3" TEXT="B" LINK="#ID_9"/></node></map>',
    );
    const [a, b] = got.root.children;
    expect(a.hyperlink).toBe(`#node=${b.id}`);
    expect(b.hyperlink).toBeUndefined();
  });
});

describe("freemind: links between topics", () => {
  it("survive an export and import", () => {
    const linked: MindMapDoc = {
      schemaVersion: 1,
      id: "l",
      title: "R",
      root: {
        id: "r",
        topic: "R",
        children: [
          { id: "a", topic: "A", hyperlink: "#node=b", children: [] },
          { id: "b", topic: "B", hyperlink: "#map=other", children: [] },
        ],
      },
    };
    const [a, b] = fromFreemind(toFreemind(linked)).root.children;
    expect(a.hyperlink).toBe(`#node=${b.id}`);
    expect(b.hyperlink).toBe("#map=other");
  });
});

describe("Freeplane's own rich content", () => {
  it("keeps the lines of a Markdown note, and puts a topic's details before it", () => {
    const { root } = fromFreemind(
      '<map version="freeplane 1.11.5"><node TEXT="Budget"><richcontent TYPE="DETAILS"><html><body><p>Approved</p></body></html></richcontent><richcontent TYPE="NOTE" CONTENT-TYPE="plain/markdown"><text>- one\n- two\n\npara &amp; x</text></richcontent></node></map>',
    );
    expect(root.note).toBe("Approved\n\n- one\n- two\n\npara & x");
  });
});

describe("code in a note", () => {
  it("keeps its indentation there and back", () => {
    const note = "```\nif (a) {\n    go();  // now\n}\n```\n\nlast";
    const root = { id: "r", topic: "R", note, children: [] };
    const doc: MindMapDoc = { schemaVersion: 1, id: "d", title: "R", root };
    expect(fromFreemind(toFreemind(doc)).root.note).toBe(note);
  });
});

it("gives a Freeplane clone what its original says", () => {
  const { root } = fromFreemind(
    '<map><node TEXT="R"><node TEXT="Costs" ID="ID_2" LINK="https://example.com"><node TEXT="Rent" ID="ID_3"/></node><node TEXT="Q1" ID="ID_4"><node TREE_ID="ID_2"><node TREE_ID="ID_3"/></node><node CONTENT_ID="ID_2"/></node></node></map>',
  );
  expect(topics(root)).toEqual(["R", ["Costs", ["Rent"]], ["Q1", ["Costs", ["Rent"]], ["Costs"]]]);
  expect(root.children[1].children[0].hyperlink).toBe("https://example.com");
});

it("reads an emoji written in two halves, as FreeMind does", () => {
  const xml =
    '<map><node TEXT="Hi &#xd83d;&#xde00; K&#xf8;b &#55357;&#56832;"><richcontent TYPE="NOTE"><html><body><p>A&#xD83D;&#xDE00;</p></body></html></richcontent></node></map>';
  const { root } = fromFreemind(xml);
  expect(root.topic).toBe("Hi 😀 Køb 😀");
  expect(root.note).toBe("A😀");
});
