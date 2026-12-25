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
  const prefix = (id: string) => {
    const n = numbers?.get(id);
    return n ? `${n} ` : "";
  };
  // A branch by itself has a number too.
  const lines = [`# ${prefix(doc.root.id)}${title(doc.root.topic)}`];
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
/** A line that opens a code fence. (A backtick in what follows a ``` makes it inline code instead.) */
const FENCE = /^\s*(?:(?:[-*+]|\d+[.)])\s+)?(`{3,}(?=[^`]*$)|~{3,})/;

/** A line that begins a list item or a heading. */
const ITEM = /^\s*(?:[-*+]|\d+[.)]|#{1,6})(?:\s|$)/;

/** The lines whose bullet opens a code fence that closes within that item; and for an indented fence that
 *  doesn't, the line where the next item or heading ends it. Worked out from the last line up, so that no line
 *  is read again for each one above it. */
function readFences(lines: string[]): { closed: Set<number>; endAt: Map<number, number> } {
  const closed = new Set<number>();
  const endAt = new Map<number, number>();
  const items: { line: number; indent: number }[] = []; // items and headings, nearest and deepest last
  const starts: { line: number; indent: number }[] = []; // nearest last
  const closers: { line: number; mark: string }[] = []; // nearest last, each longer than those after it
  for (let i = lines.length - 1; i >= 0; i--) {
    const raw = lines[i];
    if (!raw.trim()) continue;
    const indent = indentOf(raw);
    while (starts.length && starts[starts.length - 1].indent > indent) starts.pop();
    const fence = raw.match(FENCE)?.[1];
    const close = fence && closers.findLast((c) => c.mark.startsWith(fence))?.line;
    if (fence && ITEM.test(raw)) {
      if (close && close < (starts[starts.length - 1]?.line ?? lines.length)) closed.add(i);
    } else if (fence) {
      const next = items.findLast((item) => item.indent < indent)?.line;
      if (next && !(close && close < next)) endAt.set(i, next);
    }
    starts.push({ line: i, indent });
    if (ITEM.test(raw)) {
      while (items.length && items[items.length - 1].indent >= indent) items.pop();
      items.push({ line: i, indent });
    }
    const mark = raw.match(/^\s*(`{3,}|~{3,})\s*$/)?.[1];
    if (mark) {
      const kept = closers.filter((c) => !mark.startsWith(c.mark));
      closers.splice(0, closers.length, ...kept, { line: i, mark });
    }
  }
  return { closed, endAt };
}

function closesFence(line: string, fence: string): boolean {
  const close = line.match(/^\s*(`{3,}|~{3,})\s*$/)?.[1];
  return !!close && close[0] === fence[0] && close.length >= fence.length;
}

/** The level of the heading that line `i` is by the line of `=` or `-` under it. Only a line that stands
 *  alone, or right `below` another heading, counts: under a paragraph, `---` is mostly meant as a rule. */
function underlinedLevel(lines: string[], i: number, below: boolean): number {
  if ((!below && lines[i - 1]?.trim()) || /^(\s{4}|\s*([-*+>|]|=+\s*$|\d+[.)]\s))/.test(lines[i]))
    return 0;
  const under = /^ {0,3}(=+|--+)\s*$/.exec(lines[i + 1] ?? "")?.[1];
  return under ? (under[0] === "=" ? 1 : 2) : 0;
}

/** Whether a line goes on with the paragraph above it. */
const goesOn = (line = "") =>
  line.trim() !== "" && !/^\s*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|```|~~~|[>|])/.test(line);

/** Takes comments out of `lines`, from the line it is called with on. One that begins a line or a list item may run over
 *  any number of lines, another only to the end of its paragraph. A comment that is not closed, or that stands
 *  in inline code or behind a backslash, is text. Each line is searched once, however many begin there. */
function commentDropper(lines: string[]): (i: number) => void {
  const last = lines.findLastIndex((line) => line.includes("-->"));
  let noneTo = -1; // no comment closes on the lines up to here
  return (i) => {
    if (i > last || !lines[i].includes("<!--")) return;
    const kept: string[] = [];
    let row = i;
    let text = lines[i];
    let lastHere = text.lastIndexOf("-->");
    let at = 0;
    let ticks = 0;
    let first = true; // nothing but comments so far, or the mark of a list item
    for (;;) {
      const start = text.indexOf("<!--", at);
      const before = start < 0 ? text.slice(at) : text.slice(at, start);
      kept.push(before);
      if (start < 0) break;
      ticks += before.match(/`+/g)?.length ?? 0;
      first &&= /^\s*(?:(?:[-*+]|\d+[.)])\s+)?$/.test(before);
      let close = -1;
      let end = row;
      if (ticks % 2 === 0 && !before.endsWith("\\")) {
        if (lastHere >= start + 4) close = text.indexOf("-->", start + 4);
        else if (first || noneTo <= row) {
          while (close < 0 && end < last && (first || goesOn(lines[end + 1]))) {
            end += 1;
            close = lines[end].indexOf("-->");
          }
          if (close < 0) noneTo = Math.max(end, row + 1);
        }
      }
      if (close < 0) {
        kept.push("<!--");
        first = false;
        at = start + 4;
        continue;
      }
      if (end > row) {
        text = lines[end];
        lastHere = text.lastIndexOf("-->");
        lines.fill("", row + 1, end + 1);
        row = end;
      }
      at = close + 3;
    }
    lines[i] = kept.join("");
  };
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
  const fences = readFences(lines);
  let fenceEnd: number | undefined;
  let headed = -2; // the last line of the latest heading
  const counts = listCounter();
  const dropComments = commentDropper(lines);
  for (const i of lines.keys()) {
    if (i === fenceEnd) fence = null;
    if (!fence) dropComments(i);
    const raw = lines[i];
    // A fenced code block's lines are code: a "# comment" in one is not a heading.
    if (fence) {
      // Closed only by a bare fence of the same character, at least as long.
      if (closesFence(raw, fence)) fence = null;
      continue;
    }
    fence = raw.match(FENCE)?.[1] ?? null;
    // On a bullet it is a code block only if it closes within that item. If not it is a topic that starts
    // with those characters, and taking it for a fence would drop every topic after it.
    if (fence && ITEM.test(raw) && !fences.closed.has(i)) fence = null;
    fenceEnd = fences.endAt.get(i);
    const above: MapNode | null = open;
    open = null;
    if (fence || !raw.trim()) continue;

    // Up to three spaces in from the text around it, which in a list item is that of the item.
    const indent = indentOf(raw);
    const item = bullets.findLast((b) => b.indent + 2 <= indent);
    const line = item && indent <= item.indent + 5 ? raw.trimStart() : raw;
    const heading = line.match(/^ {0,3}(#{1,6})\s+(.*)$/);
    const under = line === raw ? lines[i + 1] : lines[i + 1]?.trimStart();
    const level = heading
      ? heading[1].length
      : underlinedLevel([lines[i - 1] ?? "", line, under ?? ""], 1, headed === i - 1);
    if (level) {
      headed = heading ? i : i + 1;
      const text = heading
        ? heading[2]
            .trim()
            .replace(/(^|\s)#+$/, "")
            .trim()
        : raw.trim();
      // Within a list item it is a topic there, over what follows it at the same indent: the list goes on after.
      if (item) {
        while (bullets[bullets.length - 1].indent >= indent - 0.5) bullets.pop();
        const node: MapNode = { id: nextId(), topic: plain(text), children: [] };
        bullets[bullets.length - 1].node.children.push(node);
        bullets.push({ node, indent: indent - 0.5 });
        continue;
      }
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

    const isText = bullet[1] !== undefined && !counts(bullet[1], indent);
    const node: MapNode = {
      id: nextId(),
      topic: plain(isText ? raw : (bullet[2] ?? "")).replace(/^\\(?=[-*_][-*_ ]*$)/, ""),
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
