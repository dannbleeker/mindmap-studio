import { describe, expect, it } from "vitest";
import { project } from "../src/mindmap/flow/project";
import { normalizeDoc } from "../src/model/normalize";
import type { MindMapDoc } from "../src/model/types";

// normalizeDoc guards the load/parse boundary: a corrupt or schema-drifted map (from IndexedDB or a
// hand-edited file) is coerced to a projectable shape so it renders salvaged instead of white-screening
// the app. A well-formed doc passes through unchanged.

describe("normalizeDoc", () => {
  it("coerces a missing children into an empty array", () => {
    const corrupt = {
      schemaVersion: 1,
      id: "d",
      title: "T",
      root: { id: "r", topic: "R" }, // no children
    } as unknown as MindMapDoc;
    const d = normalizeDoc(corrupt);
    expect(Array.isArray(d.root.children)).toBe(true);
    expect(d.root.children).toEqual([]);
  });

  it("drops non-object children and normalises nested nodes (non-array children → [])", () => {
    const corrupt = {
      schemaVersion: 1,
      id: "d",
      title: "T",
      root: {
        id: "r",
        topic: "R",
        children: [null, "x", { id: "a", topic: "A", children: "nope" }],
      },
    } as unknown as MindMapDoc;
    const d = normalizeDoc(corrupt);
    expect(d.root.children.map((c) => c.id)).toEqual(["a"]); // null + "x" dropped
    expect(d.root.children[0].children).toEqual([]); // "nope" → []
  });

  it("supplies an id when missing and coerces a non-string topic to empty", () => {
    const corrupt = {
      schemaVersion: 1,
      id: "d",
      title: "T",
      root: { children: [{ topic: 5, children: [] }] },
    } as unknown as MindMapDoc;
    const d = normalizeDoc(corrupt);
    expect(typeof d.root.id).toBe("string");
    expect(d.root.id.length).toBeGreaterThan(0);
    expect(d.root.children[0].topic).toBe(""); // non-string → ""
  });

  it("coerces a non-array floatingTopics to undefined and normalises valid ones", () => {
    const bad = {
      schemaVersion: 1,
      id: "d",
      title: "T",
      root: { id: "r", topic: "R", children: [] },
      floatingTopics: "oops",
    } as unknown as MindMapDoc;
    expect(normalizeDoc(bad).floatingTopics).toBeUndefined();
    const ok = {
      schemaVersion: 1,
      id: "d",
      title: "T",
      root: { id: "r", topic: "R", children: [] },
      floatingTopics: [{ id: "f", topic: "F" }], // missing children
    } as unknown as MindMapDoc;
    expect(normalizeDoc(ok).floatingTopics?.[0].children).toEqual([]);
  });

  it("passes a well-formed doc through value-identical (links/boundaries/fields preserved)", () => {
    const good: MindMapDoc = {
      schemaVersion: 1,
      id: "d",
      title: "T",
      root: {
        id: "r",
        topic: "R",
        children: [{ id: "a", topic: "A", note: "n", children: [] }],
      },
      links: [{ id: "l", from: "a", to: "r", label: "x" }],
      boundaries: [{ id: "bd", nodeIds: ["a"], label: "g" }],
    };
    expect(normalizeDoc(good)).toEqual(good);
  });

  it("strips a script-bearing hyperlink and a non-data: attachment from an untrusted doc (F3)", () => {
    const hostile = {
      schemaVersion: 1,
      id: "d",
      title: "T",
      root: {
        id: "r",
        topic: "R",
        children: [
          {
            id: "a",
            topic: "A",
            hyperlink: "javascript:alert(1)",
            attachments: [
              { name: "evil", dataUrl: "javascript:alert(1)", size: 1 },
              { name: "ok", dataUrl: "data:text/plain;base64,AA==", size: 2 },
            ],
            children: [],
          },
        ],
      },
    } as unknown as MindMapDoc;
    const a = normalizeDoc(hostile).root.children[0];
    expect(a.hyperlink).toBeUndefined(); // javascript: dropped
    expect(a.attachments?.map((x) => x.name)).toEqual(["ok"]); // only the data: attachment kept
  });

  it("filters unsafe / blank extras from a node's hyperlinks, dropping the array when empty", () => {
    const doc = {
      schemaVersion: 1,
      id: "d",
      title: "T",
      root: {
        id: "r",
        topic: "R",
        children: [
          {
            id: "a",
            topic: "A",
            hyperlinks: ["https://ok.test", " ", "javascript:alert(1)"],
            children: [],
          },
          { id: "b", topic: "B", hyperlinks: ["vbscript:x", ""], children: [] },
        ],
      },
    } as unknown as MindMapDoc;
    const [a, b] = normalizeDoc(doc).root.children;
    expect(a.hyperlinks).toEqual(["https://ok.test"]); // blank + javascript: dropped
    expect(b.hyperlinks).toBeUndefined(); // nothing safe left → array removed
  });

  it("leaves a clean hyperlinks array value-identical (lossless)", () => {
    const good = {
      schemaVersion: 1,
      id: "d",
      title: "T",
      root: {
        id: "r",
        topic: "R",
        children: [
          { id: "a", topic: "A", hyperlinks: ["https://a.test", "#node=b"], children: [] },
        ],
      },
    } as unknown as MindMapDoc;
    expect(normalizeDoc(good)).toEqual(good);
  });

  it("drops the attachments array entirely when nothing safe remains (stays lossless)", () => {
    const allUnsafe = {
      schemaVersion: 1,
      id: "d",
      title: "T",
      root: {
        id: "r",
        topic: "R",
        children: [
          {
            id: "a",
            topic: "A",
            attachments: [{ name: "evil", dataUrl: "javascript:alert(1)", size: 1 }],
            children: [],
          },
        ],
      },
    } as unknown as MindMapDoc;
    expect(normalizeDoc(allUnsafe).root.children[0].attachments).toBeUndefined();
  });

  it("keeps a safe hyperlink + data: attachment untouched", () => {
    const ok = {
      schemaVersion: 1,
      id: "d",
      title: "T",
      root: {
        id: "r",
        topic: "R",
        children: [
          {
            id: "a",
            topic: "A",
            hyperlink: "https://example.com",
            attachments: [{ name: "f", dataUrl: "data:text/plain;base64,AA==", size: 2 }],
            children: [],
          },
        ],
      },
    } as unknown as MindMapDoc;
    const a = normalizeDoc(ok).root.children[0];
    expect(a.hyperlink).toBe("https://example.com");
    expect(a.attachments).toHaveLength(1);
  });

  it("makes a corrupt doc projectable instead of throwing", () => {
    const corrupt = {
      schemaVersion: 1,
      id: "d",
      title: "T",
      root: { id: "r", topic: "R" }, // missing children → the hazard project() chokes on
    } as unknown as MindMapDoc;
    expect(() => project(corrupt, undefined, false, "side")).toThrow(); // the bug is real
    expect(() => project(normalizeDoc(corrupt), undefined, false, "side")).not.toThrow(); // fixed
  });

  it("drops wrong-typed note / hyperlink / lists and non-object links so exporters can't throw", () => {
    const corrupt = {
      schemaVersion: 1,
      id: "d",
      title: "t",
      root: {
        id: "r",
        topic: "R",
        note: 5,
        hyperlink: 5,
        attachments: "x",
        tags: "x",
        icons: ["⭐", 3],
        children: [],
      },
      links: [null, { id: "l", from: "r", to: "r" }],
      boundaries: {},
      summaries: [null],
    } as unknown as MindMapDoc;
    const out = normalizeDoc(corrupt);
    expect(out.root.note).toBeUndefined();
    expect(out.root.hyperlink).toBeUndefined();
    expect(out.root.attachments).toBeUndefined();
    expect(out.root.tags).toBeUndefined();
    expect(out.root.icons).toEqual(["⭐"]);
    expect(out.links).toEqual([{ id: "l", from: "r", to: "r" }]);
    expect(out.boundaries).toBeUndefined();
    expect(out.summaries).toEqual([]);
  });
});

describe("normalizeDoc — hostile or hand-edited fields", () => {
  const load = (over: object, node: object = {}) =>
    normalizeDoc({
      schemaVersion: 1,
      id: "d",
      title: "T",
      root: { id: "r", topic: "R", children: [{ id: "a", topic: "A", children: [], ...node }] },
      ...over,
    } as unknown as MindMapDoc);

  it("gives a repeated topic id a new one, keeping the first", () => {
    const d = load({ floatingTopics: [{ id: "a", topic: "Twin", children: [] }] });
    expect(d.root.children[0].id).toBe("a");
    expect(d.floatingTopics?.[0].id).not.toBe("a");
  });

  it("drops wrong-typed node fields instead of letting them reach the canvas", () => {
    const a = load(
      {},
      {
        topicRich: 5,
        style: "red",
        image: { url: 7 },
        pos: { x: "1", y: 2 },
        callouts: [{ id: "c", text: "ok", dx: '"><script>', dy: 1 }, { id: "bad" }],
      },
    ).root.children[0];
    expect(a.topicRich).toBeUndefined();
    expect(a.style).toBeUndefined();
    expect(a.image).toBeUndefined();
    expect(a.pos).toBeUndefined();
    expect(a.callouts).toEqual([{ id: "c", text: "ok", dx: 0, dy: 0 }]);
  });

  it("returns the same list for well-formed callouts", () => {
    const callouts = [{ id: "c", text: "ok", dx: 3, dy: 4 }];
    expect(load({}, { callouts }).root.children[0].callouts).toEqual(callouts);
  });
});

describe("paints from an untrusted file", () => {
  it("drops colours that would call a server or aren't text, wherever they sit", () => {
    const evil = "url(http://evil.test/#a)";
    const doc = normalizeDoc({
      schemaVersion: 1,
      id: "d",
      title: "T",
      meta: { background: evil, accentColor: "#123456" },
      root: {
        id: "r",
        topic: "R",
        branchColor: evil,
        style: { background: "u\\72l(//evil.test)", color: 5, fontWeight: "700" },
        callouts: [{ id: "c", text: "x", dx: 1, dy: 1, color: evil }],
        children: [],
      },
      links: [{ id: "l", from: "r", to: "r", color: evil }],
      boundaries: [{ id: "b", nodeIds: ["r"], color: evil }],
      summaries: [{ id: "s", nodeIds: ["r"], color: evil }],
      shapes: [{ id: "q", kind: "rect", pos: { x: 0, y: 0 }, size: { w: 1, h: 1 }, color: evil }],
      rules: [{ id: "u", kind: "tag", style: { border: `1px solid ${evil}` }, branchColor: evil }],
      backdrop: { kind: "onion", color: evil },
    } as unknown as MindMapDoc);
    expect(JSON.stringify(doc)).not.toContain("evil.test");
    expect(doc.root.style).toEqual({ fontWeight: "700" });
    expect(doc.meta?.accentColor).toBe("#123456");
  });

  it("leaves plain colours, gradients and quoted fonts alone", () => {
    const style = {
      background: "linear-gradient(#fff, rgb(0 0 0 / 50%))",
      border: "2px solid #e23",
      fontFamily: '"Segoe UI", sans-serif',
    };
    const doc = { id: "d", title: "T", root: { id: "r", topic: "R", children: [], style } };
    expect(normalizeDoc(doc as unknown as MindMapDoc).root.style).toBe(style);
  });
});

it("repairs labels, rules, slide notes and view filters of the wrong type", () => {
  const raw = {
    schemaVersion: 1,
    id: "d",
    title: "D",
    root: { id: "r", topic: "R", children: [] },
    links: [{ id: "l", from: "r", to: "r", label: { a: 1 } }],
    summaries: [{ id: "s", nodeIds: ["r"], label: 5 }],
    rules: [
      { id: "x", kind: "text", value: 2026, style: {}, also: [null, { kind: "tag", value: 1 }] },
    ],
    meta: {
      slides: [{ nodeId: "r", note: 7 }],
      savedViews: [
        { id: "v", name: "V", viewport: { x: 0, y: 0, zoom: 1 }, criteria: { due: "x" } },
      ],
    },
  };
  const doc = normalizeDoc(raw as unknown as MindMapDoc);
  expect(doc.links?.[0].label).toBeUndefined();
  expect(doc.summaries?.[0].label).toBeUndefined();
  expect(doc.rules?.[0]).toMatchObject({ value: "2026", also: [{ kind: "tag", value: "1" }] });
  expect(doc.meta?.slides?.[0].note).toBeUndefined();
  expect(doc.meta?.savedViews?.[0].criteria).toMatchObject({ text: "", markers: [], tags: [] });
});

it("gives boundaries, shapes and links without a usable id one", () => {
  const doc = {
    schemaVersion: 1,
    id: "d",
    title: "T",
    root: { id: "r", topic: "R", children: [] },
    boundaries: [{ nodeIds: ["r"] }, { id: 7, nodeIds: ["r"] }, { id: "b", nodeIds: ["r"] }],
    shapes: [{ kind: "rect", pos: { x: 0, y: 0 }, size: { w: 1, h: 1 } }],
    links: [{ from: "r", to: "r" }],
  } as unknown as MindMapDoc;
  const out = normalizeDoc(doc);
  const ids = [...(out.boundaries ?? []), ...(out.shapes ?? []), ...(out.links ?? [])].map(
    (x) => x.id,
  );
  expect(ids.every((id) => typeof id === "string" && id)).toBe(true);
  expect(ids[2]).toBe("b");
});

describe("normalizeDoc — ids and numbers", () => {
  const raw = () =>
    ({
      schemaVersion: 1,
      id: "d",
      title: "T",
      root: {
        id: "r",
        topic: "R",
        children: [
          { topic: "no id", callouts: [{ text: "a" }, { text: "b" }], children: [] },
          {
            id: "b",
            topic: "B",
            image: { url: "data:,", width: "wide", height: 20 },
            children: [],
          },
        ],
      },
      links: [
        { id: "l", from: "r", to: "b", type: 7, curve: "bent" },
        { id: "l", from: "b", to: "r" },
      ],
      boundaries: [{ nodeIds: ["b"] }, { id: "boundary-1", nodeIds: ["r"] }],
      rules: [{ style: { color: "red" } }],
      meta: { savedViews: [{ name: "V", viewport: { x: 0, y: 0, zoom: 1 } }] },
    }) as unknown as MindMapDoc;

  it("gives each entry an id of its own, the same one each time", () => {
    const d = normalizeDoc(raw());
    expect(normalizeDoc(raw())).toEqual(d);
    expect(normalizeDoc(d)).toEqual(d);
    const lists = [d.links, d.boundaries, d.rules, d.meta?.savedViews, d.root.children[0].callouts];
    for (const list of lists) {
      const ids = (list ?? []).map((x) => x.id);
      expect(ids.every((id) => typeof id === "string" && id)).toBe(true);
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(d.boundaries?.[1].id).toBe("boundary-1"); // one that has an id keeps it
  });

  it("drops a relationship type that isn't text, and sizes that aren't numbers", () => {
    const d = normalizeDoc(raw());
    expect([d.links?.[0].type, d.links?.[0].curve]).toEqual([undefined, undefined]);
    expect(d.root.children[1].image).toEqual({
      url: "data:,",
      width: undefined,
      height: undefined,
    });
  });
});

it("drops times that no date can be made of", () => {
  const doc = normalizeDoc({
    schemaVersion: 1,
    id: "d",
    title: "T",
    meta: { updatedAt: "last week", trashedAt: 5 },
    root: { id: "r", topic: "R", createdAt: "x", modifiedAt: "2026-01-02T00:00:00Z", children: [] },
  } as unknown as MindMapDoc);
  expect(doc.meta?.updatedAt).toBeUndefined();
  expect(doc.meta?.trashedAt).toBe(5);
  expect(doc.root.createdAt).toBeUndefined();
  expect(doc.root.modifiedAt).toBe(Date.UTC(2026, 0, 2));
});

it("drops places too far out to put anything next to", () => {
  const doc = normalizeDoc({
    root: {
      id: "r",
      topic: "R",
      pos: { x: 1e300, y: 0 },
      children: [{ id: "a", topic: "A", pos: { x: -5000, y: 20 }, children: [] }],
    },
  } as unknown as MindMapDoc);
  expect(doc.root.pos).toBeUndefined();
  expect(doc.root.children[0].pos).toEqual({ x: -5000, y: 20 });
});
