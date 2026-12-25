import type { Boundary } from "../../model/types";
import type { Rect } from "./geometry";
import { BOUNDARY_PAD, boundaryLabel } from "./style";
import { widthUnits } from "./text";

// Where a boundary's box goes. Shared by the canvas and the SVG export (canvas == export).

const TAB_H = 19;
const TAB_INSET = 14; // from the box's corner
const NEST_GAP = 6; // between a boundary and one inside it

export interface BoundaryBox extends Rect {
  boundary: Boundary;
  label: string;
  /** Where the title-tab goes; null without a title. */
  tab: Rect | null;
}

const hit = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** A box around those of each boundary's topics that are drawn; none of them, no box. A boundary also goes
 *  around those over a part of its topics, title-tabs included, so that no name covers another. A title-tab stands on the box, at its left end if no other
 *  topic is there, or else at the right one, or inside the box. */
export function boundaryBoxes(
  boundaries: readonly Boundary[],
  rects: ReadonlyMap<string, Rect>,
): BoundaryBox[] {
  const covered = boundaries.map((b) => new Set(b.nodeIds.filter((id) => rects.has(id))));
  const out: (BoundaryBox | null)[] = boundaries.map(() => null);
  const order = covered.map((_, i) => i).sort((a, b) => covered[a].size - covered[b].size);
  order.forEach((i, nth) => {
    if (covered[i].size === 0) return;
    let x = Number.POSITIVE_INFINITY;
    let y = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    const take = (r: Rect, pad: number, top = pad) => {
      x = Math.min(x, r.x - pad);
      y = Math.min(y, r.y - top);
      right = Math.max(right, r.x + r.w + pad);
      bottom = Math.max(bottom, r.y + r.h + pad);
    };
    for (const id of covered[i]) {
      const r = rects.get(id);
      if (r) take(r, BOUNDARY_PAD);
    }
    for (const j of order.slice(0, nth)) {
      const inner = out[j];
      if (inner && [...covered[j]].every((id) => covered[i].has(id)))
        take(inner, NEST_GAP, inner.tab ? TAB_H + NEST_GAP : NEST_GAP);
    }
    const label = boundaryLabel(boundaries[i].label);
    let tab: Rect | null = null;
    if (label) {
      const w = widthUnits(label) * 6.6 + 14;
      const at = (tx: number, ty: number): Rect => ({ x: tx, y: ty, w, h: TAB_H });
      const taken = out.flatMap((b) => (b?.tab ? [b.tab] : []));
      for (const [id, r] of rects) if (!covered[i].has(id)) taken.push(r);
      const places = [
        at(x + TAB_INSET, y - TAB_H),
        at(Math.max(x + TAB_INSET, right - TAB_INSET - w), y - TAB_H),
        at(x + TAB_INSET, y),
      ];
      tab = places.find((p) => !taken.some((r) => hit(p, r))) ?? places[0];
    }
    out[i] = { boundary: boundaries[i], x, y, w: right - x, h: bottom - y, label, tab };
  });
  return out.filter((b): b is BoundaryBox => !!b);
}
