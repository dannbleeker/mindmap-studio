import { type X2jOptions, XMLParser } from "fast-xml-parser";

// The one XML reader configuration behind every XML-based importer (.mm / .opml / .smmx / .xmind /
// .itmz / .docx / .xlsx / .mmap). Each importer used to build its own parser from the library
// defaults, and those defaults quietly change the user's text:
//   - tag text that looks numeric is coerced, so "007" imported as "7" and "1.50" as "1.5";
//   - numeric character references stay undecoded, so FreeMind's "K&#xf8;b" imported literally.
// Pulls in fast-xml-parser, so only the lazily-loaded importers may import this module.

// biome-ignore lint/suspicious/noExplicitAny: tolerant shape from the XML parser
type Xml = any;

const TEXT_PRESERVING: X2jOptions = {
  parseTagValue: false,
  htmlEntities: true, // also what switches on numeric references
  // The library's default (100) is reached by a ~50-level map in formats that wrap every level twice.
  maxNestedTags: 1000,
};

/** An emoji written as two references, one for each half, as Java programs (FreeMind) write it: the library
 *  drops them. */
const HALVES =
  /&#(?:x0*(d[89ab][\da-f]{2})|(55(?:29[6-9]|[3-9]\d\d)|56(?:[0-2]\d\d|31\d)));&#(?:x0*(d[c-f][\da-f]{2})|(56(?:3[2-9]\d|[4-9]\d\d)|57(?:[0-2]\d\d|3[0-3]\d|34[0-3])));/gi;

const joinHalves = (xml: string): string =>
  xml.replace(HALVES, (_, hiHex?: string, hi?: string, loHex?: string, lo?: string) =>
    String.fromCharCode(
      hiHex ? Number.parseInt(hiHex, 16) : Number(hi),
      loHex ? Number.parseInt(loHex, 16) : Number(lo),
    ),
  );

/** Parse an XML document into fast-xml-parser's object shape; attributes are keyed `@_name`. */
export function parseXml(xml: string, options: X2jOptions = {}): Xml {
  return new XMLParser({
    ...TEXT_PRESERVING,
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    ...options,
  }).parse(joinHalves(xml));
}

/** One entry of an ordered parse: `{ "#text": "…" }`, or `{ tagName: OrderedXml[] }`. */
type OrderedXml = Record<string, unknown>;

/** Parse an XML fragment keeping its document order. The default object shape groups children by tag
 *  name, which scrambles mixed content: "one <b>two</b> three" would read "one three two". */
export function parseXmlOrdered(fragment: string, options: X2jOptions = {}): OrderedXml[] {
  return new XMLParser({
    ...TEXT_PRESERVING,
    preserveOrder: true,
    trimValues: false,
    ...options,
  }).parse(joinHalves(fragment));
}

/** Depth-first walk of an ordered parse. `visit` gets each text run (tag "#text") and each element on
 *  the way in, both in document order. */
export function walkOrdered(
  nodes: OrderedXml[],
  visit: (tag: string, text: string) => void,
  leave?: (tag: string) => void,
): void {
  for (const node of nodes) {
    for (const [tag, value] of Object.entries(node)) {
      if (tag === "#text") visit(tag, String(value));
      else if (Array.isArray(value)) {
        visit(tag, "");
        walkOrdered(value as OrderedXml[], visit, leave);
        leave?.(tag);
      }
    }
  }
}

/** `html` without its <head>, <style> and <script> elements. Not a pattern: a crafted note can make one that
 *  spans an element run for minutes. */
function dropNonText(html: string): string {
  // Not toLowerCase(): it can make a letter two, and every place after it is then off.
  const lower = html.replace(/[A-Z]/g, (c) => c.toLowerCase());
  const opening = /<(head|style|script)(?![\w:.-])/g;
  const unclosed = new Set<string>();
  let out = "";
  let at = 0;
  let tagEnd = -1;
  for (let m = opening.exec(lower); m; m = opening.exec(lower)) {
    if (tagEnd < m.index) tagEnd = lower.indexOf(">", m.index);
    if (tagEnd < 0) break;
    if (unclosed.has(m[1]) || lower[tagEnd - 1] === "/") continue;
    const close = `</${m[1]}>`;
    const end = lower.indexOf(close, tagEnd);
    if (end < 0) {
      unclosed.add(m[1]);
      continue;
    }
    out += html.slice(at, m.index);
    at = end + close.length;
    opening.lastIndex = at;
  }
  return out + html.slice(at);
}

const BLOCK_TAG = /^(p|div|br|li|tr|h[1-6]|blockquote|ul|ol|table)$/i;

/** Flatten an XHTML fragment (a FreeMind / MindManager note body) to plain text: whitespace folds the
 *  way a browser would fold it, and every block element starts a new line. */
export function xhtmlToText(fragment: string): string {
  let out = "";
  walkOrdered(parseXmlOrdered(dropNonText(fragment)), (tag, text) => {
    if (tag === "#text") out += text.replace(/[ \t\r\n]+/g, " ");
    else if (/^(.*:)?t[dh]$/i.test(tag))
      out += "\t"; // table cells
    else if (BLOCK_TAG.test(tag.replace(/^.*:/, ""))) out += "\n";
  });
  return out
    .replace(/[ \t]+/g, (gap) => (gap.includes("\t") ? " " : gap))
    .replace(/[ \n]+/g, (gap) => (gap.includes("\n") ? gap.replaceAll(" ", "") : gap))
    .replace(/\u00a0/g, " ") // these are meant to stay
    .replace(/^ +$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
