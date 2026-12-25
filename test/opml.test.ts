import { describe, expect, it } from "vitest";
import { fromOpml, toOpml } from "../src/io/opml";
import type { MapNode, MindMapDoc } from "../src/model/types";

const doc: MindMapDoc = {
  schemaVersion: 1,
  id: "d",
  title: "Plan",
  root: {
    id: "r",
    topic: "Plan",
    children: [
      {
        id: "a",
        topic: "Strategy",
        note: "the why",
        children: [{ id: "a1", topic: "Grow EU", children: [] }],
      },
      { id: "b", topic: "Ops & metrics", children: [] },
    ],
  },
};

// Compare tree shape ignoring ids (which are regenerated on import).
function shape(node: MapNode): unknown {
  return { topic: node.topic, note: node.note, children: node.children.map(shape) };
}

describe("opml I/O", () => {
  it("exports nested <outline> elements with a title", () => {
    const opml = toOpml(doc);
    expect(opml).toContain('<opml version="2.0">');
    expect(opml).toContain("<title>Plan</title>");
    expect(opml).toContain('<outline text="Strategy" _note="the why">');
    expect(opml).toContain('<outline text="Grow EU" />');
    expect(opml).toContain('text="Ops &amp; metrics"'); // XML-escaped
  });

  it("round-trips topics, notes, and structure", () => {
    expect(shape(fromOpml(toOpml(doc)).root)).toEqual(shape(doc.root));
  });

  it("wraps multiple top-level outlines under a title root", () => {
    const opml = `<?xml version="1.0"?><opml version="2.0"><head><title>Two Tops</title></head>
      <body><outline text="One"/><outline text="Two"/></body></opml>`;
    const result = fromOpml(opml);
    expect(result.root.topic).toBe("Two Tops");
    expect(result.root.children.map((c) => c.topic)).toEqual(["One", "Two"]);
  });

  it("names a file without a title after its only top topic", () => {
    const result = fromOpml('<opml version="2.0"><body><outline text="Trip"/></body></opml>');
    expect(result.title).toBe("Trip");
  });

  it("rejects non-OPML input", () => {
    expect(() => fromOpml("<html><body>nope</body></html>")).toThrow(/Not an OPML/);
  });

  it("handles a missing head title, the @_title attribute, and attribute-less outlines", () => {
    // No <head>; the single top-level outline names itself with `title=` rather
    // than `text=`, and its child has neither attribute.
    const opml = `<?xml version="1.0"?><opml version="2.0"><body>
      <outline title="From title attr"><outline/></outline></body></opml>`;
    const result = fromOpml(opml);
    expect(result.root.topic).toBe("From title attr"); // @_title fallback
    expect(result.root.children.map((c) => c.topic)).toEqual([""]); // neither attr → empty
  });
});

describe("OPML text fidelity", () => {
  it("decodes numeric references and keeps numeric-looking titles as typed", () => {
    const doc = fromOpml(
      '<opml><head><title>1.50</title></head><body><outline text="K&#xf8;b &#230;g &amp;lt;"/><outline text="007"/></body></opml>',
    );
    expect(doc.title).toBe("1.50");
    expect(doc.root.children.map((c) => c.topic)).toEqual(["Køb æg &lt;", "007"]);
  });

  it("writes line breaks as references, so other readers keep them", () => {
    const doc = { ...fromOpml('<opml><body><outline text="x"/></body></opml>') };
    doc.root = { ...doc.root, topic: "a\nb", note: "l1\nl2" };
    const xml = toOpml(doc);
    expect(xml).toContain('text="a&#10;b" _note="l1&#10;l2"');
    expect(fromOpml(xml).root).toMatchObject({ topic: "a\nb", note: "l1\nl2" });
  });
});

describe("OPML titles", () => {
  it("reads one that carries an attribute", () => {
    const doc = fromOpml(
      '<opml><head><title lang="en">My list</title></head><body><outline text="a"/></body></opml>',
    );
    expect(doc.title).toBe("My list");
  });

  it("does without an empty one that carries an attribute", () => {
    const doc = fromOpml(
      '<opml><head><title lang="en"/></head><body><outline text="a"/><outline text="b"/></body></opml>',
    );
    expect(doc.title).toBe("Imported outline");
  });
});

describe("Workflowy's formatted text", () => {
  const text =
    "&lt;b&gt;Bold&lt;/b&gt; &lt;a href=&quot;https://x.dk&quot;&gt;link&lt;/a&gt; Q&amp;amp;A";
  const topic = (head: string) =>
    fromOpml(`<opml><head>${head}</head><body><outline text="${text}"/></body></opml>`).root.topic;

  it("comes in without its tags, and stays as it is from anywhere else", () => {
    expect(topic("<ownerEmail>a@example.com</ownerEmail>")).toBe("Bold link (https://x.dk) Q&A");
    expect(topic("")).toBe('<b>Bold</b> <a href="https://x.dk">link</a> Q&amp;A');
  });
});

it("reads a crafted Workflowy link without going over it again and again", () => {
  const text = `&lt;a${" href=&quot;x&quot;".repeat(40_000)}`;
  const start = performance.now();
  fromOpml(
    `<opml><head><ownerEmail>a@example.com</ownerEmail></head><body><outline text="${text}"/></body></opml>`,
  );
  expect(performance.now() - start).toBeLessThan(1500); // took 6 s
});
