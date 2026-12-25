import type { Boundary } from "../../model/types";
import type { Rect } from "./geometry";
import { BOUNDARY_PAD, boundaryLabel } from "./style";
import { widthUnits } from "./text";

// Where a boundary's box goes. Shared by the canvas and the SVG export (canvas == export).

/** How far the title-tab sticks out above the box. */
export const TAB_H = 19;
const NEST_GAP = 6; // between a boundary and one inside it

export interface BoundaryBox extends Rect {
  boundary: Boundary;
  /** The title on its tab, above the box, and the tab's width. */
  label: string;
  tabW: number;
}

/** A box around those of each boundary's topics that are drawn; none of them, no box. A boundary also goes
 *  around those over a part of its topics, title-tabs included, so that no name covers another. */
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
        take(inner, NEST_GAP, inner.label ? TAB_H + NEST_GAP : NEST_GAP);
    }
    const label = boundaryLabel(boundaries[i].label);
    const tabW = label ? widthUnits(label) * 6.6 + 14 : 0;
    out[i] = { boundary: boundaries[i], x, y, w: right - x, h: bottom - y, label, tabW };
  });
  return out.filter((b): b is BoundaryBox => !!b);
}
