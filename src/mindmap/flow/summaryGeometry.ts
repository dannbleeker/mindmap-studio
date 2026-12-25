import type { LayoutKind } from "../contract";
import type { Rect } from "./geometry";

// Where a summary's bracket goes. Shared by the canvas and the SVG export (canvas == export).

/** The side of its topics a summary is drawn on. */
export type SummarySide = "left" | "right" | "top" | "bottom";

const GAP = 22; // between the topics and the bracket
const DEPTH = 10; // how far the bracket's ends reach toward the topics
const PAD = 10; // overhang past the first and last topic

/** Away from the root: right of the topics, or left when they are left of it. Where branches stand next to each
 *  other there is a neighbour on both those sides, so there it goes past the branch's far end: under it, or
 *  above it when it grows up. */
export function summarySide(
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
export function summaryBracket(range: Rect, side: SummarySide): Rect {
  const { x, y, w, h } = range;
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
