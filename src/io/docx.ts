import { t } from "../i18n/registry";
import { picturesToCaptions } from "./noteText";
import "./messages";
// Word (.docx) import + export: the map as an indented outline document.
//
// A .docx is an Open Packaging Conventions ZIP of XML parts.
//
// EXPORT: We emit the minimal valid set — [Content_Types].xml, _rels/.rels,
// word/document.xml — and style every paragraph with DIRECT formatting
// (bold / size / indent) rather than named paragraph styles: a styles.xml-less
// document that relies on "latent" built-in styles renders inconsistently across
// Word / LibreOffice / Pages / Google Docs, whereas direct run properties render
// identically everywhere.  Pure + deterministic (entry mtimes pinned), so it's
// unit-testable by unzipping and validating the XML.
//
// IMPORT (fromDocx): reads word/document.xml from any .docx ZIP and rebuilds the
// mind-map tree from paragraph depth cues.  Depth is determined by:
//   1. Named style: /^Title$/i → 0, /^Heading(\d+)$/i → N (real Word docs).
//   2. Indentation: round(w:ind@w:left / 360) — matches our own exporter's output
//      so buildDocx→fromDocx round-trips exactly.
// Italic runs at indent = parent's indent + 360 are re-attached as notes (as
// written by our exporter).  The "• " bullet prefix added by our exporter is
// stripped from child topics.  Styling, images, hyperlinks, and rich text are
// intentionally not imported — only the plain-text topic tree + notes.

import { strFromU8 } from "fflate";
import type { MapNode, MindMapDoc } from "../model/types";
import { escapeXml, relatedPart, zipOoxml } from "./ooxml";
import { parseXml, parseXmlOrdered, walkOrdered } from "./parseXml";
import { singleTree } from "./singleTree";
import { unzipOrThrow } from "./zip";

const TWIPS_PER_LEVEL = 360; // 0.25" of left indent per outline level

interface RunOpts {
  bold?: boolean;
  italic?: boolean;
  /** Font size in half-points (Word's unit): 24 = 12pt. */
  sizeHalfPt?: number;
}

function run(text: string, opts: RunOpts = {}): string {
  const rPr = [
    opts.bold ? "<w:b/>" : "",
    opts.italic ? "<w:i/>" : "",
    opts.sizeHalfPt ? `<w:sz w:val="${opts.sizeHalfPt}"/>` : "",
  ].join("");
  // xml:space="preserve" keeps the bullet's trailing space and any indentation. The line break itself stays in
  // the text too, where Word shows a space: that tells our import the break from one of somebody else's.
  const lines = (text.match(/[^\n]*\n|[^\n]+$/g) ?? [""]).map(
    (line) => `<w:t xml:space="preserve">${escapeXml(line)}</w:t>`,
  );
  return `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}${lines.join("<w:br/>")}</w:r>`;
}

function paragraph(runsXml: string, indentTwips = 0): string {
  const pPr = indentTwips ? `<w:pPr><w:ind w:left="${indentTwips}"/></w:pPr>` : "";
  return `<w:p>${pPr}${runsXml}</w:p>`;
}

// A note may be multi-line; each non-blank line becomes its own italic paragraph.
function noteParagraphs(note: string, indentTwips: number): string[] {
  return picturesToCaptions(note)
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => paragraph(run(line, { italic: true }), indentTwips));
}

function bodyXml(doc: MindMapDoc): string {
  const out: string[] = [];
  const title = doc.root.topic || doc.title || "Mind map";
  out.push(paragraph(run(title, { bold: true, sizeHalfPt: 36 }))); // 18pt title
  if (doc.root.note?.trim()) out.push(...noteParagraphs(doc.root.note, TWIPS_PER_LEVEL));

  const walk = (node: MapNode, depth: number) => {
    for (const child of node.children) {
      const isBranch = depth === 0; // a direct child of the root is a top-level branch
      const indent = (depth + 1) * TWIPS_PER_LEVEL;
      out.push(
        paragraph(
          run(`• ${child.topic}`, { bold: isBranch, sizeHalfPt: isBranch ? 28 : undefined }),
          indent,
        ),
      );
      if (child.note?.trim()) out.push(...noteParagraphs(child.note, indent + TWIPS_PER_LEVEL));
      walk(child, depth + 1);
    }
  };
  walk(singleTree(doc), 0);
  return out.join("");
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

function documentXml(doc: MindMapDoc): string {
  // A4 page (11906×16838 twips) with 1" (1440 twip) margins.
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${bodyXml(doc)}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`;
}

export function buildDocx(doc: MindMapDoc): Uint8Array {
  return zipOoxml({
    "[Content_Types].xml": CONTENT_TYPES,
    "_rels/.rels": RELS,
    "word/document.xml": documentXml(doc),
  });
}

// ---------------------------------------------------------------------------
// IMPORTER
// ---------------------------------------------------------------------------

// biome-ignore lint/suspicious/noExplicitAny: tolerant shape from the XML parser
type Xml = any;

function asList<T>(x: T | T[] | undefined | null): T[] {
  if (x === undefined || x === null) return [];
  return Array.isArray(x) ? x : [x];
}

// A text box is anchored in a paragraph without being part of it; <w:moveFrom> is the old place of text
// that a tracked change moved, which is also at its new place.
const SKIPPED_IN_PARA = new Set(["w:txbxContent", "w:moveFrom"]);

/** A paragraph's text in reading order, wherever its runs sit: Word wraps them in <w:hyperlink>,
 *  <w:ins> (a tracked insertion), content controls and so on. Tabs and line breaks become a space. */
function paraText(rawParagraph: string): string {
  let out = "";
  let inText = false;
  let skipping = 0;
  walkOrdered(
    parseXmlOrdered(rawParagraph),
    (tag, text) => {
      if (SKIPPED_IN_PARA.has(tag)) skipping += 1;
      if (skipping > 0) return;
      if (tag === "#text") out += inText ? text : "";
      else if (tag === "w:t") inText = true;
      else if (tag === "w:noBreakHyphen") out += "-";
      else if (tag === "w:tab" || tag === "w:br" || tag === "w:cr")
        out += out.endsWith("\n") ? "" : " ";
    },
    (tag) => {
      if (SKIPPED_IN_PARA.has(tag)) skipping -= 1;
      if (tag === "w:t") inText = false;
    },
  );
  return out;
}

/** True when ALL runs in the paragraph carry <w:i/> (i.e. the note-paragraph style we emit). */
function isAllItalic(p: Xml): boolean {
  const runs = asList(p?.["w:r"]);
  if (runs.length === 0) return false;
  return runs.every((r: Xml) => {
    const rPr = r?.["w:rPr"];
    // fast-xml-parser collapses a self-closing tag to `""` or `true` or an empty object.
    const i = rPr?.["w:i"] ?? rPr?.["w:i/"];
    return i !== undefined && !/^(0|false|off)$/.test(String(i?.["@_w:val"] ?? ""));
  });
}

/** Return the paragraph's indent in twips (0 if absent). */
function paraIndent(p: Xml): number {
  const ind = p?.["w:pPr"]?.["w:ind"];
  if (ind == null) return 0;
  const val = ind["@_w:left"] ?? ind["@_w:start"]; // LibreOffice writes the second
  return Number(val) || 0;
}

/** The level of a list item (0 = outermost), or -1 for a paragraph outside any list. */
function listLevel(p: Xml, style: string): number {
  const numPr = p?.["w:pPr"]?.["w:numPr"];
  // "List Bullet 2" and the like: the style has the numbering, and its name the level.
  const styled = /^List(?: Bullet| Number| Continue)? ([2-5])$/i.exec(style);
  if (!numPr && styled) return Number(styled[1]) - 1;
  if (!numPr || numPr["w:numId"]?.["@_w:val"] === "0") return -1; // numId 0 takes numbering off
  return Number(numPr["w:ilvl"]?.["@_w:val"]) || 0;
}

/** Style id → style name. The id is in the language of the Word that wrote the file ("Overskrift1");
 *  the name of a built-in style is always the English one. */
function styleNames(files: Record<string, Uint8Array>, main: string): Map<string, string> {
  const entry = files[relatedPart(files, main, "styles") ?? "word/styles.xml"];
  const styles = entry ? parseXml(strFromU8(entry))?.["w:styles"]?.["w:style"] : undefined;
  const byId = new Map(asList<Xml>(styles).map((s) => [String(s?.["@_w:styleId"] ?? ""), s]));
  const nameOf = (s: Xml) => String(s?.["w:name"]?.["@_w:val"] ?? "");
  // A style of someone's own is a heading by the outline level it has, or by the heading it is based on.
  const heading = (first: Xml): string | null => {
    if (/^toc/i.test(nameOf(first))) return null; // the contents list's own title
    const seen = new Set<Xml>();
    for (let s = first; s && !seen.has(s); s = byId.get(String(s["w:basedOn"]?.["@_w:val"]))) {
      seen.add(s);
      // Only headings are passed on: a subtitle is often based on the title, and is not a second one.
      const depth = styleDepth(nameOf(s));
      if (depth > 0 || (depth === 0 && s === first)) return nameOf(s);
      const level = s["w:pPr"]?.["w:outlineLvl"]?.["@_w:val"];
      if (level !== undefined) return Number(level) < 9 ? `heading ${Number(level) + 1}` : null;
    }
    return null;
  };
  return new Map([...byId].map(([id, s]) => [id, heading(s) ?? nameOf(s)]));
}

/** The name of a paragraph's style, or "" for none. */
function styleName(p: Xml, names: Map<string, string>): string {
  const style = p?.["w:pPr"]?.["w:pStyle"];
  if (style == null) return "";
  const id = String(style["@_w:val"] ?? style["@_w:styleId"] ?? style ?? "");
  return names.get(id) || id;
}

/** Depth from a named style (Title → 0; Heading1 → 1; Heading2 → 2; …); -1 if none. */
function styleDepth(val: string): number {
  if (/^Title$/i.test(val)) return 0;
  const m = /^Heading\s*(\d+)$/i.exec(val);
  return m ? Number(m[1]) : -1;
}

let dxCounter = 0;

function nextId(): string {
  dxCounter += 1;
  return `dx${dxCounter}`;
}

interface ParaRow {
  raw: string; // with the spaces it starts with
  text: string;
  depth: number;
  indent: number; // raw twip indent — used for note detection
  italic: boolean;
  heading: boolean;
}

export function fromDocx(bytes: Uint8Array): MindMapDoc {
  dxCounter = 0;

  // Unzip and locate the main part.
  const files = unzipOrThrow(bytes, ".docx");
  const main = relatedPart(files, "", "officeDocument") ?? "word/document.xml";
  const xmlEntry = files[main];
  if (!xmlEntry) throw new Error(t("io.err.docxNoDocument"));

  // Paragraphs are kept as raw markup and parsed one by one: their text needs document order. They are
  // collected in that order wherever they sit: in the body, a content control or a table cell.
  const rawParas: string[] = [];
  let inPara = false;
  walkOrdered(
    parseXmlOrdered(strFromU8(xmlEntry), { stopNodes: ["*.w:p"] }),
    (tag, text) => {
      if (tag === "w:p") inPara = true;
      else if (inPara && tag === "#text") rawParas.push(text);
    },
    (tag) => {
      if (tag === "w:p") inPara = false;
    },
  );

  if (rawParas.length === 0) throw new Error(t("io.err.docxNoParagraphs"));

  // Build (text, depth, indent, italic) rows — skip empty paragraphs.
  const names = styleNames(files, main);
  const rows: ParaRow[] = [];
  let bodyDepth = 0; // where plain text goes: under the heading it follows, or beside the first ones
  for (const markup of rawParas) {
    const raw = paraText(markup).trimEnd();
    const text = raw.trim();
    if (!text) continue;
    const p = parseXml(`<p>${markup}</p>`)?.p;
    const style = styleName(p, names);
    if (/^toc ?(\d+|heading)$/i.test(style)) continue; // the contents list repeats the headings
    const indent = paraIndent(p);
    const sd = styleDepth(style);
    if (sd >= 0) bodyDepth = sd + 1;
    else if (rows.length > 0) bodyDepth ||= 1;
    const list = listLevel(p, style);
    const level = list >= 0 ? list : Math.max(0, Math.round(indent / TWIPS_PER_LEVEL)); // or left of the margin
    const depth = sd >= 0 ? sd : bodyDepth + level;
    rows.push({ text, raw, depth, indent, italic: isAllItalic(p), heading: sd >= 0 });
  }

  if (rows.length === 0) throw new Error(t("io.err.docxNoParagraphs"));

  // Stack-based outline builder.
  // Stack entries: { node, depth, indent } — we carry `indent` so that our exporter's
  // note paragraphs (italic, indent = parent indent + 360) can be detected and reattached.
  interface StackEntry {
    node: MapNode;
    depth: number;
    indent: number; // raw twip indent of the node paragraph
    heading: boolean;
  }

  // Chapters side by side, without a title above them, get one: the first isn't the others' parent.
  const [first] = rows;
  if (first.heading && rows.some((r, i) => i > 0 && r.heading && r.depth <= first.depth))
    rows.unshift({ ...first, text: t("io.title.importedOutline"), depth: -1 });

  const rootRow = rows[0];
  const root: MapNode = {
    id: nextId(),
    topic: rootRow.text.replace(/^•\s*/, ""),
    children: [],
  };
  const stack: StackEntry[] = [
    { node: root, depth: rootRow.depth, indent: rootRow.indent, heading: true },
  ];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];

    // Detect note paragraphs: italic AND indent === top-of-stack's indent + TWIPS_PER_LEVEL.
    // This matches what our exporter emits (noteParagraphs at indent + TWIPS_PER_LEVEL).
    // For heading-style docs no such notes exist, so this only fires for our own output.
    const top = stack[stack.length - 1];
    if (row.italic && row.indent === top.indent + TWIPS_PER_LEVEL) {
      // Append to the current top node's note (multi-line notes get multiple paragraphs).
      top.node.note = top.node.note ? `${top.node.note}\n${row.raw}` : row.raw;
      continue;
    }

    // Pop the stack until we find a node with strictly smaller depth. A heading never goes under plain
    // text, whatever level it skips.
    const isAbove = (e: StackEntry) => e.depth < row.depth && (e.heading || !row.heading);
    while (stack.length > 1 && !isAbove(stack[stack.length - 1])) stack.pop();

    const parent = stack[stack.length - 1];
    const newNode: MapNode = {
      id: nextId(),
      topic: row.text.replace(/^•\s*/, ""), // strip bullet prefix from our exporter
      children: [],
    };
    parent.node.children.push(newNode);
    stack.push({ node: newNode, depth: row.depth, indent: row.indent, heading: row.heading });
  }

  return {
    schemaVersion: 1,
    id: nextId(),
    title: root.topic,
    root,
    meta: { source: "docx" },
  };
}
