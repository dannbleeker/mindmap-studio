import type { MapNode, MindMapDoc } from "../model/types";
import { isRule, listCounter, splitLines } from "./lines";
import { singleTree } from "./singleTree";

// Markdown <-> canonical model.
//
// A map serialises to one H1 (the root topic) followed by a nested bullet list
// of its descendants, two spaces per level. This round-trips the topic tree;
// per-node extras (icons, notes) live on the model, not in the markdown.

// `numbers` (optional) prefixes each topic with its outline number ("1.2", "I.A", …) — used by the
// "bake outline numbers" option for copy/export. Omitted = the plain, round-trippable form.
export function toMarkdown(doc: MindMapDoc, numbers?: ReadonlyMap<string, string>): string {
  // A heading / bullet is a single physical line, so a topic carrying newlines (from a paste or a
  // note→topic conversion) would split the line — and re-import drops the orphaned continuation, since
  // it isn't a bullet. Collapse any whitespace run (incl. newlines) to one space so the tree round-trips.
  const inline = (s: string) => s.replace(/\s+/g, " ").trim();
  // Not a comment, which import leaves out.
  const title = (s: string) => inline(s).replaceAll("<!--", "\\<!--");
  // A topic of dashes or stars alone would read as a horizontal rule.
  const item = (s: string) => title(s).replace(/^[-*_](?=[-*_ ]*$)/, "\\$&");
  const lines = [`# ${title(doc.root.topic)}`];
  const prefix = (id: string) => {
    const n = numbers?.get(id);
    return n ? `${n} ` : "";
  };
  const walk = (node: MapNode, depth: number) => {
    for (const child of node.children) {
      lines.push(`${"  ".repeat(depth)}- ${prefix(child.id)}${item(child.topic)}`);
      walk(child, depth + 1);
    }
  };
  walk(singleTree(doc), 0);
  return `${lines.join("\n")}\n`;
}

let mdId = 0;
function nextId(): string {
  mdId += 1;
  return `md${mdId}`;
}

const indentOf = (line: string): number =>
  (line.match(/^\s*/)?.[0] ?? "").replace(/\t/g, "    ").length;

/** Only a bare fence of the same character, at least as long, closes a code block. */
function closesFence(line: string, fence: string): boolean {
  const close = line.match(/^\s*(`{3,}|~{3,})\s*$/)?.[1];
  return !!close && close[0] === fence[0] && close.length >= fence.length;
}

/** The level of the heading that line `i` is by the line of `=` or `-` under it. Only a line that stands
 *  alone counts: under a paragraph, `---` is mostly meant as a rule. */
function underlinedLevel(lines: string[], i: number): number {
  if (lines[i - 1]?.trim() || /^(\s{4}|\s*([-*+>|]|\d+[.)]\s))/.test(lines[i])) return 0;
  const under = /^ {0,3}(=+|--+)\s*$/.exec(lines[i + 1] ?? "")?.[1];
  return under ? (under[0] === "=" ? 1 : 2) : 0;
}

/** Takes the comments that begin on line `i` out of `lines`, over as many lines as they run. One that is not
 *  closed, or that stands in inline code or behind a backslash, is text. False when nothing further on
 *  closes one, so that a file full of them isn't searched to its end each time. */
function dropComments(lines: string[], i: number): boolean {
  let from = 0;
  for (;;) {
    const start = lines[i].indexOf("<!--", from);
    if (start < 0) return true;
    const before = lines[i].slice(0, start);
    from = start + 4;
    if (before.endsWith("\\") || (before.match(/`+/g)?.length ?? 0) % 2 === 1) continue;
    let end = i;
    let close = lines[i].indexOf("-->", from);
    while (close < 0 && ++end < lines.length) close = lines[end].indexOf("-->");
    if (close < 0) return false;
    const rest = lines[end].slice(close + 3);
    for (let k = i + 1; k <= end; k++) lines[k] = "";
    lines[i] = before + rest;
    from = start;
  }
}

/** A topic's text, with what `toMarkdown` put a backslash before. */
const plain = (s: string) => s.trim().replaceAll("\\<!--", "<!--");

export function fromMarkdown(md: string): MindMapDoc {
  mdId = 0;
  const root: MapNode = { id: "root", topic: "Untitled map", children: [] };
  let h1Seen = false;
  // headings[level] = the node for that markdown heading level (1-based; headings[1] === root).
  // Used so deeper headings (##, ###) nest correctly — this is what Markmap + real outlines need.
  const headings: MapNode[] = [];
  headings[1] = root;
  // `section` is the node bullets currently hang under (the deepest heading, or the root).
  let section: MapNode = root;
  // The open bullets within the section, outermost first. Nesting compares indents rather than
  // dividing by a fixed step, because files use 2, 3 or 4 spaces (or tabs) per level.
  let bullets: { node: MapNode; indent: number }[] = [];
  let fence: string | null = null; // the open code fence's marker
  let open: MapNode | null = null; // the bullet on the line above, whose text may go on

  const lines = splitLines(md);
  const counts = listCounter();
  let comments = true;
  for (const i of lines.keys()) {
    if (!fence && comments) comments = dropComments(lines, i);
    const raw = lines[i];
    // A fenced code block's lines are code: a "# comment" in one is not a heading.
    if (fence) {
      // Closed only by a bare fence of the same character, at least as long.
      if (closesFence(raw, fence)) fence = null;
      continue;
    }
    // (A backtick in what follows a ``` makes the line inline code, not a fence.)
    fence = raw.match(/^\s*(?:(?:[-*+]|\d+[.)])\s+)?(`{3,}(?=[^`]*$)|~{3,})/)?.[1] ?? null;
    // On a bullet it is a code block only if it closes within that item. If not it is a topic that starts
    // with those characters, and taking it for a fence would drop every topic after it.
    if (fence && /^\s*[-*+\d]/.test(raw)) {
      const item = indentOf(raw);
      let closed = false;
      for (let j = i + 1; j < lines.length && !closed; j++) {
        if (lines[j].trim() !== "" && indentOf(lines[j]) <= item) break; // the next item
        closed = closesFence(lines[j], fence);
      }
      if (!closed) fence = null;
    }
    const above: MapNode | null = open;
    open = null;
    if (fence || !raw.trim()) continue;

    const heading = raw.match(/^(#{1,6})\s+(.*)$/);
    const level = heading ? heading[1].length : underlinedLevel(lines, i);
    if (level) {
      const text = heading
        ? heading[2]
            .trim()
            .replace(/(^|\s)#+$/, "")
            .trim()
        : raw.trim();
      if (level === 1 && !h1Seen) {
        // The first H1 names the root rather than creating a child.
        h1Seen = true;
        if (text) root.topic = plain(text);
        headings.length = 2; // keep [_, root]
        section = root;
        bullets = [];
        continue;
      }
      // Any other heading becomes a node under the nearest shallower heading.
      let parentLevel = level - 1;
      while (parentLevel >= 1 && !headings[parentLevel]) parentLevel -= 1;
      const node: MapNode = { id: nextId(), topic: plain(text), children: [] };
      (headings[parentLevel] ?? root).children.push(node);
      headings[level] = node;
      headings.length = level + 1; // forget any deeper headings
      section = node;
      bullets = [];
      continue;
    }

    const bullet = raw.match(/^\s*(?:[-*+]|(\d+)[.)])(?:\s+(.*))?$/);
    if (isRule(raw)) continue;
    if (!bullet) {
      // A long bullet broken over several lines, not a table, quote, tag or picture under it.
      if (above && !/^\s*([|>=<]|!\[)/.test(raw)) {
        above.topic = `${above.topic} ${plain(raw)}`.trim();
        open = above;
      }
      continue;
    }

    const indent = indentOf(raw);
    const isText = bullet[1] !== undefined && !counts(bullet[1], indent);
    const node: MapNode = {
      id: nextId(),
      topic: plain(isText ? raw : (bullet[2] ?? "")).replace(/^\\(?=[-*_]+[-*_ ]*$)/, ""),
      children: [],
    };
    while (bullets.length > 0 && bullets[bullets.length - 1].indent >= indent) bullets.pop();
    (bullets[bullets.length - 1]?.node ?? section).children.push(node);
    bullets.push({ node, indent });
    open = node;
  }

  return {
    schemaVersion: 1,
    id: nextId(),
    title: root.topic,
    root,
    meta: { source: "markdown" },
  };
}
