import { isWordMarker } from "../../icons";
import { estimateLabelWidth } from "./text";

/** The height of one row of a topic's markers, with the gap below it. */
export const MARKER_ROW = 16;
const GAP = 2;

export interface PlacedMarker {
  icon: string;
  row: number;
  /** Its left edge, from the middle of the row. */
  x: number;
  w: number;
}

/** A topic's markers in rows as wide as `room`, each row centred, as the canvas wraps them. `drawn` are their
 *  widths there, when known: those of words are estimated otherwise. */
export function markerRows(
  icons: readonly string[],
  room: number,
  drawn?: readonly number[],
): PlacedMarker[] {
  const rows: { w: number; items: PlacedMarker[] }[] = [];
  icons.forEach((icon, i) => {
    const guess = isWordMarker(icon) ? estimateLabelWidth(icon, 13) : 14;
    const w = Math.min(room, drawn?.length === icons.length ? drawn[i] : guess);
    let row = rows.at(-1);
    // The browser gives whole pixels, so a few of them mustn't start a row the canvas lacks.
    if (!row || row.w + GAP + w > room + (drawn ? 4 : 0)) {
      row = { w: -GAP, items: [] };
      rows.push(row);
    }
    row.items.push({ icon, row: rows.length - 1, x: row.w + GAP, w });
    row.w += GAP + w;
  });
  return rows.flatMap((row) => row.items.map((item) => ({ ...item, x: item.x - row.w / 2 })));
}
