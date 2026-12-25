import type { LayoutKind } from "../contract";
import type { Rect } from "./geometry";
import { widthUnits } from "./text";

// Where a summary's bracket goes. Shared by the canvas and the SVG export (canvas == export).

/** The side of its topics a summary is drawn on. */
export type SummarySide = "left" | "right" | "top" | "bottom";

const GAP = 22; // between the topics and the bracket
const DEPTH = 10; // how far the bracket's ends reach toward the topics
const PAD = 10; // overhang past the first and last topic
const LABEL_GAP = 6; // between the bracket and its label
const LABEL_H = 22;

/** Away from the root: right of the topics, or left when they are left of it. Where branches stand next to each
 *  other there is a neighbour on both those sides, so there it goes past the branch's far end: under it, or
 *  above it when it grows up. */
function usualSide(
  kind: LayoutKind,
  range: Rect,
  rootCenter: { x: number; y: number },
): SummarySide {
  if (kind === "org-up") return "top";
  if (kind === "org-down" || kind === "timeline" || kind === "grid" || kind === "swimlane")
    return "bottom";
  if (kind === "fishbone") return range.y + range.h / 2 < rootCenter.y ? "top" : "bottom";
  return range.x + range.w / 2 < rootCenter.x ? "left" : "right";
}

/** The bracket's box; it is open toward the topics. */
function bracketAt({ x, y, w, h }: Rect, side: SummarySide): Rect {
  if (side === "left" || side === "right")
    return {
      x: side === "left" ? x - GAP - DEPTH : x + w + GAP,
      y: y - PAD,
      w: DEPTH,
      h: h + 2 * PAD,
    };
  return {
    x: x - PAD,
    y: side === "top" ? y - GAP - DEPTH : y + h + GAP,
    w: w + 2 * PAD,
    h: DEPTH,
  };
}

/** The label's box: beyond the bracket, in its middle. */
function labelAt(b: Rect, side: SummarySide, w: number): Rect {
  const h = LABEL_H;
  if (side === "left") return { x: b.x - LABEL_GAP - w, y: b.y + (b.h - h) / 2, w, h };
  if (side === "right") return { x: b.x + b.w + LABEL_GAP, y: b.y + (b.h - h) / 2, w, h };
  const x = b.x + (b.w - w) / 2;
  return { x, y: side === "top" ? b.y - LABEL_GAP - h : b.y + b.h + LABEL_GAP, w, h };
}

const hit = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Where a summary over the topics in `ids` goes, or null when none of them is drawn. Its usual side, unless
 *  another topic is there and a different side has room: in Free layout, next to a floating topic, or in a
 *  branch with a layout of its own. */
export function placeSummary(
  ids: readonly string[],
  rects: ReadonlyMap<string, Rect>,
  rootId: string,
  kind: LayoutKind,
  label: string,
): { side: SummarySide; bracket: Rect; label: Rect } | null {
  const covered = new Set(ids.filter((id) => rects.has(id)));
  if (covered.size === 0) return null;
  const own: Rect[] = [];
  const others: Rect[] = [];
  for (const [id, r] of rects) (covered.has(id) ? own : others).push(r);
  const x = Math.min(...own.map((r) => r.x));
  const y = Math.min(...own.map((r) => r.y));
  const w = Math.max(...own.map((r) => r.x + r.w)) - x;
  const h = Math.max(...own.map((r) => r.y + r.h)) - y;
  const range = { x, y, w, h };
  const root = rects.get(rootId);
  const rootCenter = root ? { x: root.x + root.w / 2, y: root.y + root.h / 2 } : { x: 0, y: 0 };

  const labelW = widthUnits(label) * 7 + 12;
  const at = (side: SummarySide) => {
    const bracket = bracketAt(range, side);
    return { side, bracket, label: labelAt(bracket, side, labelW) };
  };
  const away = x + w / 2 < rootCenter.x ? "left" : "right";
  const back = away === "left" ? "right" : "left";
  let best = at(usualSide(kind, range, rootCenter));
  let fewest = Number.POSITIVE_INFINITY;
  for (const place of [best, at(away), at("bottom"), at("top"), at(back)]) {
    const hits = others.filter((r) => hit(r, place.bracket) || hit(r, place.label)).length;
    if (hits < fewest) {
      best = place;
      fewest = hits;
    }
    if (hits === 0) break;
  }
  return best;
}
