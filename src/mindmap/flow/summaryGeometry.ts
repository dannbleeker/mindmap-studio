import type { Boundary } from "../../model/types";
import type { LayoutKind } from "../contract";
import { boundaryBoxes, nesting } from "./boundaryGeometry";
import type { Rect } from "./geometry";
import { summaryLabel } from "./style";
import { labelUnits } from "./text";

// Where a summary's bracket goes. Shared by the canvas and the SVG export (canvas == export).

/** The side of its topics a summary is drawn on. */
export type SummarySide = "left" | "right" | "top" | "bottom";

const GAP = 22; // between the topics and the bracket
const DEPTH = 10; // how far the bracket's ends reach toward the topics
const PAD = 10; // overhang past the first and last topic
const LABEL_GAP = 6; // between the bracket and its label
const LABEL_H = 22;
const TAB_GAP = 6; // between a boundary's title-tab and the bracket over it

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

export interface SummaryPlace {
  side: SummarySide;
  bracket: Rect;
  label: Rect;
}

/** Where each of `summaries` goes; null for one with none of its topics drawn. That is its usual side, unless
 *  another topic is there and a different side has room: in Free layout, next to a floating topic, or in a
 *  branch with a layout of its own. A summary goes outside those over a part of its topics, and one on top
 *  over the title-tabs of the boundaries there. */
export function placeSummaries(
  summaries: readonly { nodeIds: readonly string[]; label?: string }[],
  rects: ReadonlyMap<string, Rect>,
  rootId: string,
  kind: LayoutKind,
  boundaries: readonly Boundary[] = [],
): (SummaryPlace | null)[] {
  const covered = summaries.map((s) => new Set(s.nodeIds.filter((id) => rects.has(id))));
  const out: (SummaryPlace | null)[] = summaries.map(() => null);
  const { order, within } = nesting(covered);
  // From the lowest up, as one of them can push the bracket into the next.
  const tabs =
    summaries.length === 0 ? [] : boundaryBoxes(boundaries, rects).flatMap((b) => b.tab ?? []);
  tabs.sort((a, b) => b.y - a.y);
  for (const i of order) {
    if (covered[i].size === 0) continue;
    const inner = [...within[i]].map((j) => out[j]).filter((p): p is SummaryPlace => !!p);
    out[i] = placeOne(
      covered[i],
      inner,
      tabs,
      rects,
      rootId,
      kind,
      summaryLabel(summaries[i].label),
    );
  }
  return out;
}

function placeOne(
  covered: ReadonlySet<string>,
  inner: SummaryPlace[],
  tabs: readonly Rect[],
  rects: ReadonlyMap<string, Rect>,
  rootId: string,
  kind: LayoutKind,
  label: string,
): SummaryPlace {
  const own: Rect[] = [];
  const others: Rect[] = [];
  for (const [id, r] of rects) (covered.has(id) ? own : others).push(r);
  const x = Math.min(...own.map((r) => r.x));
  const y = Math.min(...own.map((r) => r.y));
  const right = Math.max(...own.map((r) => r.x + r.w));
  const bottom = Math.max(...own.map((r) => r.y + r.h));
  const range = { x, y, w: right - x, h: bottom - y };
  const root = rects.get(rootId);
  const rootCenter = root ? { x: root.x + root.w / 2, y: root.y + root.h / 2 } : { x: 0, y: 0 };

  const labelW = labelUnits(label) * 7 + 12;
  const at = (side: SummarySide): SummaryPlace => {
    // Beyond the label of an inner summary on the same side.
    const past = { ...range };
    for (const { side: s, label: l } of inner) {
      if (s !== side) continue;
      if (side === "left") {
        past.w += Math.max(0, past.x - l.x);
        past.x = Math.min(past.x, l.x);
      } else if (side === "right") past.w = Math.max(past.w, l.x + l.w - past.x);
      else if (side === "top") {
        past.h += Math.max(0, past.y - l.y);
        past.y = Math.min(past.y, l.y);
      } else past.h = Math.max(past.h, l.y + l.h - past.y);
    }
    let bracket = bracketAt(past, side);
    let name = labelAt(bracket, side, labelW);
    if (side === "top")
      for (const tab of tabs) {
        if (!hit(tab, bracket) && !hit(tab, name)) continue;
        bracket = { ...bracket, y: tab.y - TAB_GAP - DEPTH };
        name = labelAt(bracket, side, labelW);
      }
    return { side, bracket, label: name };
  };
  const away = range.x + range.w / 2 < rootCenter.x ? "left" : "right";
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
