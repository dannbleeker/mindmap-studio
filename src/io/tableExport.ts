import { t } from "../i18n/registry";
import type { MapNode, MindMapDoc } from "../model/types";
import { picturesToCaptions } from "./noteText";
import { singleTree } from "./singleTree";

// Export a map as a flat table (the inverse of io/pasteTable): one row per topic with its depth, note,
// and tags — for pasting into Excel / Google Sheets. Pure + deterministic; the clipboard action
// serialises mapToTsv(). A cell can't carry tabs/newlines (they're the delimiters), so they collapse
// to spaces.

/** The table's fixed header row. */
export const TABLE_HEADERS = ["Topic", "Depth", "Note", "Tags"] as const;

/** Flatten tabs/newlines in a cell value so it can't break the TSV grid. */
function cell(s: string): string {
  return s.replace(/[\t\r\n]+/g, " ").trim();
}

/** A cell as it is written: one that starts with a quote is quoted, or a spreadsheet would read that quote
 *  as the start of a quoted cell. One it would run as a formula gets the `'` that makes it text: a map
 *  can come from someone else. */
function tsvCell(s: string): string {
  if (/^[=@]|^[+-].*[(!|]/.test(s)) return `'${s}`;
  return s.startsWith('"') ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows for the map's topics (header first), depth-first, root included (depth 0). Pure. */
export function mapToRows(doc: MindMapDoc): string[][] {
  const rows: string[][] = [[...TABLE_HEADERS]];
  const walk = (n: MapNode, depth: number) => {
    rows.push([
      cell(n.topic) || t("common.untitled"),
      String(depth),
      cell(picturesToCaptions(n.note ?? "")),
      cell((n.tags ?? []).join(", ")),
    ]);
    for (const c of n.children) walk(c, depth + 1);
  };
  walk(singleTree(doc), 0);
  return rows;
}

/** The map as a TSV string (tab-separated cells, newline-separated rows). Pure. */
export function mapToTsv(doc: MindMapDoc): string {
  return mapToRows(doc)
    .map((r) => r.map(tsvCell).join("\t"))
    .join("\n");
}
