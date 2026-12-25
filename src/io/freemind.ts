import { t } from "../i18n/registry";
import "./messages";
import { relinkTopics } from "../model/topicLinks";
import type { MapNode, MindMapDoc } from "../model/types";
import { parseXml, xhtmlToText } from "./parseXml";
import { singleTree } from "./singleTree";
import { isDangerousUrl } from "./urlSafety";
import { escapeXmlAttr as escapeXml } from "./xml";

// FreeMind / Freeplane `.mm` <-> canonical model.
//
// `.mm` is plain XML: a single root `<node TEXT="…">` whose nested `<node>`s form the
// tree. It's the most widely interchanged mind-map format (FreeMind, Freeplane, and many
// importers read it). We round-trip the topic tree plus the fields that map cleanly:
//   • TEXT            <-> topic   (else <richcontent TYPE="NODE">, how a formatted topic is stored)
//   • LINK            <-> hyperlink   (dangerous schemes dropped; "#<ID>" is a link to another topic)
//   • FOLDED="true"   <-> collapsed
//   • <richcontent TYPE="NOTE">…</>  <-> note   (HTML body text)
// Per-node styling, icons and positions are tool-specific and intentionally not carried.
// fast-xml-parser is pulled in here, so the app loads this module on demand.

export function toFreemind(doc: MindMapDoc): string {
  const lines: string[] = [];
  const walk = (node: MapNode, depth: number) => {
    const pad = "  ".repeat(depth + 1);
    const attrs = [`ID="${escapeXml(node.id)}"`, `TEXT="${escapeXml(node.topic)}"`];
    if (node.hyperlink && !isDangerousUrl(node.hyperlink)) {
      attrs.push(`LINK="${escapeXml(node.hyperlink.replace(/^#node=/, "#"))}"`);
    }
    if (node.collapsed) attrs.push('FOLDED="true"');
    const hasChildren = node.children.length > 0;
    const hasNote = Boolean(node.note);
    if (!hasChildren && !hasNote) {
      lines.push(`${pad}<node ${attrs.join(" ")}/>`);
      return;
    }
    lines.push(`${pad}<node ${attrs.join(" ")}>`);
    if (node.note) {
      const body = node.note
        .split(/\r?\n/)
        .map((line) => {
          // Spaces that indent or line up code: plain ones would be folded.
          const kept = line.replace(/^[ \t]+| {2,}/g, (gap) =>
            gap.replace(/\t/g, "  ").replace(/ /g, "\u00a0"),
          );
          return `<p>${escapeXml(kept)}</p>`;
        })
        .join("");
      lines.push(
        `${pad}  <richcontent TYPE="NOTE"><html><head></head><body>${body}</body></html></richcontent>`,
      );
    }
    for (const child of node.children) walk(child, depth + 1);
    lines.push(`${pad}</node>`);
  };
  walk(singleTree(doc), 0);
  return `<map version="1.0.1">\n${lines.join("\n")}\n</map>\n`;
}

// biome-ignore lint/suspicious/noExplicitAny: tolerant shape from the XML parser
type Xml = any;

function asList<T>(x: T | T[] | undefined | null): T[] {
  if (x === undefined || x === null) return [];
  return Array.isArray(x) ? x : [x];
}

/** The plain text of a node's `<richcontent TYPE="…">` body, or "" when it has none. */
function richTextOf(o: Xml, type: "NODE" | "NOTE" | "DETAILS"): string {
  const rc = asList(o?.richcontent).find((r) => r?.["@_TYPE"] === type);
  if (!rc) return "";
  const body = String(rc["#text"] ?? "");
  // Freeplane keeps text it shows as Markdown or as it is in a <text>, where line breaks count.
  if (/^plain\//.test(rc["@_CONTENT-TYPE"] ?? "")) return String(parseXml(body)?.text ?? "").trim();
  return xhtmlToText(body);
}

/** FreeMind 0.8 kept a formatted topic as HTML in its TEXT. A hand-typed one need not be closed, and the parser
 *  leaves out what follows the last tag of one that isn't. */
const plainText = (text: string) =>
  (/^\s*<html>/i.test(text) && xhtmlToText(`${text}</html>`)) || text;

let fmId = 0;

export function fromFreemind(text: string): MindMapDoc {
  fmId = 0;
  // Rich content is kept as raw markup, so xhtmlToText can read it in document order.
  const tree = parseXml(text, { stopNodes: ["*.richcontent"] });
  const map = tree?.map;
  const rootEl = asList(map?.node)[0];
  if (!map || !rootEl) throw new Error(t("io.err.notFreeMind"));

  // FreeMind's id of a topic → ours, for the links between topics.
  const ids = new Map<string, string>();
  // A Freeplane clone names its original in place of a text of its own.
  const originals = new Map<string, Xml>();
  const index = (o: Xml): void => {
    if (o?.["@_ID"]) originals.set(String(o["@_ID"]), o);
    for (const child of asList(o?.node)) index(child);
  };
  index(rootEl);
  const toNode = (own: Xml): MapNode => {
    fmId += 1;
    const original = originals.get(String(own?.["@_TREE_ID"] ?? own?.["@_CONTENT_ID"] ?? ""));
    const o: Xml = original ? { ...original, ...own } : own;
    const node: MapNode = {
      id: `fm${fmId}`,
      // A topic formatted in FreeMind / Freeplane has no TEXT attribute, only rich content.
      topic: plainText(String(o?.["@_TEXT"] ?? "")).trim() || richTextOf(o, "NODE"),
      children: asList(own?.node).map(toNode),
    };
    if (own?.["@_ID"]) ids.set(String(own["@_ID"]), node.id);
    const link = o?.["@_LINK"];
    if (typeof link === "string" && link && !isDangerousUrl(link)) {
      node.hyperlink = link.replace(/^#(?!map=|node=)/, "#node=");
    }
    if (o?.["@_FOLDED"] === "true" || o?.["@_FOLDED"] === true) node.collapsed = true;
    // Freeplane shows the details under the topic; here they lead the note.
    const note = [richTextOf(o, "DETAILS"), richTextOf(o, "NOTE")].filter(Boolean).join("\n\n");
    if (note) node.note = note;
    return node;
  };

  const root = toNode(rootEl);
  relinkTopics(
    [root],
    (id) => ids.get(id),
    () => undefined,
  );
  const title = root.topic || "Imported map";
  return {
    schemaVersion: 1,
    id: `fm${fmId + 1}`,
    title,
    root,
    meta: { source: "freemind" },
  };
}
