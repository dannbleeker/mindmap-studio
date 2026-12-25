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

/** Parse an XML document into fast-xml-parser's object shape; attributes are keyed `@_name`. */
export function parseXml(xml: string, options: X2jOptions = {}): Xml {
  return new XMLParser({
    ...TEXT_PRESERVING,
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    ...options,
  }).parse(xml);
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
  }).parse(fragment);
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

const BLOCK_TAG = /^(p|div|br|li|tr|h[1-6]|blockquote|ul|ol|table)$/i;

/** Flatten an XHTML fragment (a FreeMind / MindManager note body) to plain text: whitespace folds the
 *  way a browser would fold it, and every block element starts a new line. */
export function xhtmlToText(fragment: string): string {
  let out = "";
  walkOrdered(
    parseXmlOrdered(fragment.replace(/<(head|style|script)\b[^>]*(?<!\/)>[\s\S]*?<\/\1>/gi, "")),
    (tag, text) => {
      if (tag === "#text") out += text.replace(/[ \t\r\n]+/g, " ");
      else if (BLOCK_TAG.test(tag.replace(/^.*:/, ""))) out += "\n";
    },
  );
  return out
    .replace(/\u00a0/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
