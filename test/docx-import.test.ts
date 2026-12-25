import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildDocx, fromDocx } from "../src/io/docx";
import type { MapNode, MindMapDoc } from "../src/model/types";

// ---------------------------------------------------------------------------
// Helper: make a minimal .docx ZIP from a hand-authored word/document.xml.
// ---------------------------------------------------------------------------
function makeDocx(documentXml: string): Uint8Array {
  return zipSync({ "word/document.xml": strToU8(documentXml) });
}

// Wrap body XML in a well-formed w:document (mirrors the exporter's shell).
const XMLNS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
function wrapDoc(bodyInner: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${XMLNS}><w:body>${bodyInner}</w:body></w:document>`;
}

// Quick helper: build a single w:p with a pStyle attribute.
function styledPara(styleVal: string, text: string): string {
  return `<w:p><w:pPr><w:pStyle w:val="${styleVal}"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
}

// Quick helper: build a w:p with a left-indent (twips).
function indentPara(left: number, text: string, italic = false): string {
  const rPr = italic ? "<w:rPr><w:i/></w:rPr>" : "";
  const pPr = `<w:pPr><w:ind w:left="${left}"/></w:pPr>`;
  return `<w:p>${pPr}<w:r>${rPr}<w:t>${text}</w:t></w:r></w:p>`;
}

// ---------------------------------------------------------------------------
// 1. Round-trip: buildDocx → fromDocx
// ---------------------------------------------------------------------------
describe("fromDocx – round-trip via buildDocx", () => {
  const source: MindMapDoc = {
    schemaVersion: 1,
    id: "orig",
    title: "Strategy",
    root: {
      id: "r",
      topic: "Strategy",
      children: [
        {
          id: "a",
          topic: "Alpha",
          note: "First note line\nSecond note line",
          children: [
            { id: "a1", topic: "Alpha One", children: [] },
            { id: "a2", topic: "Alpha Two", children: [] },
          ],
        },
        {
          id: "b",
          topic: "Beta",
          children: [{ id: "b1", topic: "Beta One", children: [] }],
        },
      ],
    },
  };

  it("reconstructs the root topic", () => {
    const back = fromDocx(buildDocx(source));
    expect(back.root.topic).toBe("Strategy");
    expect(back.title).toBe("Strategy");
  });

  it("reconstructs direct children", () => {
    const back = fromDocx(buildDocx(source));
    expect(back.root.children.map((c) => c.topic)).toEqual(["Alpha", "Beta"]);
  });

  it("reconstructs grandchildren", () => {
    const back = fromDocx(buildDocx(source));
    expect(back.root.children[0].children.map((c) => c.topic)).toEqual(["Alpha One", "Alpha Two"]);
    expect(back.root.children[1].children.map((c) => c.topic)).toEqual(["Beta One"]);
  });

  it("reconstructs a multi-line note on the right node", () => {
    const back = fromDocx(buildDocx(source));
    const alpha = back.root.children[0];
    expect(alpha.note).toContain("First note line");
    expect(alpha.note).toContain("Second note line");
  });

  it("sets meta.source to 'docx'", () => {
    expect(fromDocx(buildDocx(source)).meta?.source).toBe("docx");
  });
});

// ---------------------------------------------------------------------------
// 2. Real-Word-shape fixture: Heading styles (Title / Heading1 / Heading2)
// ---------------------------------------------------------------------------
describe("fromDocx – Heading-style Word document", () => {
  // Simulate the kind of document Word itself produces (named styles, no indent).
  const xml = wrapDoc(
    [
      styledPara("Title", "My Map"),
      styledPara("Heading1", "Section A"),
      styledPara("Heading2", "Sub A1"),
      styledPara("Heading2", "Sub A2"),
      styledPara("Heading1", "Section B"),
      styledPara("Heading2", "Sub B1"),
    ].join(""),
  );

  it("maps Title → root, Heading1 → depth 1, Heading2 → depth 2", () => {
    const doc = fromDocx(makeDocx(xml));
    expect(doc.root.topic).toBe("My Map");
    expect(doc.root.children.map((c) => c.topic)).toEqual(["Section A", "Section B"]);
  });

  it("nests Heading2 paragraphs under the preceding Heading1", () => {
    const doc = fromDocx(makeDocx(xml));
    expect(doc.root.children[0].children.map((c) => c.topic)).toEqual(["Sub A1", "Sub A2"]);
    expect(doc.root.children[1].children.map((c) => c.topic)).toEqual(["Sub B1"]);
  });

  it("Title style produces depth 0 (becomes root)", () => {
    const doc = fromDocx(makeDocx(xml));
    // The root should have no parent — it IS the root.
    expect(doc.root.topic).toBe("My Map");
  });
});

// ---------------------------------------------------------------------------
// 3. Indent-based document (no heading styles; depth via w:ind w:left)
// ---------------------------------------------------------------------------
describe("fromDocx – indented paragraphs", () => {
  // depth 0 = 0 twips, depth 1 = 360, depth 2 = 720
  const xml = wrapDoc(
    [
      indentPara(0, "Root Node"),
      indentPara(360, "Child 1"),
      indentPara(720, "Grandchild"),
      indentPara(360, "Child 2"),
    ].join(""),
  );

  it("computes depth from indent / 360", () => {
    const doc = fromDocx(makeDocx(xml));
    expect(doc.root.topic).toBe("Root Node");
    expect(doc.root.children.map((c) => c.topic)).toEqual(["Child 1", "Child 2"]);
    expect(doc.root.children[0].children.map((c) => c.topic)).toEqual(["Grandchild"]);
    // The way LibreOffice writes it.
    const start = fromDocx(makeDocx(xml.replaceAll("w:left=", "w:start=")));
    expect(start.root.children[0].children.map((c) => c.topic)).toEqual(["Grandchild"]);
  });
});

// ---------------------------------------------------------------------------
// 4. w:t as object with xml:space attribute (fast-xml-parser shape)
// ---------------------------------------------------------------------------
describe("fromDocx – w:t as object with @_xml:space", () => {
  // fast-xml-parser returns { "#text": "…", "@_xml:space": "preserve" } when
  // xml:space is present; our exporter always emits this on every w:t.
  const xml = wrapDoc(
    `<w:p><w:r><w:t xml:space="preserve">Root</w:t></w:r></w:p>` +
      `<w:p><w:pPr><w:ind w:left="360"/></w:pPr><w:r><w:t xml:space="preserve">Child</w:t></w:r></w:p>`,
  );

  it("extracts text from w:t objects with xml:space attribute", () => {
    const doc = fromDocx(makeDocx(xml));
    expect(doc.root.topic).toBe("Root");
    expect(doc.root.children[0].topic).toBe("Child");
  });
});

// ---------------------------------------------------------------------------
// 5. Error cases
// ---------------------------------------------------------------------------
describe("fromDocx – error cases", () => {
  it("throws when the zip has no word/document.xml", () => {
    const zip = zipSync({ "x.txt": strToU8("hello") });
    expect(() => fromDocx(zip)).toThrow(/word\/document\.xml/);
  });

  it("throws when word/document.xml has no non-empty paragraphs", () => {
    const xml = wrapDoc("<w:p/><w:p><w:r><w:t/></w:r></w:p>");
    expect(() => fromDocx(makeDocx(xml))).toThrow(/No paragraphs/);
  });

  it("throws when the bytes are not a valid ZIP", () => {
    expect(() => fromDocx(new Uint8Array([1, 2, 3, 4]))).toThrow();
  });
});

describe("fromDocx run text", () => {
  const docx = (body: string) =>
    zipSync({
      "word/document.xml": strToU8(`<w:document><w:body>${body}</w:body></w:document>`),
    });

  it("keeps the spaces between runs and the text inside links and insertions", () => {
    const doc = fromDocx(
      docx(
        '<w:p><w:r><w:t xml:space="preserve">See </w:t></w:r><w:hyperlink r:id="r1"><w:r><w:t>the plan</w:t></w:r></w:hyperlink><w:ins><w:r><w:t xml:space="preserve"> now</w:t></w:r></w:ins><w:r><w:br/><w:t>please</w:t></w:r></w:p>',
      ),
    );
    expect(doc.root.topic).toBe("See the plan now please");
  });

  it("keeps numeric-looking text as typed", () => {
    const doc = fromDocx(
      docx("<w:p><w:r><w:t>007</w:t></w:r></w:p><w:p><w:r><w:t>1.50</w:t></w:r></w:p>"),
    );
    expect(doc.root.topic).toBe("007");
    expect(doc.root.children[0].topic).toBe("1.50");
  });

  it("does not splice an anchored text box into the paragraph", () => {
    const doc = fromDocx(
      docx(
        "<w:p><w:r><w:t>Main</w:t></w:r><w:r><w:pict><w:txbxContent><w:p><w:r><w:t>boxed</w:t></w:r></w:p></w:txbxContent></w:pict></w:r></w:p>",
      ),
    );
    expect(doc.root.topic).toBe("Main");
  });

  it("reads moved text once, at its new place", () => {
    const doc = fromDocx(
      docx(
        "<w:p><w:r><w:t>Stays</w:t></w:r><w:moveFrom><w:r><w:t> moved</w:t></w:r></w:moveFrom></w:p><w:p><w:moveTo><w:r><w:t>moved</w:t></w:r></w:moveTo></w:p>",
      ),
    );
    expect(doc.root.topic).toBe("Stays");
    expect(doc.root.children[0].topic).toBe("moved");
  });
});

describe("fromDocx run details", () => {
  it("keeps a non-breaking hyphen", () => {
    const p = "<w:p><w:r><w:t>co</w:t><w:noBreakHyphen/><w:t>op</w:t></w:r></w:p>";
    expect(fromDocx(makeDocx(wrapDoc(p))).root.topic).toBe("co-op");
  });

  it("doesn't take text with italics switched off for a note", () => {
    const off = indentPara(360, "Child").replace("<w:r>", '<w:r><w:rPr><w:i w:val="0"/></w:rPr>');
    const { root } = fromDocx(makeDocx(wrapDoc(indentPara(0, "Root") + off)));
    expect(root.note).toBeUndefined();
    expect(root.children.map((c) => c.topic)).toEqual(["Child"]);
  });
});

describe("fromDocx structure of ordinary Word files", () => {
  const tree = (n: MapNode): string =>
    n.topic + (n.children.length ? `[${n.children.map(tree).join(",")}]` : "");
  const plain = (text: string, pPr = "") => `<w:p>${pPr}<w:r><w:t>${text}</w:t></w:r></w:p>`;
  const item = (level: number, text: string) =>
    plain(text, `<w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="1"/></w:numPr></w:pPr>`);
  const read = (body: string) => tree(fromDocx(makeDocx(wrapDoc(body))).root);

  it("puts text and lists under the heading they follow", () => {
    const body =
      styledPara("Title", "Doc") +
      styledPara("Heading1", "A") +
      item(0, "a1") +
      item(1, "a1x") +
      styledPara("Heading1", "B") +
      plain("b1");
    expect(read(body)).toBe("Doc[A[a1[a1x]],B[b1]]");
  });

  it("nests a list by its levels in a file without headings", () => {
    expect(read(plain("Trip") + item(0, "Pack") + item(1, "Socks") + item(0, "Go"))).toBe(
      "Trip[Pack[Socks],Go]",
    );
  });

  it("keeps the text of tables and content controls, in place", () => {
    const table = `<w:tbl><w:tr><w:tc>${plain("cell")}</w:tc></w:tr></w:tbl>`;
    const control = `<w:sdt><w:sdtContent>${plain("control")}</w:sdtContent></w:sdt>`;
    expect(read(plain("R") + table + plain("middle") + control + plain("end"))).toBe(
      "R[cell,middle,control,end]",
    );
  });

  it("knows a heading by its style's name when the id is in another language", () => {
    const styles = `<w:styles ${XMLNS}><w:style w:styleId="Overskrift1"><w:name w:val="heading 1"/></w:style></w:styles>`;
    const bytes = zipSync({
      "word/document.xml": strToU8(
        wrapDoc(plain("Rod") + styledPara("Overskrift1", "A") + plain("a1")),
      ),
      "word/styles.xml": strToU8(styles),
    });
    expect(tree(fromDocx(bytes).root)).toBe("Rod[A[a1]]");
  });

  it("reads a style of one's own that is based on a heading, or has an outline level", () => {
    const style = (id: string, rest: string) => `<w:style w:styleId="${id}">${rest}</w:style>`;
    const styles = [
      style("H1", '<w:name w:val="heading 1"/>'),
      style("Mine", '<w:name w:val="My Heading"/><w:basedOn w:val="H1"/>'),
      style("Sub", '<w:name w:val="Sub"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr>'),
      style("Toc", '<w:name w:val="TOC Heading"/><w:basedOn w:val="H1"/>'),
      style("Loop", '<w:name w:val="Loop"/><w:basedOn w:val="Loop"/>'),
    ].join("");
    const body = [
      plain("R") + styledPara("Toc", "Contents") + styledPara("Mine", "One") + plain("txt"),
      '<w:p><w:pPr><w:ind w:left="-567"/></w:pPr><w:r><w:t>out</w:t></w:r></w:p>',
      styledPara("Sub", "Deep") + styledPara("Loop", "t2") + styledPara("Mine", "Two"),
    ].join("");
    const bytes = zipSync({
      "word/document.xml": strToU8(wrapDoc(body)),
      "word/styles.xml": strToU8(`<w:styles ${XMLNS}>${styles}</w:styles>`),
    });
    expect(tree(fromDocx(bytes).root)).toBe("R[One[txt,out,Deep[t2]],Two]");
  });

  it("does not take a subtitle that is based on the title for a second title", () => {
    const styles = `<w:styles ${XMLNS}><w:style w:styleId="Title"><w:name w:val="Title"/></w:style><w:style w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Title"/></w:style></w:styles>`;
    const body =
      styledPara("Title", "Report") + styledPara("Subtitle", "Look") + styledPara("Heading1", "A");
    const bytes = zipSync({
      "word/document.xml": strToU8(wrapDoc(body + plain("a1"))),
      "word/styles.xml": strToU8(styles),
    });
    expect(tree(fromDocx(bytes).root)).toBe("Report[Look,A[a1]]");
  });

  it("leaves out the table of contents, which repeats the headings", () => {
    const toc = `<w:sdt><w:sdtContent>${styledPara("TOCHeading", "Contents")}${styledPara("TOC1", "Intro 3")}</w:sdtContent></w:sdt>`;
    expect(read(styledPara("Title", "R") + toc + styledPara("Heading1", "Intro"))).toBe("R[Intro]");
  });
});

describe("fromDocx – chapters without a title", () => {
  const outline = (...rows: [string, string][]) =>
    fromDocx(makeDocx(wrapDoc(rows.map(([style, text]) => styledPara(style, text)).join("")))).root;

  it("keeps them side by side", () => {
    const root = outline(["Heading1", "Ch 1"], ["Heading2", "1.1"], ["Heading1", "Ch 2"]);
    expect(root.topic).toBe("Imported outline");
    expect(root.children.map((c) => c.topic)).toEqual(["Ch 1", "Ch 2"]);
    expect(root.children[0].children.map((c) => c.topic)).toEqual(["1.1"]);
  });

  it("takes a single one as the centre", () => {
    expect(outline(["Heading1", "Plan"], ["Heading2", "1"], ["Heading2", "2"]).topic).toBe("Plan");
  });

  it("keeps plain lines before the first one beside them", () => {
    const root = outline(["", "Report"], ["", "By Ann"], ["Heading1", "Intro"], ["", "text"]);
    expect(root.children.map((c) => c.topic)).toEqual(["By Ann", "Intro"]);
    expect(root.children[1].children.map((c) => c.topic)).toEqual(["text"]);
  });

  it("puts a heading that skips a level under a heading, not under text", () => {
    const root = outline(
      ["Title", "Report"],
      ["", "By Jane"],
      ["Heading2", "Background"],
      ["", "why"],
      ["Heading4", "Detail"],
    );
    expect(root.children.map((c) => c.topic)).toEqual(["By Jane", "Background"]);
    expect(root.children[1].children.map((c) => c.topic)).toEqual(["why", "Detail"]);
  });

  it("nests Word's numbered list styles", () => {
    const root = outline(["Title", "T"], ["List Bullet", "one"], ["List Bullet 2", "one a"]);
    expect(root.children[0].children.map((c) => c.topic)).toEqual(["one a"]);
  });
});

describe("line breaks in a topic", () => {
  it("are breaks in Word, and come back", () => {
    const root = { id: "r", topic: "R", children: [{ id: "a", topic: "one\ntwo", children: [] }] };
    const file = buildDocx({ schemaVersion: 1, id: "d", title: "R", root });
    expect(strFromU8(unzipSync(file)["word/document.xml"])).toContain("<w:br/>");
    expect(fromDocx(file).root.children[0].topic).toBe("one\ntwo");
  });
});

describe("code in a note", () => {
  it("keeps its indentation there and back", () => {
    const note = "```\nif (a) {\n    go();  // now\n}\n```\n\nlast";
    const root = { id: "r", topic: "R", note, children: [] };
    const doc: MindMapDoc = { schemaVersion: 1, id: "d", title: "R", root };
    expect(fromDocx(buildDocx(doc)).root.note).toBe(note.replace("\n\n", "\n")); // no empty lines
  });
});

it("reads a file whose parts have other names, as Word for the web writes them", () => {
  const type = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const rels = (role: string, target: string) =>
    strToU8(
      `<Relationships><Relationship Id="r1" Type="${type}/${role}" Target="${target}"/></Relationships>`,
    );
  const p = (style: string, text: string) =>
    `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const doc = fromDocx(
    zipSync({
      "_rels/.rels": rels("officeDocument", "/word/document2.xml"),
      "word/_rels/document2.xml.rels": rels("styles", "styles2.xml"),
      "word/styles2.xml": strToU8(
        '<w:styles><w:style w:styleId="Titel"><w:name w:val="Title"/></w:style><w:style w:styleId="Overskrift1"><w:name w:val="heading 1"/></w:style></w:styles>',
      ),
      "word/document2.xml": strToU8(
        `<w:document><w:body>${p("Titel", "Plan")}${p("Overskrift1", "One")}${p("Overskrift1", "Two")}</w:body></w:document>`,
      ),
    }),
  );
  expect(doc.root.topic).toBe("Plan");
  expect(doc.root.children.map((n) => n.topic)).toEqual(["One", "Two"]);
});
