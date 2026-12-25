import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { fromXmind, toXmind, withTaskPriority } from "../src/io/xmind";
import type { MapNode, MindMapDoc } from "../src/model/types";

// biome-ignore lint/suspicious/noExplicitAny: building arbitrary XMind JSON for the fixture
function makeXmind(sheets: any): Uint8Array {
  return zipSync({ "content.json": strToU8(JSON.stringify(sheets)) });
}

const sheets = [
  {
    title: "Sheet 1",
    rootTopic: {
      title: "Central",
      children: {
        attached: [
          {
            title: "Main 1",
            href: "https://example.com",
            notes: { plain: { content: "a note" } },
            labels: ["tag1", "tag2"],
            children: { attached: [{ title: "Sub" }] },
          },
          { title: "Main 2", href: "xmind:#abc" },
        ],
      },
    },
  },
];

describe("XMind .xmind import", () => {
  it("maps the rootTopic + attached children into the canonical tree", () => {
    const doc = fromXmind(makeXmind(sheets));
    expect(doc.root.topic).toBe("Central");
    expect(doc.root.children.map((c) => c.topic)).toEqual(["Main 1", "Main 2"]);
    expect(doc.root.children[0].children[0].topic).toBe("Sub");
    expect(doc.title).toBe("Sheet 1");
  });

  it("carries notes, web hyperlinks, and labels→tags", () => {
    const main1 = fromXmind(makeXmind(sheets)).root.children[0];
    expect(main1.note).toBe("a note");
    expect(main1.hyperlink).toBe("https://example.com");
    expect(main1.tags).toEqual(["tag1", "tag2"]);
  });

  it("drops XMind-internal (xmind:) links", () => {
    const main2 = fromXmind(makeXmind(sheets)).root.children[1];
    expect(main2.hyperlink).toBeUndefined();
  });

  it("throws on a zip without content.json", () => {
    const bad = zipSync({ "manifest.json": strToU8("{}") });
    expect(() => fromXmind(bad)).toThrow(/content\.json/);
  });

  it("throws on non-zip bytes", () => {
    expect(() => fromXmind(new Uint8Array([1, 2, 3, 4]))).toThrow();
  });
});

const doc: MindMapDoc = {
  schemaVersion: 1,
  id: "d",
  title: "My Map",
  root: {
    id: "r",
    topic: "Central",
    children: [
      {
        id: "a",
        topic: "Main 1",
        note: "a note",
        hyperlink: "https://example.com",
        tags: ["t1", "t2"],
        children: [{ id: "a1", topic: "Sub", children: [] }],
      },
      { id: "b", topic: "Main 2", children: [] },
    ],
  },
  links: [{ id: "l1", from: "a", to: "b", label: "rel" }],
  floatingTopics: [{ id: "f1", topic: "Legend", children: [] }],
};

const contentOf = (bytes: Uint8Array) => JSON.parse(strFromU8(unzipSync(bytes)["content.json"]))[0];

describe("XMind .xmind export", () => {
  it("writes a zip with content.json + metadata.json + manifest.json", () => {
    expect(Object.keys(unzipSync(toXmind(doc))).sort()).toEqual([
      "content.json",
      "manifest.json",
      "metadata.json",
    ]);
  });

  it("round-trips the tree, title, notes, web links, and tags", () => {
    const back = fromXmind(toXmind(doc));
    expect(back.title).toBe("My Map");
    expect(back.root.topic).toBe("Central");
    expect(back.root.children.map((c) => c.topic)).toEqual(["Main 1", "Main 2"]);
    expect(back.root.children[0].children[0].topic).toBe("Sub");
    const m1 = back.root.children[0];
    expect(m1.note).toBe("a note");
    expect(m1.hyperlink).toBe("https://example.com");
    expect(m1.tags).toEqual(["t1", "t2"]);
  });

  it("emits floating topics as detached and cross-links as relationships", () => {
    const sheet = contentOf(toXmind(doc));
    expect(sheet.rootTopic.children.detached.map((t: { title: string }) => t.title)).toEqual([
      "Legend",
    ]);
    expect(sheet.relationships).toEqual([{ id: "l1", end1Id: "a", end2Id: "b", title: "rel" }]);
  });

  it("drops a dangerous-scheme hyperlink on export", () => {
    const danger: MindMapDoc = {
      schemaVersion: 1,
      id: "x",
      title: "X",
      root: { id: "r", topic: "R", hyperlink: "javascript:alert(1)", children: [] },
    };
    expect(contentOf(toXmind(danger)).rootTopic.href).toBeUndefined();
  });
});

// The writer emitted detached topics, relationships, markers and styles that our own importer never
// read back, so an export→import round trip silently dropped all four. These pin the closed loop.
describe("XMind round-trip closes (item 34)", () => {
  it("reads floating topics back out of children.detached", () => {
    const back = fromXmind(toXmind(doc));
    expect(back.floatingTopics?.map((f) => f.topic)).toEqual(["Legend"]);
  });

  it("reads cross-links back, remapped onto the imported node ids", () => {
    const back = fromXmind(toXmind(doc));
    expect(back.links).toHaveLength(1);
    const [link] = back.links ?? [];
    expect(link.label).toBe("rel");
    // The importer mints its own ids, so the endpoints must be resolved through the id map — not
    // left as the original "a"/"b", which would dangle.
    expect(link.from).toBe(back.root.children[0].id);
    expect(link.to).toBe(back.root.children[1].id);
  });

  it("drops a relationship whose endpoint doesn't resolve, rather than dangling", () => {
    const orphan = makeXmind([
      {
        title: "S",
        rootTopic: { id: "r", title: "R", children: { attached: [{ id: "a", title: "A" }] } },
        relationships: [{ id: "x1", end1Id: "a", end2Id: "nope" }],
      },
    ]);
    expect(fromXmind(orphan).links).toBeUndefined();
  });

  it("round-trips markers through the XMind marker vocabulary", () => {
    const marked: MindMapDoc = {
      schemaVersion: 1,
      id: "m",
      title: "M",
      root: {
        id: "r",
        topic: "R",
        icons: ["✅", "⭐", "3️⃣"],
        children: [],
      },
    };
    expect(contentOf(toXmind(marked)).rootTopic.markers).toEqual([
      { markerId: "task-done" },
      { markerId: "star-yellow" },
      { markerId: "priority-3" },
    ]);
    expect(fromXmind(toXmind(marked)).root.icons).toEqual(["✅", "⭐", "3️⃣"]);
  });

  it("exports task priority as a priority marker (it used to be dropped)", () => {
    const doc = (task: MapNode["task"], icons?: string[]): MindMapDoc => ({
      schemaVersion: 1,
      id: "p",
      title: "P",
      root: { id: "r", topic: "R", task, icons, children: [] },
    });
    const markersOf = (d: MindMapDoc) => contentOf(toXmind(d)).rootTopic.markers;
    // Priority only in task.priority: the marker is added, first.
    expect(markersOf(doc({ priority: 2 }, ["⭐"]))).toEqual([
      { markerId: "priority-2" },
      { markerId: "star-yellow" },
    ]);
    // Conflict: task.priority wins, in the existing marker's slot.
    expect(markersOf(doc({ priority: 1 }, ["⭐", "3️⃣"]))).toEqual([
      { markerId: "star-yellow" },
      { markerId: "priority-1" },
    ]);
    // Marker only: unchanged.
    expect(markersOf(doc(undefined, ["5️⃣"]))).toEqual([{ markerId: "priority-5" }]);
    // And it comes back as the matching marker.
    expect(fromXmind(toXmind(doc({ priority: 2 }))).root.icons).toEqual(["2️⃣"]);
  });

  it("withTaskPriority ignores an out-of-range priority", () => {
    expect(withTaskPriority(["star-yellow"], 0)).toEqual(["star-yellow"]);
    expect(withTaskPriority(["priority-4"], 12)).toEqual(["priority-4"]);
    expect(withTaskPriority(["priority-4"], undefined)).toEqual(["priority-4"]);
  });

  it("skips a marker XMind has no equivalent for instead of emitting a junk id", () => {
    const odd: MindMapDoc = {
      schemaVersion: 1,
      id: "m",
      title: "M",
      root: { id: "r", topic: "R", icons: ["🎯", "✅"], children: [] },
    };
    expect(contentOf(toXmind(odd)).rootTopic.markers).toEqual([{ markerId: "task-done" }]);
  });

  it("gives a topic each marker and label once", () => {
    const markers = [{ markerId: "task-done" }, { markerId: "symbol-right" }];
    const rootTopic = { id: "r", title: "R", markers, labels: ["v1", "v1"] };
    const { root } = fromXmind(makeXmind([{ title: "S", rootTopic }]));
    expect([root.icons, root.tags]).toEqual([["✅"], ["v1"]]);
  });

  it("keeps an unknown incoming marker id as a visible glyph", () => {
    const exotic = makeXmind([
      { title: "S", rootTopic: { id: "r", title: "R", markers: [{ markerId: "custom-thing" }] } },
    ]);
    expect(fromXmind(exotic).root.icons).toEqual(["custom-thing"]);
  });

  it("round-trips per-topic style through XMind's fo:/svg: property bag", () => {
    const styled: MindMapDoc = {
      schemaVersion: 1,
      id: "s",
      title: "S",
      root: {
        id: "r",
        topic: "R",
        style: {
          background: "#ff0000",
          color: "#ffffff",
          fontFamily: "Georgia",
          fontSize: "24px",
          fontWeight: "bold",
          border: "2px solid #00ff00",
        },
        children: [],
      },
    };
    const props = contentOf(toXmind(styled)).rootTopic.style.properties;
    expect(props["svg:fill"]).toBe("#ff0000");
    expect(props["fo:color"]).toBe("#ffffff");
    expect(props["fo:font-family"]).toBe("Georgia");
    expect(props["fo:font-size"]).toBe("18pt"); // 24px = 18pt
    expect(props["border-line-color"]).toBe("#00ff00");

    const back = fromXmind(toXmind(styled)).root.style;
    expect(back?.background).toBe("#ff0000");
    expect(back?.color).toBe("#ffffff");
    expect(back?.fontFamily).toBe("Georgia");
    expect(back?.fontSize).toBe("24px"); // 18pt back to 24px
    expect(back?.fontWeight).toBe("bold");
    expect(back?.border).toBe("2px solid #00ff00");
  });

  it("reads an opaque eight-digit colour as the plain one, and nothing from inherited", () => {
    const read = (fill: string) => {
      const styled = structuredClone(doc);
      styled.root.style = { background: fill };
      return fromXmind(toXmind(styled)).root.style;
    };
    expect(read("#1F2766FF")).toEqual({ background: "#1F2766" });
    expect(read("#1F276680")).toEqual({ background: "#1F276680" });
    expect(read("inherited")).toBeUndefined();
  });

  it("leaves an unstyled, unmarked topic clean", () => {
    const back = fromXmind(toXmind(doc));
    expect(back.root.children[1].style).toBeUndefined();
    expect(back.root.children[1].icons).toBeUndefined();
  });
});

describe("xmind: links between topics", () => {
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
    const [a, b] = fromXmind(toXmind(linked)).root.children;
    expect(a.hyperlink).toBe(`#node=${b.id}`);
    expect(b.hyperlink).toBe("#map=other");
  });
});

it("says what can be wrong with a file it can't read", () => {
  const locked = zipSync({ "content.json": strToU8("\u0001\u0002") });
  expect(() => fromXmind(locked)).toThrow(/password/);
});

describe("a workbook with several sheets", () => {
  it("says how many were left out", () => {
    const sheet = (title: string) => ({ title, rootTopic: { title } });
    const warnings: string[] = [];
    expect(fromXmind(makeXmind([sheet("A"), sheet("B"), sheet("C")]), warnings).title).toBe("A");
    expect(warnings).toEqual(["Only the first sheet was imported: the file has 2 more."]);
    const none: string[] = [];
    fromXmind(makeXmind([sheet("A")]), none);
    expect(none).toEqual([]);
  });
});

describe("callouts", () => {
  it("come in as bubbles on their topic, with ids of their own", () => {
    const callout = [{ title: "Remember!" }];
    const doc = fromXmind(
      makeXmind([
        {
          rootTopic: {
            title: "R",
            children: { attached: [{ title: "A", children: { callout } }], callout },
          },
        },
      ]),
    );
    const bubbles = [...(doc.root.callouts ?? []), ...(doc.root.children[0].callouts ?? [])];
    expect(bubbles.map((c) => c.text)).toEqual(["Remember!", "Remember!"]);
    expect(new Set(bubbles.map((c) => c.id)).size).toBe(2);
  });

  it("come in from the old XML format too", () => {
    const xml =
      '<xmap-content><sheet><topic><title>R</title><children><topics type="callout"><topic><title>Hey</title></topic></topics></children></topic></sheet></xmap-content>';
    const doc = fromXmind(zipSync({ "content.xml": strToU8(xml) }));
    expect(doc.root.callouts?.map((c) => c.text)).toEqual(["Hey"]);
  });
});

describe("the old XML format", () => {
  it("gives every topic an id of its own, which its relationships lead to", () => {
    const topic = (id: string, title: string, below = "") =>
      `<topic id="${id}"><title>${title}</title><children><topics type="attached">${below}</topics></children></topic>`;
    const xml = `<xmap-content><sheet>${topic("p", "Plan", topic("b", "Budget", topic("t", "Travel") + topic("h", "Hotel")) + topic("r", "Risks"))}<relationships><relationship end1="r" end2="b"/></relationships></sheet></xmap-content>`;
    const { root, links } = fromXmind(zipSync({ "content.xml": strToU8(xml) }));
    const [budget, risks] = root.children;
    const ids = [root, budget, ...budget.children, risks].map((n) => n.id);
    expect(new Set(ids).size).toBe(5);
    expect(links?.map((l) => [l.from, l.to])).toEqual([[risks.id, budget.id]]);
  });
});

describe("summary topics", () => {
  it("come in after the others, with what is in them", () => {
    const summary = [
      {
        title: "So",
        notes: { plain: { content: "why" } },
        children: { attached: [{ title: "x" }] },
      },
    ];
    const rootTopic = { title: "R", children: { attached: [{ title: "A" }], summary } };
    const zip = zipSync({ "content.json": strToU8(JSON.stringify([{ rootTopic }])) });
    const { children } = fromXmind(zip).root;
    expect(children.map((c) => c.topic)).toEqual(["A", "So"]);
    expect([children[1].note, children[1].children[0].topic]).toEqual(["why", "x"]);
  });

  it("come in from the old XML format too", () => {
    const xml =
      '<xmap-content><sheet><topic><title>R</title><children><topics type="summary"><topic><title>So</title></topic></topics></children></topic></sheet></xmap-content>';
    const doc = fromXmind(zipSync({ "content.xml": strToU8(xml) }));
    expect(doc.root.children.map((c) => c.topic)).toEqual(["So"]);
  });
});

it("writes a crafted border without going over it again and again", () => {
  const border = `1px solid a${" ".repeat(100_000)}b\nc`;
  const start = performance.now();
  toXmind({
    schemaVersion: 1,
    id: "d",
    title: "R",
    root: { id: "r", topic: "R", style: { border }, children: [] },
  });
  expect(performance.now() - start).toBeLessThan(1500); // took 4 s
});

it("leaves out XMind's links to files attached in the map", () => {
  const href = "xap:resources/abc.pdf";
  const sheet = {
    rootTopic: { title: "R", children: { attached: [{ title: "report.pdf", href }] } },
  };
  const json = fromXmind(zipSync({ "content.json": strToU8(JSON.stringify([sheet])) }));
  const xml = fromXmind(
    zipSync({
      "content.xml": strToU8(
        `<xmap-content><sheet><topic><title>R</title><children><topics type="attached"><topic xlink:href="${href}"><title>report.pdf</title></topic></topics></children></topic></sheet></xmap-content>`,
      ),
    }),
  );
  for (const doc of [json, xml]) {
    expect(doc.root.children[0].topic).toBe("report.pdf");
    expect(doc.root.children[0].hyperlink).toBeUndefined();
  }
});
