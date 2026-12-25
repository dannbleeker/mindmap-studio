import { t } from "../i18n/registry";
import "./messages";
import type { MapNode, MindMapDoc } from "../model/types";
import { parseXml } from "./parseXml";
import { singleTree } from "./singleTree";
import { escapeXmlAttr as escapeXml } from "./xml";

// OPML <-> canonical model. OPML is the common outline-interchange format
// (Freeplane, OmniOutliner, Workflowy, …): nested <outline text="…"> elements.
// Notes round-trip via the de-facto `_note` attribute. This module pulls in
// fast-xml-parser, so the app loads it on demand (kept out of the entry bundle).

export function toOpml(doc: MindMapDoc): string {
  const lines: string[] = [];
  const walk = (node: MapNode, depth: number) => {
    const pad = "  ".repeat(depth + 3);
    const note = node.note ? ` _note="${escapeXml(node.note)}"` : "";
    const head = `${pad}<outline text="${escapeXml(node.topic)}"${note}`;
    if (node.children.length === 0) {
      lines.push(`${head} />`);
      return;
    }
    lines.push(`${head}>`);
    for (const child of node.children) walk(child, depth + 1);
    lines.push(`${pad}</outline>`);
  };
  walk(singleTree(doc), 0);
  return `<?xml version="1.0" encoding="utf-8"?>
<opml version="2.0">
  <head><title>${escapeXml(doc.title)}</title></head>
  <body>
${lines.join("\n")}
  </body>
</opml>
`;
}

// biome-ignore lint/suspicious/noExplicitAny: tolerant shape from the XML parser
type Xml = any;

function asList<T>(x: T | T[] | undefined | null): T[] {
  if (x === undefined || x === null) return [];
  return Array.isArray(x) ? x : [x];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " " };

/** Text with Workflowy's formatting tags taken out. A link's address follows its text. */
function plainText(html: string): string {
  const plain = html
    .replace(/<a\b([^<>]*)>([^<>]*)<\/a>/gi, (link, attributes: string, text: string) => {
      const url = /\shref="([^"]*)"/i.exec(attributes)?.[1];
      if (url === undefined) return link;
      return text.trim() === url ? url : `${text} (${url})`;
    })
    .replace(/<\/?(b|i|u|s|a|code|span|mention|time)(\s[^<>]*)?>/gi, "");
  if (plain === html) return html;
  return plain.replace(/&(amp|lt|gt|quot|nbsp);/g, (_, name: string) => ENTITIES[name]);
}

let opmlId = 0;

export function fromOpml(text: string): MindMapDoc {
  opmlId = 0;
  const tree = parseXml(text);
  const opml = tree?.opml;
  if (!opml || opml.body === undefined) throw new Error(t("io.err.notOpml"));

  const rawTitle = opml.head?.title;
  // A tag with attributes comes back as an object.
  const titleText = typeof rawTitle === "object" ? rawTitle?.["#text"] : rawTitle;
  const title = titleText ? String(titleText) : "";
  // Workflowy, which names the owner, writes formatted text as HTML. In any other file a tag is just text.
  const isWorkflowy = opml.head?.ownerEmail !== undefined;
  const read = (value: Xml) => (isWorkflowy ? plainText(String(value)) : String(value));

  const toNode = (o: Xml): MapNode => {
    opmlId += 1;
    const node: MapNode = {
      id: `op${opmlId}`,
      topic: read(o?.["@_text"] ?? o?.["@_title"] ?? "").trim(),
      children: asList(o?.outline).map(toNode),
    };
    const note = o?.["@__note"];
    if (note !== undefined && note !== "") node.note = read(note);
    return node;
  };

  const tops = asList(opml.body.outline);
  // One top-level outline becomes the root; several get wrapped under a title root.
  const root =
    tops.length === 1
      ? toNode(tops[0])
      : { id: "root", topic: title || t("io.title.importedOutline"), children: tops.map(toNode) };

  return {
    schemaVersion: 1,
    id: `op${opmlId + 1}`,
    title: title || root.topic || t("io.title.importedOutline"),
    root,
    meta: { source: "opml" },
  };
}
