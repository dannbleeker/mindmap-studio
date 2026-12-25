import { t } from "../i18n/registry";
import type { MapNode, MindMapDoc } from "../model/types";
import { splitLines } from "./lines";
import { singleTree } from "./singleTree";

// Mermaid `mindmap` <-> canonical model.
//
// Mermaid's mindmap is a text format embedded in Markdown/docs: a `mindmap` header,
// then one node per line, hierarchy by indentation. We export the root as a circle
// (`(("…"))`) and every other node as a square (`["…"]`) with the text quoted so
// parentheses/brackets in topics don't break Mermaid's parser. Import is tolerant:
// it strips any node shape and uses relative indentation to rebuild the tree. Only the
// topic tree round-trips — Mermaid mindmap carries no notes/links/styling.

function escapeMermaid(t: string): string {
  // The ampersand of an existing entity is escaped too, or a topic reading `&quot;` comes back as `"`.
  return t
    .replace(/\r\n?|\n/g, " ")
    .replace(/&(?=(?:amp|quot|lt|gt|nbsp|#\d+);)/g, "&amp;")
    .replace(/</g, "&lt;") // or `<br>` in a topic comes back as a line break
    .replace(/#(?=(?:quot|\d+);)/g, "#35;")
    .replace(/"/g, "&quot;")
    .replace(/^`/, "#96;"); // or the label opens a Markdown string
}

// Mermaid refuses the whole diagram over one label without text.
const label = (topic: string) => escapeMermaid(topic) || " ";

export function toMermaid(doc: MindMapDoc): string {
  const lines = ["mindmap", `  root(("${label(doc.root.topic)}"))`];
  const walk = (node: MapNode, depth: number) => {
    for (const child of node.children) {
      lines.push(`${"  ".repeat(depth)}["${label(child.topic)}"]`);
      walk(child, depth + 1);
    }
  };
  walk(singleTree(doc), 2);
  return `${lines.join("\n")}\n`;
}

// Unwrap a node line's shape + quotes to its plain text. Handles ((circle)), {{hexagon}}, ))bang((, )cloud(,
// [square], (round) and a leading optional id, then strips surrounding quotes and decodes
// the entities: HTML's, and Mermaid's own (#quot; and #35;).
const ID = '^[^\\s()[\\]{}"]*'; // in any script
const SHAPES = [
  "\\(\\(([\\s\\S]*)\\)\\)$",
  "\\{\\{([\\s\\S]*)\\}\\}$",
  "\\)\\)([\\s\\S]*)\\(\\($", // ))bang((
  "\\)([\\s\\S]*)\\($", // )cloud(
  "\\[([\\s\\S]*)\\]$",
  "\\(([\\s\\S]*)\\)$",
].map((shape) => new RegExp(ID + shape));

function matchShape(text: string): RegExpExecArray | null {
  for (const shape of SHAPES) {
    const match = shape.exec(text);
    if (match) return match;
  }
  return null;
}

/** The line up to a `%%` that follows a space outside quotes. */
function withoutComment(text: string): string {
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') quoted = !quoted;
    else if (!quoted && text.startsWith("%%", i) && /\s/.test(text[i - 1] ?? "")) {
      return text.slice(0, i).trim();
    }
  }
  return text;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", nbsp: " " };

function parseNodeText(line: string): string {
  const t = line.trim();
  const shape = matchShape(withoutComment(t)) ?? matchShape(t);
  let inner = shape ? shape[1] : t;
  inner = inner.trim().replace(/^"([\s\S]*)"$/, "$1");
  // A "`Markdown string`": its emphasis is formatting, not text.
  const markdown = /^`([^`]*)`$/.exec(inner);
  if (markdown) inner = markdown[1].replace(/(\*\*|__|\*|\b_)(?=\S)([^*_]*[^*_\s])\1/g, "$2");
  return inner
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/&(amp|lt|gt|nbsp);|[&#]quot;|&?#(\d{1,6});/g, (_, name?: string, code?: string) =>
      code ? String.fromCodePoint(Number(code)) : name ? ENTITIES[name] : '"',
    )
    .trim();
}

const OTHER_DIAGRAM =
  /^\s*(?:(?:graph|flowchart(?:-elk)?)\s+(?:TB|TD|BT|RL|LR)\b.*|(?:sequence|class|state|er|requirement)Diagram(?:-v2)?|gantt|pie(?:\s+(?:showData|title\b.*))?|journey|gitGraph(?:\s+(?:LR|TB|BT))?\s*:?|timeline|quadrantChart|(?:xychart|sankey|block|packet|architecture)(?:-beta)?(?:\s+horizontal)?|(?:treemap|radar)-beta|zenuml|C4\w+|kanban)\s*;?\s*(?:%%.*)?$/;

/** The first line that isn't blank, a comment, the front matter or the code fence it was copied with. */
function firstLine(lines: string[]): string {
  let frontMatter = false;
  let directive = false; // %%{init: …}%% can go on over several lines
  for (const line of lines) {
    if (/^\s*%%\{/.test(line)) directive = true;
    if (directive) {
      directive = !line.includes("}%%");
      continue;
    }
    if (/^\s*---\s*$/.test(line)) frontMatter = !frontMatter;
    else if (!frontMatter && line.trim() && !/^\s*(?:%%|```)/.test(line)) return line;
  }
  return "";
}

let mmId = 0;

export function fromMermaid(text: string): MindMapDoc {
  mmId = 0;
  const lines = splitLines(text);
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim().match(/^mindmap(\s|$)/i)) {
      start = i + 1;
      break;
    }
  }
  // Any other diagram has nothing to make topics of. Lines without a header are taken for a mindmap's.
  if (start === 0 && OTHER_DIAGRAM.test(firstLine(lines))) throw new Error(t("io.err.notMermaid"));
  const stack: { indent: number; node: MapNode }[] = [];
  let root: MapNode | null = null;
  let unclosed = false;
  for (let i = start; i < lines.length; i++) {
    let raw = lines[i];
    // A Markdown string can go on over several lines.
    if (!unclosed && /[[({)]"`/.test(raw) && !/"[\])}(]+\s*$/.test(raw)) {
      let end = i + 1;
      while (end < lines.length && !/`"[\])}(]+\s*$/.test(lines[end])) end += 1;
      unclosed = end === lines.length; // and so is every later one
      if (!unclosed) {
        raw = [raw, ...lines.slice(i + 1, end + 1).map((line) => line.trim())].join("\n");
        i = end;
      }
    }
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("%%")) continue; // blank / comment
    if (/^`{3,}$/.test(trimmed)) break; // the end of the code block it was copied with
    if (trimmed.startsWith("::")) continue; // ::icon(…) / :::class decorators belong to the previous node
    // An empty topic (`root(("")))`, `[""]`) is still a node: skipping it shifted the first child
    // into the root and re-parented the empty node's children.
    const topic = parseNodeText(raw);
    const indent = raw.length - raw.trimStart().length;
    mmId += 1;
    const node: MapNode = { id: `mm${mmId}`, topic, children: [] };
    if (!root) {
      root = node;
      stack.push({ indent, node });
      continue;
    }
    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
    const parent = stack[stack.length - 1]?.node ?? root;
    parent.children.push(node);
    stack.push({ indent, node });
  }
  if (!root) throw new Error(t("io.err.notMermaid"));
  return {
    schemaVersion: 1,
    id: `mm${mmId + 1}`,
    title: root.topic,
    root,
    meta: { source: "mermaid" },
  };
}
