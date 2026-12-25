import type { MapNode } from "../model/types";
import { isRule, listCounter, splitLines } from "./lines";

// Parse a pasted text block into a forest of topics — the "Paste text → map" capture path.
// Forgiving by design, because people paste all sorts of outlines:
//   - Markdown headings (#, ##, ###…) → depth from the heading level
//   - bullet lists (-, *, +, •, ‣, ◦) and numbered lists (1. / 1)) → depth from indentation
//   - plain indented lines (spaces or tabs) → depth from indentation
// A unified stack key (`#`-count for headings; 100 + indent-width for everything else) keeps list
// items nested under the nearest heading while ordering headings and list items each among
// themselves. Pure + deterministic (counter ids) so it's unit-testable; the graft op re-ids.

let pid = 0;
function nextId(): string {
  pid += 1;
  return `p${pid}`;
}

const CODE_SLOT = "\uE000";

/** `text` without its markdown emphasis. Not the signs in "2 * 3 * 4" or "2*3*4", nor the ones in A__B__C. */
const dropEmphasis = (text: string): string =>
  text
    .replace(/(^|[^\p{L}\p{N}*])\*(?![\s*])([^*]*[^*\s])\*(?![\p{L}\p{N}*])/gu, "$1$2") // first, as it can sit inside bold
    .replace(/\*\*(?!\s)([^*]*[^*\s])\*\*/g, "$1")
    .replace(/(^|[^\p{L}\p{N}_/])__(?!\s)([^_]*[^_\s])__(?![\p{L}\p{N}_/])/gu, "$1$2")
    .replace(/(^|[^\p{L}\p{N}])\*(?!\s)([^*]*[^*\s])\*(?![\p{L}\p{N}])/gu, "$1$2");

// Inline-markdown shorthand on a single outline line (after the heading/list marker is stripped):
//   - `[ ] task` / `[x] done`  → a task at 0% / 100% (the leading `- ` was already removed upstream)
//   - `[text](url)` spanning the whole line → topic text + a hyperlink (safe http(s)/mailto/tel only)
//   - `**bold**` / `*italic*` / `` `code` `` → captured as plain topic text (markers dropped)
// Pure; keeps the paste path forgiving without a full markdown parser.
export function parseMdShorthand(body: string): {
  topic: string;
  hyperlink?: string;
  task?: { progress: number };
} {
  let topic = body;
  let task: { progress: number } | undefined;
  let hyperlink: string | undefined;
  const cb = topic.match(/^\[([ xX])\](?:\s+(.*))?$/);
  if (cb) {
    task = { progress: cb[1].toLowerCase() === "x" ? 1 : 0 };
    topic = (cb[2] ?? "").trim();
  }
  const link = topic.match(/^\[([^\]]+)\]\((\S+)\)$/);
  if (link && /^(https?:\/\/|mailto:|tel:)/i.test(link[2])) {
    hyperlink = link[2];
    topic = link[1].trim();
  }
  // Code is taken as it is: set aside, one character in its place, until the emphasis around it is gone.
  const code: string[] = [];
  topic = topic.replaceAll(CODE_SLOT, "").replace(/`([^`]+)`/g, (_, span: string) => {
    code.push(span);
    return CODE_SLOT;
  });
  topic = dropEmphasis(topic).replaceAll(CODE_SLOT, () => code.shift() ?? "");
  return { topic, hyperlink, task };
}

export function parseOutline(text: string): MapNode[] {
  pid = 0;
  const forest: MapNode[] = [];
  const stack: { node: MapNode; key: number }[] = [];
  const counts = listCounter();

  for (const raw of splitLines(text)) {
    if (!raw.trim() || isRule(raw) || /^\s*={2,}\s*$/.test(raw)) continue; // also a heading's underline
    if (raw.includes("|") && raw.includes("-") && /^[\s|:-]+$/.test(raw)) continue; // or under a table's head
    const m = raw.match(/^(\s*)(.*)$/);
    const indentStr = m?.[1] ?? "";
    let body = (m?.[2] ?? "").trim();

    const indent = indentStr.replace(/\t/g, "  ").length;
    let key: number;
    const heading = body.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      // # = 1, ## = 2, … but in a list item it stays there, over what follows it at the same indent.
      const item = stack.some((row) => row.key >= 100 && row.key + 2 <= 100 + indent);
      key = item ? 100 + indent - 0.5 : heading[1].length;
      body = heading[2]
        .trim()
        .replace(/(^|\s)#+$/, "")
        .trim();
    } else {
      key = 100 + indent; // list/plain lines always sit below any heading
      const number = body.match(/^(\d+)[.)](?:\s|$)/)?.[1];
      const tabbed = /^\S+\t/.test(body); // as Word writes its lists
      const isText = number !== undefined && !counts(number, key) && !tabbed;
      body = (
        isText
          ? body
          : body.replace(
              /^(?:([-*+•‣◦·▪]|\d+[.)])(?:\s+|$)|[o§]\t+|(?:\d+(?:\.\d+)*|[a-z]|[ivx]+)[.)]\t+)/i,
              "",
            )
      ).trim();
    }
    if (!body) continue;

    const md = parseMdShorthand(body);
    if (!md.topic) continue; // e.g. a lone "[x]" with no text
    const node: MapNode = { id: nextId(), topic: md.topic, children: [] };
    if (md.hyperlink) node.hyperlink = md.hyperlink;
    if (md.task) node.task = md.task;
    while (stack.length > 0 && stack[stack.length - 1].key >= key) stack.pop();
    const parent = stack.length > 0 ? stack[stack.length - 1].node : null;
    if (parent) parent.children.push(node);
    else forest.push(node);
    stack.push({ node, key });
  }

  return forest;
}
