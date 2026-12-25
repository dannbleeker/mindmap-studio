import { t } from "../i18n/registry";
import type { MapNode } from "../model/types";
import { parseOutline } from "./pasteOutline";
import { isDangerousUrl } from "./urlSafety";

// Paste a spreadsheet selection (Excel / Google Sheets / a TSV or CSV block) as a subtree: each row
// becomes a topic, extra columns become the topic's note (and a "Tags" column its tags). Detected by
// an *interior* tab/comma (vs an outline's leading-indent tabs), so prose + indented outlines still
// route to parseOutline. Pure + deterministic (counter ids); the graft op re-ids. See pasteOutline.

let pid = 0;
function nextId(): string {
  pid += 1;
  return `t${pid}`;
}

const isBlank = (row: string[]) => row.every((c) => !c);

/** Rows of trimmed cells, blank rows dropped. A cell in double quotes may hold the delimiter, line
 *  breaks, and "" for a literal quote (how spreadsheets copy a multi-line cell); a quote that never
 *  closes, or closes mid-cell, is ordinary text. */
function splitRows(text: string, delim: string): string[][] {
  const quoted = new RegExp(
    `[^\\S\\n\\t]*"([^"]*(?:""[^"]*)*)"[^\\S\\n\\t]*(?=${delim}|\\n|$)`,
    "y",
  );
  const plain = new RegExp(`[^${delim}\\n]*`, "y");
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  while (true) {
    quoted.lastIndex = plain.lastIndex = i;
    const q = quoted.exec(text);
    const cell = q ?? (plain.exec(text) as RegExpExecArray); // `plain` also matches an empty cell
    const value = (q ? q[1].replace(/""/g, '"') : cell[0]).trim();
    row.push(value.replace(/^'(?=[=@+-])/, "")); // tableExport's mark for "text, not a formula"
    i += cell[0].length;
    if (text[i] !== delim) {
      if (!isBlank(row)) rows.push(row);
      row = [];
      if (i >= text.length) return rows;
    }
    i++;
  }
}

const LIST_TAB = /^[^\S\n]*(?:[-*+•‣◦·▪§o]|(?:\d+(?:\.\d+)*|[a-z]|[ivx]+)[.)])\t+/gim;

/** Rows × cells from a pasted table block, or null when it doesn't look tabular. Prefers TAB (how
 *  spreadsheets copy). Commas are also how prose is written, so they count only over several unindented,
 *  unbulleted lines that all have the same ≥2 columns. */
export function parseTable(text: string): string[][] | null {
  const block = text.replace(/\r\n?/g, "\n").replace(/[\u2028\u2029]/g, " ");
  // Word and others put a tab after a list's bullet or number: that one separates no columns.
  const unlisted = block.replace(LIST_TAB, "");
  if (unlisted !== block && !/\S\t/.test(unlisted)) return null;
  // Interior tab = a column separator (a leading-indent tab, for outlines, has only whitespace before).
  if (/\S\t/.test(block)) {
    const rows = splitRows(block, "\t");
    return rows.some((r) => r.length > 1) ? rows : null;
  }
  // One column, or one cell, with a line break in it: spreadsheets put that in quotes.
  // But not a quotation that runs on in an outline.
  const unquoted = block.replace(/^"[^"]*(?:""[^"]*)*"[^\S\n]*$/gm, "");
  if (unquoted !== block && !/^[ \t]+\S|^[-*+•]\s|^\d+[.)]\s|^#{1,6}\s/m.test(unquoted)) {
    const rows = splitRows(block, "\t");
    if (rows.some(([cell]) => cell.includes("\n"))) return rows;
  }
  if (/^[ \t]+\S|^[-*+•]\s|^\d+[.)]\s/m.test(block)) return null;
  // "Milk 12,50" or a column of prices: a list of amounts, where the comma is a decimal one, or parts thousands
  // as in "Rent $1,200.50". Without a word before it, it takes a unit ("3,5 %"), a currency or two decimals to
  // tell one from two columns of numbers. "12,-" is a price too, and a quantity can follow in brackets.
  const amount =
    /^[^,]*\s[-+−]?\p{Sc}?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d[\d.]*,(?:\d+|[-–]))(?:(?:[^,\d(.]|\.(?!\d))[^,(]*)?(?:\([^,)]*\))?$/u;
  const bare = /^[-+−]?\p{Sc}?\s?\d[\d.]*,(?:\d\d|[-–][^\d,]*|\d+\s*[^\d\s,][^\d,]*)$/u;
  // "MacBook ($1,999)", "$1,200 - $1,500", "1,200 m2": every comma in the line parts thousands,
  // and not the number of "SKU-1" or a date from the next column.
  const allThousands = (line: string) =>
    /[\p{L}\p{Sc}]|\.\d/u.test(line) &&
    !line
      .replace(/(\d,\d{3})[-/](?=\d)/g, "$1 ") // a range
      .replace(/(^[-+]?|\s[-+]|[^\p{L}\d,._#/:+-]|[^\d]:)\d{1,3}(?:,\d{3})+(?![\d,])/gu, "$1")
      .includes(",");
  const isAmount = (line: string) => amount.test(line) || bare.test(line) || allThousands(line);
  if (block.split("\n").every((line) => !line.trim() || isAmount(line.trim()))) return null;
  const rows = splitRows(block, ",");
  const cols = rows[0]?.length ?? 0;
  return rows.length > 1 && cols > 1 && rows.every((r) => r.length === cols) ? rows : null;
}

const HEADER_RE = /^(topic|name|title|note|notes|tag|tags)$/i;

/** Turn parsed table rows into a forest of topics. If the first row reads as headers (it names a
 *  topic/note/tag column), it labels note lines ("Header: value") and a Tags column splits into tags;
 *  otherwise row[0] is the topic and the rest become plain note lines. Pure. */
export function tableToForest(rows: string[][]): MapNode[] {
  pid = 0;
  if (rows.length === 0) return [];
  // A row by itself is a topic, whatever it says.
  const headerish = rows.length > 1 && rows[0].some((c) => HEADER_RE.test(c));
  const headers = headerish ? rows[0] : null;
  const data = headerish ? rows.slice(1) : rows;
  const topicCol = headers
    ? Math.max(
        0,
        headers.findIndex((h) => /^(topic|name|title)$/i.test(h)),
      )
    : 0;
  const isTagCol = (i: number) => !!headers && /^tags?$/i.test(headers[i] ?? "");

  const out: MapNode[] = [];
  for (const row of data) {
    if (!row.some((c) => c)) continue;
    const topic = (row[topicCol] ?? row[0] ?? "")
      .replace(/\s+/g, (gap) => (gap.includes("\n") ? " " : gap))
      .trim();
    const noteParts: string[] = [];
    const tags: string[] = [];
    row.forEach((cell, i) => {
      const v = cell.trim();
      if (i === topicCol || !v) return;
      if (isTagCol(i)) {
        for (const t of v.split(/[,;]\s*/).map((s) => s.trim())) if (t) tags.push(t);
      } else {
        noteParts.push(headers?.[i] ? `${headers[i]}: ${v}` : v);
      }
    });
    const node: MapNode = { id: nextId(), topic: topic || t("common.untitled"), children: [] };
    if (noteParts.length > 0) node.note = noteParts.join("\n");
    if (tags.length > 0) node.tags = tags;
    out.push(node);
  }
  return out;
}

// A paste whose entire content is one http(s) URL (no surrounding text/whitespace).
const SINGLE_URL_RE = /^https?:\/\/\S+$/i;

/** Derive a human-readable node title from a URL — fully offline, no fetch. Uses the last meaningful
 *  path segment (minus a file extension), de-slugged + Title Cased; falls back to the host (sans `www.`)
 *  when the path carries nothing, e.g. `https://www.example.com/blog/my-great-post` → "My Great Post". */
export function urlToTitle(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    const segs = u.pathname.split("/").filter(Boolean);
    const last = (segs[segs.length - 1] ?? "").replace(/\.[a-z0-9]{1,8}$/i, "");
    const slug = decodeURIComponent(last)
      .replace(/[-_+]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (slug)
      return slug.replace(/(^|\s)(\S)/g, (_m, gap, c) => gap + c.toUpperCase()).slice(0, 120);
    return host || url;
  } catch {
    return url;
  }
}

/** The unified paste entry point: a lone URL → one titled, linked node; a tabular block →
 *  row-per-topic forest; otherwise the outline parser. Pure; callers graft the result or wrap it. */
export function parsePaste(text: string): MapNode[] {
  const trimmed = text.trim();
  if (SINGLE_URL_RE.test(trimmed) && !isDangerousUrl(trimmed)) {
    pid = 0;
    return [{ id: nextId(), topic: urlToTitle(trimmed), hyperlink: trimmed, children: [] }];
  }
  const table = parseTable(text);
  return table ? tableToForest(table) : parseOutline(text);
}
