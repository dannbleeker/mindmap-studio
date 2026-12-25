import type { Boundary } from "../../model/types";
import type { Rect } from "./geometry";
import { BOUNDARY_PAD, boundaryLabel } from "./style";
import { labelUnits } from "./text";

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

/** The sets from the smallest to the largest, and for each which of those before it lie within it. What lies
 *  within one of those does too, so sets inside each other aren't compared pair by pair. */
export function nesting(sets: readonly ReadonlySet<string>[]): {
  order: number[];
  within: ReadonlySet<number>[];
} {
  const order = sets.map((_, i) => i).sort((a, b) => sets[a].size - sets[b].size);
  const within = sets.map(() => new Set<number>());
  const inside = (a: ReadonlySet<string>, b: ReadonlySet<string>) => {
    for (const id of a) if (!b.has(id)) return false;
    return true;
  };
  order.forEach((i, nth) => {
    for (let k = nth - 1; k >= 0; k--) {
      const j = order[k];
      if (within[i].has(j) || !inside(sets[j], sets[i])) continue;
      within[i].add(j);
      for (const inner of within[j]) within[i].add(inner);
    }
  });
  return { order, within };
}

/** A box around those of each boundary's topics that are drawn; none of them, no box. A boundary also goes
 *  around those over a part of its topics, title-tabs included, so that no name covers another. A title-tab stands on the box, at its left end if no other
 *  topic is there, or else at the right one, or inside the box. */
export function boundaryBoxes(
  boundaries: readonly Boundary[],
  rects: ReadonlyMap<string, Rect>,
): BoundaryBox[] {
  const covered = boundaries.map((b) => new Set(b.nodeIds.filter((id) => rects.has(id))));
  const out: (BoundaryBox | null)[] = boundaries.map(() => null);
  const { order, within } = nesting(covered);
  const tabs: Rect[] = [];
  for (const i of order) {
    if (covered[i].size === 0) continue;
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
    for (const j of within[i]) {
      const inner = out[j];
      if (inner) take(inner, NEST_GAP, inner.tab ? TAB_H + NEST_GAP : NEST_GAP);
    }
    const label = boundaryLabel(boundaries[i].label);
    let tab: Rect | null = null;
    if (label) {
      const w = labelUnits(label) * 6.6 + 14;
      const at = (tx: number, ty: number): Rect => ({ x: tx, y: ty, w, h: TAB_H });
      const taken = [...tabs];
      for (const [id, r] of rects) if (!covered[i].has(id)) taken.push(r);
      const places = [
        at(x + TAB_INSET, y - TAB_H),
        at(Math.max(x + TAB_INSET, right - TAB_INSET - w), y - TAB_H),
        at(x + TAB_INSET, y),
      ];
      tab = places.find((p) => !taken.some((r) => hit(p, r))) ?? places[0];
      tabs.push(tab);
    }
    out[i] = { boundary: boundaries[i], x, y, w: right - x, h: bottom - y, label, tab };
  }
  return out.filter((b): b is BoundaryBox => !!b);
}
