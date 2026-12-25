import { t } from "../i18n/registry";
import { picturesToCaptions } from "./noteText";
import "./messages";
// Excel (.xlsx) export + import: the map as an indented outline worksheet — each node on
// its own row, its topic placed in the column matching its depth (so the tree reads as an
// indented outline across columns), with a trailing Notes column.
//
// A .xlsx is an Open Packaging Conventions ZIP of SpreadsheetML parts. The exporter emits
// the minimal valid set — [Content_Types].xml, _rels/.rels, xl/workbook.xml (+ rels),
// xl/worksheets/sheet1.xml, xl/styles.xml — using inline strings (no sharedStrings
// part) to keep it compact. Pure + deterministic (entry mtimes pinned); only escaped
// topic/note text is interpolated.
//
// The importer reads xl/worksheets/sheet1.xml from any .xlsx ZIP and reconstructs the
// canonical mind-map tree. It handles all three SpreadsheetML cell value encodings:
// inline strings (t="inlineStr"), shared strings (t="s" + xl/sharedStrings.xml), and
// plain numeric/string values in <v>. Column letters map to 0-based depth; the first row
// whose first non-empty cell matches /^Level \d+$/ (or "Level 1") is treated as a header
// and skipped. A stack-based outline builder reconstructs the tree.

import { strFromU8 } from "fflate";
import type { MapNode, MindMapDoc } from "../model/types";
import { escapeXml, relatedPart, zipOoxml } from "./ooxml";
import { parseXml } from "./parseXml";
import { singleTree } from "./singleTree";
import { MAX_UNZIPPED_BYTES, tooLargeError, unzipOrThrow } from "./zip";

const NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_PKG = "http://schemas.openxmlformats.org/package/2006/relationships";
const NS_CT = "http://schemas.openxmlformats.org/package/2006/content-types";
const REL_OFFICEDOC = `${NS_R}/officeDocument`;
const REL_WORKSHEET = `${NS_R}/worksheet`;
const REL_STYLES = `${NS_R}/styles`;
const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// 1 -> "A", 26 -> "Z", 27 -> "AA"
function colLetter(col: number): string {
  let s = "";
  let n = col;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

interface OutlineRow {
  topic: string;
  depth: number;
  note?: string;
}

function flatten(doc: MindMapDoc): { rows: OutlineRow[]; maxDepth: number } {
  const rows: OutlineRow[] = [];
  let maxDepth = 0;
  const walk = (node: MapNode, depth: number) => {
    if (depth > maxDepth) maxDepth = depth;
    rows.push({
      topic: node.topic.trim() ? node.topic : t("common.untitled"), // an empty row can't hold a place
      depth,
      // A picture inside a note would fill the cell with its data: its caption stands in for it.
      note:
        picturesToCaptions(node.note ?? "")
          .trim()
          .replace(/\t/g, "  ") || undefined,
    });
    for (const child of node.children) walk(child, depth + 1);
  };
  walk(singleTree(doc), 0);
  return { rows, maxDepth };
}

/** Excel calls a file damaged when a cell holds more characters than this. */
const MAX_CELL = 32767;

function cell(ref: string, rawText: string, bold = false): string {
  // `_x0041_` stands for a character in these files, so one that was typed gets its underscore escaped.
  const typed = rawText.replace(/_(?=x[0-9A-Fa-f]{4}_)/g, "_x005F_");
  const text = typed.slice(0, MAX_CELL).replace(/[\uD800-\uDBFF]$/, ""); // not half an emoji
  return `<c r="${ref}"${bold ? ' s="1"' : ""} t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
}

function sheetXml(doc: MindMapDoc): string {
  const { rows, maxDepth } = flatten(doc);
  const notesCol = maxDepth + 2; // level columns are 1..maxDepth+1; Notes sits after them
  const out: string[] = [];

  const header: string[] = [];
  for (let d = 0; d <= maxDepth; d++)
    header.push(cell(`${colLetter(d + 1)}1`, `Level ${d + 1}`, true));
  header.push(cell(`${colLetter(notesCol)}1`, "Notes", true));
  out.push(`<row r="1">${header.join("")}</row>`);

  rows.forEach((row, i) => {
    const r = i + 2; // row 1 is the header
    const cells = [cell(`${colLetter(row.depth + 1)}${r}`, row.topic)];
    if (row.note) cells.push(cell(`${colLetter(notesCol)}${r}`, row.note));
    out.push(`<row r="${r}">${cells.join("")}</row>`);
  });

  return `${XML_DECL}<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_R}"><sheetData>${out.join("")}</sheetData></worksheet>`;
}

const CONTENT_TYPES = `${XML_DECL}<Types xmlns="${NS_CT}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;

const ROOT_RELS = `${XML_DECL}<Relationships xmlns="${NS_PKG}"><Relationship Id="rId1" Type="${REL_OFFICEDOC}" Target="xl/workbook.xml"/></Relationships>`;

const WORKBOOK = `${XML_DECL}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_R}"><sheets><sheet name="Map" sheetId="1" r:id="rId1"/></sheets></workbook>`;

const WORKBOOK_RELS = `${XML_DECL}<Relationships xmlns="${NS_PKG}"><Relationship Id="rId1" Type="${REL_WORKSHEET}" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL_STYLES}" Target="styles.xml"/></Relationships>`;

// Minimal styles: index 0 = default, index 1 = bold (for the header row). Excel expects
// the two canonical fills (none + gray125) and a default font/border/cellStyleXf present.
const STYLES = `${XML_DECL}<styleSheet xmlns="${NS_MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export function buildXlsx(doc: MindMapDoc): Uint8Array {
  return zipOoxml({
    "[Content_Types].xml": CONTENT_TYPES,
    "_rels/.rels": ROOT_RELS,
    "xl/workbook.xml": WORKBOOK,
    "xl/_rels/workbook.xml.rels": WORKBOOK_RELS,
    "xl/worksheets/sheet1.xml": sheetXml(doc),
    "xl/styles.xml": STYLES,
  });
}

// ---------------------------------------------------------------------------
// Importer
// ---------------------------------------------------------------------------

// biome-ignore lint/suspicious/noExplicitAny: tolerant shape from the XML parser
type Xml = any;

function asList<T>(x: T | T[] | undefined | null): T[] {
  if (x === undefined || x === null) return [];
  return Array.isArray(x) ? x : [x];
}

// "A" -> 0, "B" -> 1, "Z" -> 25, "AA" -> 26
function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n - 1;
}

// Extract column letters from a cell reference like "B3" -> "B", "AA12" -> "AA"
function colLettersFromRef(ref: string): string {
  const m = ref.match(/^([A-Za-z]+)/);
  return m ? m[1] : "";
}

// Resolve a <t> value which fast-xml-parser may hand back as a string or { "#text": ... }
function tText(t: Xml): string {
  if (t == null) return "";
  if (typeof t === "string" || typeof t === "number") return String(t);
  if (typeof t === "object") return String(t["#text"] ?? "");
  return "";
}

// A rich string (<si> in the shared table, <is> inline in a cell): plain text is one <t>; formatted
// text is a list of runs, <r><t>…</t></r>.
function richString(s: Xml): string {
  const raw =
    s?.t != null
      ? tText(s.t)
      : asList(s?.r)
          .map((r: Xml) => tText(r?.t))
          .join("");
  // Excel writes a character XML can't hold, and the carriage return of a line break, as `_x000D_`.
  return raw.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex) => {
    const c = String.fromCharCode(Number.parseInt(hex, 16));
    return c === "\r" ? "" : c;
  });
}

// Read a cell's text value from a parsed <c> element, given the shared-strings table.
function cellValue(c: Xml, sharedStrings: string[]): string {
  const type: string = c?.["@_t"] ?? "";
  if (type === "inlineStr") {
    // <c t="inlineStr"><is><t>…</t></is></c>
    return richString(c?.is);
  }
  if (type === "s") {
    // <c t="s"><v>index</v></c>
    return sharedStrings[Number(tText(c?.v) || "NaN")] ?? "";
  }
  // Fallback: plain <v> (numbers, untyped strings from some exporters)
  const v = tText(c?.v);
  if (type === "b" && v) return Number(v) ? "TRUE" : "FALSE";
  if (type && type !== "n") return v;
  // Excel stores 2.3 as 2.2999999999999998 and 0.07 as 7.0000000000000007E-2. It shows 15 digits at most.
  const long = /^-?\d*\.\d+$/.test(v) && v.replace(/^-?0*\.?0*|\./g, "").length > 15;
  if (!long && !/^-?(?:\d+(?:\.\d*)?|\.\d+)e[+-]?\d+$/i.test(v)) return v;
  const n = Number(Number(v).toPrecision(15));
  return n !== 0 && Math.abs(n) < 1e-6 ? n.toFixed(20).replace(/\.?0+$/, "") : String(n);
}

// Module-level counter so generated ids are unique within a session.
let xlN = 0;

function nextId(): string {
  xlN += 1;
  return `xl${xlN}`;
}

interface ParsedRow {
  depth: number;
  topic: string;
  note?: string;
}

/** Parse xl/sharedStrings.xml into a plain string array (index -> value). */
function parseSharedStrings(xml: string): string[] {
  // Rich-text runs carry significant spaces; some writers prefix every tag ("x:si").
  const tree = parseXml(xml, { trimValues: false, removeNSPrefix: true });
  const sst = tree?.sst ?? tree;
  return asList(sst?.si).map(richString);
}

/** Parse xl/worksheets/sheet1.xml rows into (depth, topic, note?) tuples. */
function parseRows(xml: string, sharedStrings: string[]): ParsedRow[] {
  const tree = parseXml(xml, { trimValues: false, removeNSPrefix: true });
  const sheetData = tree?.worksheet?.sheetData ?? tree?.sheetData;
  const allRows = asList(sheetData?.row);

  const result: ParsedRow[] = [];
  let sawRow = false;
  let length = 0;
  for (const row of allRows) {
    const cells = asList(row?.c);
    if (cells.length === 0) continue;

    // Build a map of 0-based col index -> text for non-empty cells in this row
    const colMap = new Map<number, string>();
    let col = -1;
    for (const c of cells) {
      const ref: string = c?.["@_r"] ?? "";
      const letters = colLettersFromRef(ref);
      col = letters ? colIndex(letters) : col + 1; // the reference is optional: then it's the next one
      const text = cellValue(c, sharedStrings).trim();
      // Any number of cells can name the same long string.
      length += text.length;
      if (length > MAX_UNZIPPED_BYTES) throw tooLargeError(".xlsx");
      if (text) colMap.set(col, text);
    }

    if (colMap.size === 0) continue; // fully empty row

    // Find the first (lowest col index) non-empty cell
    const firstCol = Math.min(...colMap.keys());
    const firstText = colMap.get(firstCol) ?? "";

    // The header row ("Level 1 | Level 2 | … | Notes") is only ever the FIRST row: a topic that is
    // literally called "Level 2" further down is data.
    const isFirstRow = result.length === 0 && !sawRow;
    sawRow = true;
    if (isFirstRow && /^Level \d+$/i.test(firstText)) continue;

    // depth = column index of the first non-empty cell (col A=0 → depth 0, B=1 → depth 1, …)
    const depth = firstCol;
    const topic = firstText;

    // Note: the cells after it, a line each. Our own exports have one, other sheets a column per detail.
    const note = [...colMap]
      .filter(([col]) => col > firstCol)
      .sort(([a], [b]) => a - b)
      .map(([, text]) => text)
      .join("\n");

    result.push({ depth, topic, ...(note ? { note } : {}) });
  }
  return result;
}

/** Stack-based outline builder: ordered (depth, topic, note) rows → MapNode tree. */
function buildTree(rows: ParsedRow[]): MapNode {
  if (rows.length === 0) throw new Error(t("io.err.xlsxNoRows"));

  // Each entry: [node, depth]
  const stack: Array<[MapNode, number]> = [];

  let root: MapNode | undefined;

  for (const row of rows) {
    const node: MapNode = {
      id: nextId(),
      topic: row.topic,
      children: [],
      ...(row.note ? { note: row.note } : {}),
    };

    if (root === undefined) {
      root = node;
      stack.push([node, row.depth]);
      continue;
    }

    // Pop the stack until we find the most recent node with strictly smaller depth
    while (stack.length > 1 && stack[stack.length - 1][1] >= row.depth) {
      stack.pop();
    }

    const [parent] = stack[stack.length - 1];
    parent.children.push(node);
    stack.push([node, row.depth]);
  }

  if (!root) throw new Error(t("io.err.xlsxNoRows"));
  return root;
}

/**
 * Import a .xlsx file (Uint8Array) and return a canonical MindMapDoc.
 *
 * Reads xl/worksheets/sheet1.xml (and xl/sharedStrings.xml if present) from the
 * OOXML ZIP. Each data row maps depth (column index of first non-empty cell) →
 * nesting level; a stack-based outline builder reconstructs the tree. `warnings` gets a note when other
 * sheets have content too.
 */
/** The part with the workbook's first sheet: mostly `sheet1.xml`, but the package decides. */
function firstSheet(files: Record<string, Uint8Array>): string | null {
  const workbook = files["xl/workbook.xml"];
  if (!workbook) return null;
  const sheets = parseXml(strFromU8(workbook))?.workbook?.sheets?.sheet;
  const id = [sheets].flat()[0]?.["@_r:id"];
  return id ? relatedPart(files, "xl/workbook.xml", "worksheet", String(id)) : null;
}

export function fromXlsx(bytes: Uint8Array, warnings: string[] = []): MindMapDoc {
  const files = unzipOrThrow(bytes, ".xlsx");

  const sheet = firstSheet(files) ?? "xl/worksheets/sheet1.xml";
  const sheetEntry = files[sheet];
  if (!sheetEntry) throw new Error(t("io.err.xlsxNoSheet"));
  // Only sheets with something in them: older Excel starts every workbook with two empty ones.
  const n = Object.keys(files).filter(
    (name) =>
      name !== sheet &&
      /^xl\/worksheets\/[^/]+\.xml$/.test(name) &&
      /<(\w+:)?(v|is)[ >]/.test(strFromU8(files[name])),
  ).length;
  if (n > 0) warnings.push(t("io.warn.moreSheets", { n }));

  // Parse shared strings if present (real Excel files use them; our exporter does not)
  const ssEntry = files["xl/sharedStrings.xml"];
  const sharedStrings = ssEntry ? parseSharedStrings(strFromU8(ssEntry)) : [];

  const rows = parseRows(strFromU8(sheetEntry), sharedStrings);
  if (rows.length === 0) throw new Error(t("io.err.xlsxNoRows"));

  const root = buildTree(rows);
  const title = root.topic;

  return {
    schemaVersion: 1,
    id: nextId(),
    title,
    root,
    meta: { source: "xlsx" },
  };
}
