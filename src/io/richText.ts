// Sanitiser for inline rich-text topics (the React Flow canvas lets you bold/italic/underline
// part of a topic via Ctrl+B/I/U). We keep a tiny allowlist of inline formatting elements +
// safe style props and drop everything else — no library (TipTap/DOMPurify would threaten the
// bundle budget). Mirrors the hand-rolled, DOM-walk approach of io/svgSanitize.ts. Browser/
// jsdom only (DOMParser); unit-tested under jsdom.
//
// `MapNode.topic` always holds the plain-text fallback (search / outline / every io/* exporter
// read it), so rich text is a canvas-only enhancement that never affects the flat formats.

import { withoutLastBreaks } from "./lines";

// Inline formatting elements kept verbatim; everything else is unwrapped (its text survives).
const ALLOWED_TAGS = new Set(["B", "STRONG", "I", "EM", "U", "S", "STRIKE", "SPAN", "BR"]);

// Elements dropped WITH their content (so script/style source never surfaces as visible text).
const DROP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "IFRAME", "OBJECT", "EMBED"]);

// Style declarations kept on a surviving element (e.g. execCommand emits styled spans).
const ALLOWED_STYLE = new Set([
  "font-weight",
  "font-style",
  "text-decoration",
  "text-decoration-line",
  "color",
  "background-color",
]);

const NBSP = String.fromCharCode(160);

// Pasted blocks are unwrapped, but each starts a line of its own: without the break their words would run
// together. A private-use character marks the edges until the markup is put together.
const BLOCK =
  /^(?:P|DIV|H[1-6]|LI|UL|OL|DL|DT|DD|PRE|BLOCKQUOTE|TABLE|COLGROUP|COL|TBODY|THEAD|TFOOT|TR|SECTION|ARTICLE|HR)$/;
const EDGE = "\uE000";

const isBlock = (n: Node | null): boolean => !!n && BLOCK.test(n.nodeName);
const isBlockOrCell = (n: Node | null): boolean => isBlock(n) || /^T[DH]$/.test(n?.nodeName ?? "");

function escapeText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

/** A CSS colour value safe to inline: hex, rgb()/rgba(), or a bare keyword. No url()/expression. */
function safeColor(v: string): boolean {
  if (/url\(|expression|javascript:|[<>]/i.test(v)) return false;
  return (
    /^#[0-9a-f]{3,8}$/i.test(v) || /^rgba?\([\d.,\s%]+\)$/i.test(v) || /^[a-z][a-z-]*$/i.test(v)
  );
}

/** Keep only allowlisted, value-safe style declarations from a `style` attribute. */
function cleanStyle(style: string): string {
  const out: string[] = [];
  for (const decl of style.split(";")) {
    const idx = decl.indexOf(":");
    if (idx < 0) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const val = decl.slice(idx + 1).trim();
    if (!val || !ALLOWED_STYLE.has(prop)) continue;
    if (/url\(|expression|javascript:|[<>]/i.test(val)) continue;
    if ((prop === "color" || prop === "background-color") && !safeColor(val)) continue;
    out.push(`${prop}: ${val}`);
  }
  return out.join("; ");
}

function cleanNode(node: Node): string {
  if (node.nodeType === 3) {
    const text = (node.textContent ?? "").replaceAll(EDGE, "");
    // Not the line breaks between the blocks in the source.
    if (!/\S/.test(text) && (isBlock(node.previousSibling) || isBlock(node.nextSibling))) return "";
    return escapeText(text);
  }
  if (node.nodeType !== 1) return ""; // drop comments / others
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (DROP_TAGS.has(tag)) return ""; // drop script/style/etc. with their content
  const inner = Array.from(el.childNodes).map(cleanNode).join("");
  if (tag === "BR") return "<br>";
  if (BLOCK.test(tag)) return `${EDGE}${inner}${EDGE}`;
  if (/^T[DH]$/.test(tag)) return `${inner} `;
  // What Chrome wraps the text in that is typed where a coloured one was deleted.
  const color = tag === "FONT" ? el.getAttribute("color") : null;
  if (color && safeColor(color)) return `<span style="color: ${escapeAttr(color)}">${inner}</span>`;
  if (!ALLOWED_TAGS.has(tag)) return inner; // unwrap a disallowed element, keep its text
  const styleAttr = el.getAttribute("style");
  const style = styleAttr ? cleanStyle(styleAttr) : "";
  const lower = tag.toLowerCase();
  return style
    ? `<${lower} style="${escapeAttr(style)}">${inner}</${lower}>`
    : `<${lower}>${inner}</${lower}>`;
}

/** The copied part of clipboard markup: Windows puts it in a page of its own, between these marks, and Excel
 *  puts them within the table. */
function copiedPart(html: string): string {
  const start = html.indexOf("<!--StartFragment-->");
  const end = html.lastIndexOf("<!--EndFragment-->");
  if (start < 0 || end <= start) return html;
  const part = html.slice(start + 20, end).replace(/^[\r\n]+|[\r\n]+$/g, "");
  return /^\s*<(?:col|t[rdh]|tbody|thead)/i.test(part) ? `<table>${part}</table>` : part;
}

/** The copied part of pasted markup, with the line breaks that only wrap its source turned into spaces, the way a
 *  page shows them. In a topic's own text a line break is one. */
export function foldSourceBreaks(html: string): string {
  const doc = new DOMParser().parseFromString(copiedPart(html), "text/html");
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.textContent ?? "";
    if (!/[\r\n]/.test(text)) continue;
    if (n.parentElement?.closest('pre,[style*="white-space: pre"],[style*="white-space:pre"]'))
      continue;
    // Between blocks, or at the edge of one, there is nothing to see.
    const inBlock = n.parentNode === doc.body || isBlockOrCell(n.parentNode);
    const isEdge = (s: Node | null) => (s ? isBlockOrCell(s) || s.nodeName === "BR" : inBlock);
    const first = isEdge(n.previousSibling);
    const last = isEdge(n.nextSibling);
    if (!/\S/.test(text) && (first || last)) {
      n.textContent = "";
      continue;
    }
    const line = text.replace(/[ \t\r\n]+/g, " ");
    n.textContent = line.slice(
      first && line[0] === " " ? 1 : 0,
      last ? line.trimEnd().length : undefined,
    );
  }
  return doc.body.innerHTML;
}

const BOLD = /^(?:bold|[7-9]00)/;

/** What pasted markup brings into a title. It takes the look of the topic it lands in: a browser writes the ink,
 *  fill and weight the text had where it was copied into the markup, and nobody chose those for it. */
export function pastedRich(html: string): string {
  const doc = new DOMParser().parseFromString(foldSourceBreaks(html), "text/html");
  // What Chrome ends a whole copied line with.
  for (const el of doc.querySelectorAll(".Apple-interchange-newline")) el.remove();
  // A tag that its own style takes back: Google Docs puts all it copies in a <b> that isn't bold.
  for (const el of doc.querySelectorAll<HTMLElement>("b,strong,i,em,u,s,strike")) {
    const { fontWeight, fontStyle, textDecoration } = el.style;
    const off = /^(?:B|STRONG)$/.test(el.tagName)
      ? fontWeight && !BOLD.test(fontWeight)
      : /^(?:I|EM)$/.test(el.tagName)
        ? fontStyle === "normal"
        : textDecoration === "none";
    if (off) el.replaceWith(...el.childNodes);
  }
  for (const el of doc.querySelectorAll<HTMLElement>("[style],font")) {
    const { style } = el;
    // With the source's own look written out in full, its weight is that of the heading or topic around it.
    const wrapped = /font-variant-ligatures|orphans/.test(el.getAttribute("style") ?? "");
    if (wrapped || !BOLD.test(style.fontWeight)) style.removeProperty("font-weight");
    if (style.fontStyle === "normal") style.removeProperty("font-style");
    if (/^(?:none|initial)/.test(style.textDecoration)) style.removeProperty("text-decoration");
    style.removeProperty("color");
    style.removeProperty("background-color");
    if (el.tagName === "FONT") el.removeAttribute("color");
  }
  for (const el of doc.querySelectorAll(".Apple-converted-space")) el.replaceWith(" ");
  // Without a style, a span says nothing.
  return sanitizeRich(doc.body.innerHTML).replace(/<span>([^<]*)<\/span>/g, "$1");
}

/** Return a safe inline-HTML subset of `html` (allowlisted tags + style; scripts/handlers gone). */
export function sanitizeRich(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return edgesToBreaks(Array.from(doc.body.childNodes).map(cleanNode).join(""));
}

const trimEndSpaces = (s: string): string => {
  let end = s.length;
  while (s[end - 1] === " ") end--;
  return s.slice(0, end);
};

/** Turn the block edges into line breaks: one for each boundary, however many blocks and inline tags
 *  open or close there (`<b><p>one</p></b><p>two</p>`), and none before the first line or after the last. */
function edgesToBreaks(marked: string): string {
  const out: string[] = [];
  let started = false;
  let edge = -1; // where the break for the current boundary is, with only tags since
  let lineBreak = -1; // the same for a <br>: a block that ends in one doesn't end twice
  for (const token of marked.match(/\uE000+|<[^>]*>|[^<\uE000]+/g) ?? []) {
    if (token === "<br>") {
      if (!started) continue;
      lineBreak = out.push(token) - 1;
      edge = -1;
    } else if (token.startsWith(EDGE)) {
      if (!started || edge >= 0) continue;
      const last = out.length - 1;
      if (!out[last].startsWith("<")) out[last] = trimEndSpaces(out[last]);
      edge = lineBreak >= 0 ? lineBreak : out.push("<br>") - 1;
      lineBreak = -1;
    } else {
      out.push(token);
      if (token.startsWith("<")) continue;
      started = true;
      edge = -1;
      lineBreak = -1;
    }
  }
  if (edge >= 0) out[edge] = "";
  return out.join("");
}

/** The plain-text equivalent of a rich-text fragment (for the `topic` fallback). */
export function richToPlain(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const br of Array.from(doc.querySelectorAll("br"))) br.replaceWith("\n");
  // Contenteditable inserts non-breaking spaces; normalise them to plain spaces.
  const text = (doc.body.textContent ?? "").split(NBSP).join(" ").replace(/^\n+/, "");
  return withoutLastBreaks(text);
}

/** True if sanitised HTML carries any real inline formatting (else the plain topic suffices). */
export function hasFormatting(cleanHtml: string): boolean {
  return /<(?:b|strong|i|em|u|s|strike|span|br)\b/i.test(cleanHtml);
}
