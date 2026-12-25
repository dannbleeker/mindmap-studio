// Render a small, safe Markdown subset for note previews. HTML is escaped first,
// then a handful of inline/block transforms are applied — so user notes can't
// inject markup. Pure + deterministic (unit-tested); the Notes panel feeds the
// result to dangerouslySetInnerHTML.

import { withoutLastBreaks } from "./io/lines";

/** The words of a text: what stands between spaces, but not the signs of a list or a table. Pure. */
export function countWords(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}\p{M}]/u.test(w) && !/^\[x\]$/i.test(w))
    .length;
}

/** Word + character counts for a note string — the inspector's per-node facts line. Pure. */
export function noteCounts(text: string): { words: number; chars: number } {
  return { words: countWords(text), chars: text.length };
}

function escapeHtml(s: string): string {
  // Quotes MUST be escaped too: the link transform drops the matched URL into a
  // double-quoted href="…", so a `"` in a markdown link would otherwise break
  // out of the attribute and inject live markup (e.g. an event handler). This
  // runs first on the whole note, so no user character survives as a raw quote.
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Private-use characters that stand in for already-generated HTML (and for an escaped table pipe)
// while the remaining text is transformed. Stripped from the note first, so a note can't forge one.
const SLOT_OPEN = "\uE000";
const SLOT_CLOSE = "\uE001";
const ESCAPED_PIPE = "\uE002";
/** A line break within a code block, out of reach of the clean-ups on the rest of a serialised note. */
const CODE_BREAK = "\uE003";
/** A star with a space on either side, which is one ("2 * 3") and marks nothing. */
const LONE_STAR = "\uE004";

// What a URL may hold. Its own parentheses count when they pair up, as in …/wiki/Mind_(map); one that
// opens and never closes is plain text.
// The lengths are capped (an inlined picture's apart, which has no such ambiguity): each `[` or `(` starts a
// new search, and unbounded ones over a long line of them would hang the app.
const URL_REST = String.raw`(?:[^()\s]|\([^()\s]*\)|\((?![^()\s]*\))){1,2048}`;
const DATA_IMAGE = String.raw`data:image\/(?:[^()\s]|\([^()\s]*\))+`;
const IMAGE_URL = String.raw`https?:\/\/${URL_REST}|${DATA_IMAGE}`;
const ALT = String.raw`[^\]]{0,1000}`;
// One pass over everything that carries verbatim text or an attribute, leftmost match first:
//   `code` · ![alt](url) · [label](http(s) or mailto url) · [label](#node=… / #map=…)
// Only http(s), mailto, data:image and in-app targets match, so no javascript:/other-scheme injection. A link
// label may hold bracket pairs ("[1]", or a linked picture's own), which don't end the label.
const TOKEN = new RegExp(
  [
    "`([^`]+)`",
    String.raw`!\[(${ALT})\]\((${IMAGE_URL})\)`,
    // An inlined picture in the label counts as one unit, so that its length doesn't use up the cap.
    String.raw`\[((?:!\[${ALT}\]\(${DATA_IMAGE}\)|(?!!\[${ALT}\]\(data:image)(?:\[[^[\]]{0,1000}\]|[^[\]])){1,2000})\]\((https?:\/\/${URL_REST}|mailto:${URL_REST}|#(?:node|map)=${URL_REST})\)`,
  ].join("|"),
  "gi", // a phone's keyboard makes it Https://
);

// The generated tags are swapped for slots and put back last. Transforming them in place would let a
// later pattern match *inside* an attribute (a link in an image's alt text used to close the alt="…"
// and turn the rest of its URL into live attributes), and would mangle `*` / `==` in URLs and code.
function inlineHtml(s: string, inLink = false): string {
  const slots: string[] = [];
  const open = new Map<string, boolean>(); // whether the sign that opened stands inside a word
  const keep = (html: string) => `${SLOT_OPEN}${slots.push(html) - 1}${SLOT_CLOSE}`;
  return s
    .replace(TOKEN, (_match, code, alt, src, label, href) => {
      if (code !== undefined) return keep(`<code>${code}</code>`);
      if (src !== undefined) {
        if (/^data:/i.test(src)) return keep(`<img src="${src}" alt="${alt}" />`);
        // A picture on a server is linked, never loaded: the app's content policy blocks it, and an
        // exported file would call that server each time somebody opens it. The attributes let the
        // editor write it back as a picture; it can't be typed into, as that text would have no place.
        const attrs = `data-img="${src}" data-alt="${alt}" contenteditable="false"`;
        const name = `🖼 ${alt || src}`;
        if (inLink) return keep(`<span ${attrs}>${name}</span>`); // a link can't hold another link
        return keep(
          `<a href="${src}" ${attrs} target="_blank" rel="noopener noreferrer">${name}</a>`,
        );
      }
      // An in-app link is marked with a class so the note view can intercept the click and route it
      // through the canvas, not the browser. (`&` in a `#map=X&node=Y` target is `&amp;` after
      // escaping; the DOM decodes it back on read.)
      const attrs = href.startsWith("#")
        ? 'class="mm-inote-link"'
        : 'target="_blank" rel="noopener noreferrer"';
      return keep(`<a href="${href}" ${attrs}>${inlineHtml(label, true)}</a>`);
    })
    .replace(/(\s)\*(?=\s)/g, `$1${LONE_STAR}`)
    .replace(/\*\*|~~|==/g, (sign, at: number, all: string) => {
      // "x == 1" starts no highlight. It can end one: "==Due: == Friday".
      const spaced = /\s/.test(all[at - 1] ?? "") && /\s/.test(all[at + 2] ?? "");
      const inWord = open.get(sign);
      if (spaced && inWord !== false) return keep(sign);
      if (inWord === undefined) open.set(sign, /[\p{L}\p{N}]/u.test(all[at - 1] ?? ""));
      else open.delete(sign);
      return sign;
    })
    .replace(/\*\*((?:[^*]|\*[^*]+\*)+)\*\*/g, "<strong>$1</strong>")
    .replace(/~~((?:[^~]|~(?!~))+)~~/g, "<del>$1</del>")
    .replace(/==((?:[^=]|=(?!=))+)==/g, "<mark>$1</mark>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replaceAll(LONE_STAR, "*")
    .replace(/\uE000(\d+)\uE001/g, (_match, i) => slots[Number(i)]);
}

/** A `| a | b |` table row (after escaping). */
function isTableRow(line: string): boolean {
  return /^\|(.+)\|$/.test(line.trim());
}

/** The `| --- | :-: |` separator row under a table header. */
function isTableSeparator(line: string): boolean {
  const t = line.trim();
  return /^\|[\s:|-]+\|$/.test(t) && t.includes("-");
}

/** Split a `| a | b |` row into trimmed, inline-rendered cells. `\\|` is a literal pipe (what
 *  serializeTable writes), not a cell boundary. */
function tableCells(line: string, inline: (s: string) => string): string[] {
  return line
    .trim()
    .replace(/\\\|/g, ESCAPED_PIPE)
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => inline(c.trim().replaceAll(ESCAPED_PIPE, "|")));
}

export function renderNote(md: string): string {
  const inline = (s: string) => inlineHtml(s);
  const lines = escapeHtml(md.replace(/[\uE000-\uE004]/g, "")).split(/\r\n?|\n/);
  const out: string[] = [];
  let listType: "ul" | "ol" | null = null;
  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = null;
    }
  };
  let expected = 1; // the number of the next item
  let written = 1; // the number written at the last one
  const openList = (type: "ul" | "ol", number = 1) => {
    // A number out of turn keeps its value ("24. december", then "31. december"): it starts a list of its
    // own, marked as following the last one without an empty line. Markdown's "1. 1. 1." counts up.
    const follows = listType === type;
    if (type === "ol" && follows && number !== expected && !(number === 1 && written === 1))
      closeList();
    if (listType !== type) {
      closeList();
      const start = number === 1 ? "" : ` start="${number}"`;
      out.push(`<${type}${start}${follows ? " data-tight" : ""}>`);
      listType = type;
      expected = number;
    }
    expected++;
    written = number;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    // A ```fenced``` code block: everything until the closing fence is emitted verbatim (already
    // escaped), with no inline transforms. An unterminated fence runs to the end of the note. A backtick
    // after the opening ones makes the line inline code, and only a bare fence, as long, closes.
    const fence = line.match(/^\s*(`{3,})([^`]*)$/);
    if (fence) {
      closeList();
      const code: string[] = [];
      const isClose = (l: string) => /^`+$/.test(l) && l.length >= fence[1].length;
      i++;
      while (i < lines.length && !isClose(lines[i].trim())) {
        code.push(lines[i]);
        i++;
      }
      const name = fence[2].trim().split(/\s/, 1)[0];
      const lang = name ? ` class="language-${name}"` : "";
      out.push(`<pre><code${lang}>${code.join("\n")}</code></pre>`); // outer ++ skips the closing fence
      continue;
    }
    // A GitHub-style pipe table: a header row immediately followed by a `---` separator, then any
    // number of body rows. Consumed as a block here (it spans lines, unlike the inline transforms).
    if (isTableRow(line) && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      closeList();
      const headCells = tableCells(line, inline);
      out.push("<table><thead><tr>");
      for (const c of headCells) out.push(`<th>${c}</th>`);
      out.push("</tr></thead><tbody>");
      i += 2; // skip the header + separator rows
      while (i < lines.length && isTableRow(lines[i].trimEnd())) {
        out.push("<tr>");
        for (const c of tableCells(lines[i].trimEnd(), inline)) out.push(`<td>${c}</td>`);
        out.push("</tr>");
        i++;
      }
      i--; // the outer loop will ++ past the last consumed row
      out.push("</tbody></table>");
      continue;
    }
    const heading = line.match(/^(#{1,3})\s+([\s\S]*)$/);
    // A task / checklist item ("- [ ] todo" / "- [x] done") — checked before the plain bullet so the
    // checkbox marker isn't swallowed into the item text.
    const task = line.match(/^[-*]\s+\[([ xX])\]\s+([\s\S]*)$/);
    const bullet = line.match(/^[-*]\s+([\s\S]*)$/);
    const numbered = line.match(/^(0|[1-9]\d{0,8})\.\s+([\s\S]*)$/);
    if (heading) {
      closeList();
      const level = heading[1].length;
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
    } else if (task) {
      openList("ul");
      const checked = task[1].toLowerCase() === "x";
      out.push(
        `<li><input type="checkbox" disabled${checked ? " checked" : ""}> ${inline(task[2])}</li>`,
      );
    } else if (bullet) {
      openList("ul");
      out.push(`<li>${inline(bullet[1])}</li>`);
    } else if (numbered) {
      openList("ol", Number(numbered[1]));
      out.push(`<li>${inline(numbered[2])}</li>`);
    } else if (line.trim() === "") {
      closeList();
    } else {
      closeList();
      out.push(`<p>${inline(line)}</p>`);
    }
  }
  closeList();
  return out.join("\n");
}

// Serialise the Notes editor's HTML back to the markdown subset renderNote understands — the inverse
// of renderNote, so the WYSIWYG editor stores plain markdown (keeping every export/search/presentation
// path that reads `note` as markdown working). Walks the DOM rather than regexing HTML so it tolerates
// the tag soup execCommand emits (b/strong, i/em, s/strike/del, ul/ol/li, h1-3, p/div, br, a).
const BLOCK_TAG = /^(?:P|DIV|H[1-6]|UL|OL|PRE|TABLE|BLOCKQUOTE)$/;

function serializeChildren(node: Node): string {
  let s = "";
  let last = ""; // its last character: looking that up in a long text, at every block, is slow
  for (const child of node.childNodes) {
    const part = serializeNode(child);
    if (
      last === "\n" &&
      part &&
      child.nodeName === "OL" &&
      (child as Element).hasAttribute("data-tight")
    )
      s = `${withoutLastBreaks(s)}\n`;
    // The browser leaves the first line typed into an empty note bare, with the next one in a block.
    if (part && s && last !== "\n" && last !== "\uE003" && BLOCK_TAG.test(child.nodeName))
      s += "\n\n";
    s += part;
    last = part.at(-1) ?? last;
  }
  return s;
}

/** Apply inline markup to each line of `inner` that has text: markdown's markers don't span lines. */
function perLine(inner: string, wrap: (line: string) => string): string {
  return inner
    .split("\n")
    .map((line) => (line.trim() ? wrap(line) : line))
    .join("\n");
}

// Spaces at the ends stay outside the markers: "** Friday**" would be plain text.
const markLines = (inner: string, marker: string) =>
  perLine(inner, (line) => {
    const text = line.trim();
    const [before, after] = line.split(text);
    return `${before}${marker}${text}${marker}${after}`;
  });

/** A URL that can stand inside `(…)`: parentheses that don't pair up are percent-encoded. */
export function linkUrl(url: string): string {
  if (!/[()]/.test(url.replace(/\([^()\s]*\)/g, ""))) return url;
  return url.replace(/\(/g, "%28").replace(/\)/g, "%29");
}

/** A label that can stand inside `[…]`: brackets that don't pair up become parentheses. */
export function pairedBrackets(label: string): string {
  if (!/[[\]]/.test(label.replace(/\[[^[\]]*\]/g, ""))) return label;
  return label.replace(/\[/g, "(").replace(/\]/g, ")");
}

function imageMarkdown(alt: string | null, src: string | null): string {
  const text = (alt ?? "").replace(/\[/g, "(").replace(/\]/g, ")");
  return `![${text}](${linkUrl(src ?? "")})`;
}

function serializeList(listEl: Element, ordered: boolean): string {
  let s = "";
  let i = Number(listEl.getAttribute("start") ?? 1);
  for (const li of listEl.childNodes) {
    if (li.nodeType === 1 && (li as Element).tagName.toLowerCase() === "li") {
      // A checklist item carries a checkbox — emit "- [ ]" / "- [x]" and drop the input from the text
      // (remove it from this throwaway DOM copy so serializeChildren doesn't render it).
      const checkbox = !ordered
        ? ((li as Element).querySelector('input[type="checkbox"]') as HTMLInputElement | null)
        : null;
      checkbox?.remove();
      const text = serializeChildren(li).trim();
      if (!text) continue; // a marker alone would come back as text
      const bullet = checkbox ? `- [${checkbox.checked ? "x" : " "}]` : "-";
      // An item is one line: the others become items too, unless they are (a list or table inside it).
      for (const line of text.split("\n").filter((l) => l.trim())) {
        const whole = s && line !== text && /^(?:[-*]|\d+\.|\|)\s/.test(line);
        s += `${whole ? "" : `${ordered ? `${i++}.` : bullet} `}${line}\n`;
      }
    }
  }
  return s;
}

// Serialise a <table> back to a GitHub-style pipe table (header row + `---` separator + body rows).
// Tolerant of the markup execCommand / paste produce: it reads every <tr> and its td/th cells.
function serializeTable(table: Element): string {
  // Its own rows: those of a table inside a cell come with the cell.
  const rows = Array.from(table.querySelectorAll("tr")).filter((r) => r.closest("table") === table);
  if (rows.length === 0) return "";
  const cellsOf = (tr: Element) =>
    Array.from(tr.children)
      .filter((c) => ["td", "th"].includes(c.tagName.toLowerCase()))
      // collapse any inner newlines + escape pipes so a cell can't break the row structure
      .map((c) =>
        serializeChildren(c)
          .trim()
          .replace(/[\s\uE003]+/g, (gap) => (/[\n\uE003]/.test(gap) ? " " : gap))
          .replace(/\|/g, "\\|"),
      );
  const header = cellsOf(rows[0]);
  const md = [
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...rows.slice(1).map((tr) => `| ${cellsOf(tr).join(" | ")} |`),
  ];
  return `${md.join("\n")}\n\n`;
}

function serializeNode(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? ""; // text
  if (node.nodeType !== 1) return "";
  const el = node as Element;
  if (el.tagName.toLowerCase() === "img")
    return imageMarkdown(el.getAttribute("alt"), el.getAttribute("src"));
  if (el.hasAttribute("data-img"))
    return imageMarkdown(el.getAttribute("data-alt"), el.getAttribute("data-img"));
  if (el.tagName.toLowerCase() === "table") return serializeTable(el);
  // A code block: take the raw text (don't recurse — the inner <code> would become inline `code`).
  if (el.tagName.toLowerCase() === "pre") {
    for (const br of Array.from(el.querySelectorAll("br"))) br.replaceWith("\n"); // textContent skips them
    const text = withoutLastBreaks(el.textContent ?? "");
    if (!text.trim()) return "";
    const lang = el.querySelector("code")?.className.match(/^language-(\S+)/)?.[1] ?? "";
    // Longer than any fence in the code itself, which would otherwise end the block early.
    const longest = Math.max(2, ...[...text.matchAll(/^[ \t]*(`+)/gm)].map((m) => m[1].length));
    const fence = "`".repeat(longest + 1);
    return `${`${fence}${lang}\n${text}\n${fence}`.replaceAll("\n", CODE_BREAK)}\n\n`;
  }
  const inner = serializeChildren(el);
  switch (el.tagName.toLowerCase()) {
    case "strong":
    case "b":
      return markLines(inner, "**");
    case "em":
    case "i":
      return markLines(inner, "*");
    case "del":
    case "s":
    case "strike":
      return markLines(inner, "~~");
    case "mark":
      return markLines(inner, "==");
    case "code":
      // Code shows what is in it as it is: a marker for bold would become part of the text.
      return markLines(
        el.querySelector("b,strong,i,em,s,del,strike,mark,a") ? (el.textContent ?? "") : inner,
        "`",
      );
    case "a": {
      const url = linkUrl(el.getAttribute("href") ?? "");
      return perLine(inner, (line) => `[${pairedBrackets(line)}](${url})`);
    }
    case "h1":
      return inner.trim() ? `# ${inner}\n\n` : "";
    case "h2":
      return inner.trim() ? `## ${inner}\n\n` : "";
    case "h3":
      return inner.trim() ? `### ${inner}\n\n` : "";
    case "ul":
      return `${serializeList(el, false)}\n`;
    case "ol":
      return `${serializeList(el, true)}\n`;
    case "li":
      return inner; // handled by serializeList
    case "br":
      return "\n";
    case "p":
    case "div":
      return `${inner}\n\n`;
    default:
      return inner;
  }
}

export function htmlToNote(html: string): string {
  const div = document.createElement("div");
  div.innerHTML = html;
  return serializeChildren(div)
    .replace(/[ \t\n]+/g, (gap) => {
      const after = gap.lastIndexOf("\n") + 1; // spaces before a newline go
      return gap.slice(0, after).replace(/[ \t]+/g, "") + gap.slice(after);
    })
    .replace(/\n{3,}/g, "\n\n") // collapse blank-line runs
    .replace(/^\n+/, "")
    .trimEnd()
    .replaceAll(CODE_BREAK, "\n");
}
