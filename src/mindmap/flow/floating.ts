import type { InternalNode } from "@xyflow/react";
import type { BranchGrowth, NodeShape } from "../../model/types";
import type { LayoutKind } from "../contract";
import { isGeometric, shapePath } from "./shapes";
import { estimateTextWidth, labelUnits } from "./text";
import type { TopicData } from "./types";

// Floating-edge geometry: connect a node's border to another's, on the ray between their
// centres — so edges route correctly in ANY layout (side, org-chart, radial, fishbone, …)
// without per-layout handles. The rect-based core (`floatingPoints`) is pure, so the SVG
// exporter reuses the exact same geometry as the live canvas (canvas == export).

export interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** Drawn as an outline (diamond, ellipse…) that fills its box only at the middle of each side. */
  outline?: NodeShape;
}

/** The outline a topic is drawn as, if any: a branch has to enter it at the middle of a side. */
export function outlineOf(d: Pick<TopicData, "style" | "condStyle">): NodeShape | undefined {
  const shape = d.style?.shape ?? d.condStyle?.shape;
  return isGeometric(shape) ? shape : undefined;
}

export interface FloatingPoints {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
}

/** How far along (dx, dy) from its centre a box's own outline lies. Undefined for one without, or whose
 *  outline (nearly) fills the box. */
function outlineReach(box: Box, dx: number, dy: number): number | undefined {
  const { outline, w, h } = box;
  if (!outline || !w || !h) return undefined;
  if (outline === "ellipse") return 1 / Math.hypot(dx / (w / 2), dy / (h / 2));
  const path = shapePath(outline, -w / 2, -h / 2, w, h);
  if (/[^MLZ\d\s.-]/.test(path)) return undefined; // it has curves
  const n = (path.match(/-?[\d.]+/g) ?? []).map(Number);
  for (let i = 0; i < n.length; i += 2) {
    const [x1, y1, x2, y2] = [n[i], n[i + 1], n[(i + 2) % n.length], n[(i + 3) % n.length]];
    const [ex, ey] = [x2 - x1, y2 - y1];
    const cross = dx * ey - dy * ex;
    if (Math.abs(cross) < 1e-9) continue;
    const reach = (x1 * ey - y1 * ex) / cross;
    const along = (x1 * dy - y1 * dx) / cross;
    if (reach > 0 && along >= -1e-6 && along <= 1 + 1e-6) return reach;
  }
  return undefined;
}

/** The point on the border of `a` along the ray toward box `b`'s centre. */
function borderPoint(a: Box, b: Box): { x: number; y: number } {
  const dx = b.cx - a.cx;
  const dy = b.cy - a.cy;
  if (dx === 0 && dy === 0) return { x: a.cx, y: a.cy };
  const w2 = a.w / 2 || 1;
  const h2 = a.h / 2 || 1;
  const scale =
    outlineReach(a, dx, dy) ?? Math.min(w2 / (Math.abs(dx) || 1e-6), h2 / (Math.abs(dy) || 1e-6));
  return { x: a.cx + dx * scale, y: a.cy + dy * scale };
}

/** Border-to-border connection points between two boxes. Pure. */
export function floatingPoints(s: Box, t: Box): FloatingPoints {
  const a = borderPoint(s, t);
  const b = borderPoint(t, s);
  return { sx: a.x, sy: a.y, tx: b.x, ty: b.y };
}

export function nodeBox(node: InternalNode): Box {
  const w = node.measured?.width ?? 0;
  const h = node.measured?.height ?? 0;
  const x = node.internals.positionAbsolute.x;
  const y = node.internals.positionAbsolute.y;
  return { cx: x + w / 2, cy: y + h / 2, w, h, outline: outlineOf(node.data as TopicData) };
}

export function getFloatingPoints(source: InternalNode, target: InternalNode): FloatingPoints {
  return floatingPoints(nodeBox(source), nodeBox(target));
}

// ── Organic branch connectors (the MindManager "trunk that fans" look) ───────────────────────────
// A parent's child branches all spring from ONE point on the side its children sit, leave straight
// out (so the fan never crosses), enter each child at its near end, overlap both boxes (always touch),
// and taper from a chunky trunk to a fine tip. All pure → the live canvas (BranchEdge) and the SVG
// exporter share this exact geometry (canvas == export).

export type AttachSide = "left" | "right" | "top" | "bottom";

/** Which axis a parent's children predominantly spread along. Picked per parent so every sibling
 *  resolves to a consistent side (one shared origin per side → no crossed fan); a two-sided centre
 *  topic naturally splits into a left group and a right group. */
export function childrenAxis(parent: Box, children: Box[]): "h" | "v" {
  let sx = 0;
  let sy = 0;
  for (const c of children) {
    sx += Math.abs(c.cx - parent.cx);
    sy += Math.abs(c.cy - parent.cy);
  }
  return sx >= sy ? "h" : "v";
}

/** The fan axis dictated by the layout's ORIENTATION: horizontal layouts attach children on a
 *  left/right side, vertical (org-chart) layouts on top/bottom. Other layouts (radial / timeline /
 *  fishbone / grid / brace / freeform) return undefined → the axis is inferred per parent from the
 *  children's spread (the original behaviour). Forcing the axis by orientation stops a parent whose
 *  children carry tall subtrees from being mis-read as vertical — which made a child in a horizontal
 *  map attach top/bottom and enter "from below" instead of from the parent-facing side. */
export function axisForLayoutKind(kind: LayoutKind): "h" | "v" | undefined {
  if (kind === "side" || kind === "left" || kind === "right") return "h";
  if (kind === "org-down" || kind === "org-up") return "v";
  return undefined;
}

/** Each parent's dominant child-axis ("h"/"v"), keyed by parent id — group the non-crosslink edges
 *  by source and run childrenAxis over the children's boxes. Shared by the live canvas (FlowMindMap's
 *  sync) and the SVG exporter so both pick the SAME branch attach sides (canvas == export). `rectOf`
 *  maps a node id to its box (undefined if unknown). `axisHint` (from `axisForLayoutKind`) forces the
 *  axis for every parent when the layout has a fixed orientation; absent → infer per parent. Pure. */
export function computeAxisByParent(
  edges: readonly { source: string; target: string; data?: { crosslink?: boolean } | null }[],
  rectOf: (id: string) => Box | null | undefined,
  axisHint?: "h" | "v",
): Map<string, "h" | "v"> {
  const kids = new Map<string, Box[]>();
  for (const e of edges) {
    if (e.data?.crosslink) continue;
    const cb = rectOf(e.target);
    if (!cb) continue;
    const a = kids.get(e.source);
    if (a) a.push(cb);
    else kids.set(e.source, [cb]);
  }
  const out = new Map<string, "h" | "v">();
  for (const [pid, cbs] of kids) {
    const pb = rectOf(pid);
    if (pb) out.set(pid, axisHint ?? childrenAxis(pb, cbs));
  }
  return out;
}

/** The room between two boxes along an axis; negative when they overlap on it. */
const gapAlong = (a: Box, b: Box, axis: "h" | "v"): number =>
  axis === "h" ? Math.abs(b.cx - a.cx) - (a.w + b.w) / 2 : Math.abs(b.cy - a.cy) - (a.h + b.h) / 2;

/** The side of the parent a child sits on, along the parent's dominant axis. A child beside its parent, with
 *  next to no room along that axis (radial, grid), goes by the other one: a ribbon that has to leave upwards
 *  to a topic on the same height has no thickness left. */
export function attachSideFor(parent: Box, child: Box, along: "h" | "v"): AttachSide {
  const other = along === "h" ? "v" : "h";
  const room = gapAlong(parent, child, along);
  const across = gapAlong(parent, child, other);
  const axis = room < 24 && across > 0 && across > 2 * room ? other : along;
  if (axis === "h") return child.cx >= parent.cx ? "right" : "left";
  return child.cy >= parent.cy ? "bottom" : "top";
}

/** Map-wide branch line-weight multiplier ("growth"): "regular" (or absent) keeps the historical
 *  widths, "fine" thins, "bold" thickens. One source of truth for the canvas + SVG export. Tamed from
 *  the original 0.6/1.6 so bold stays distinct without the trunk ballooning into a blob. */
export function branchGrowthFactor(growth?: BranchGrowth): number {
  return growth === "fine" ? 0.72 : growth === "bold" ? 1.3 : 1;
}

/** Trunk-only shrink when many children fan from ONE shared origin: their wide bases overlap into a
 *  merged "blob" at the parent, worse the more siblings there are. Thin the trunk past 3 siblings
 *  (down to 0.7×) so the fan stays legible; tips (at each child) are untouched. ≤3 children → 1× (no
 *  change for ordinary maps). Pure. */
export function fanTrunkFactor(fanCount?: number): number {
  const n = fanCount ?? 0;
  if (n <= 3) return 1;
  return Math.max(0.7, 1 - (n - 3) * 0.08);
}

/** Chunky-trunk → fine-tip half-widths by the child's depth (MindManager weight: mains thick, subs
 *  progressively thinner), scaled by the map's branch-growth weight. `fanCount` (the parent's child
 *  count) thins the trunk for dense fans so the shared origin doesn't blob. */
export function branchWidths(
  depth: number,
  growth?: BranchGrowth,
  fanCount?: number,
): { trunk: number; tip: number } {
  const f = branchGrowthFactor(growth);
  return {
    trunk: Math.max(7.5 - depth * 1.2, 3) * f * fanTrunkFactor(fanCount),
    tip: Math.max(2.4 - depth * 0.3, 0.9) * f,
  };
}

/** Where a box's left, right, top and bottom are drawn, halfway along each: an outline such as a star or a
 *  parallelogram lies within its box there. */
export function drawnSides(box: Box): Record<AttachSide, number> {
  const { cx, cy, w, h } = box;
  return {
    left: cx - (outlineReach(box, -1, 0) ?? w / 2),
    right: cx + (outlineReach(box, 1, 0) ?? w / 2),
    top: cy - (outlineReach(box, 0, -1) ?? h / 2),
    bottom: cy + (outlineReach(box, 0, 1) ?? h / 2),
  };
}

/** The single origin on the parent's `side` + the child's near-end entry, both tucked INTO the boxes
 *  (by `overlap`) so the branch always touches and the chunky bases merge into one trunk. The child
 *  entry slides toward the origin's level ("enter from the near end"): the top child connects at its
 *  lower end, the bottom child at its upper end, a level child at its mid. An outlined child has nothing
 *  drawn at its ends: always at its mid. */
export function branchEndpoints(
  parent: Box,
  child: Box,
  side: AttachSide,
  overlap = 7,
  endInset = 9,
): FloatingPoints {
  const ov = Math.min(overlap, parent.w / 2, parent.h / 2, child.w / 2, child.h / 2);
  const { left: pl, right: pr, top: pt, bottom: pb } = drawnSides(parent);
  const { left: cl, right: cr, top: ct, bottom: cb } = drawnSides(child);
  // Clamp the entry to the child's near edge, leaving a small inset so it lands on the rounded end.
  const slide = (lo: number, hi: number, v: number): number => {
    if (child.outline) return side === "left" || side === "right" ? child.cy : child.cx;
    const pad = Math.min(endInset, (hi - lo) / 2);
    return Math.max(lo + pad, Math.min(hi - pad, v));
  };
  if (side === "right")
    return { sx: pr - ov, sy: parent.cy, tx: cl + ov, ty: slide(ct, cb, parent.cy) };
  if (side === "left")
    return { sx: pl + ov, sy: parent.cy, tx: cr - ov, ty: slide(ct, cb, parent.cy) };
  if (side === "bottom")
    return { sx: parent.cx, sy: pb - ov, tx: slide(cl, cr, parent.cx), ty: ct + ov };
  return { sx: parent.cx, sy: pt + ov, tx: slide(cl, cr, parent.cx), ty: cb - ov };
}

const r2 = (n: number): number => Math.round(n * 100) / 100;

/** Filled tapered-ribbon path: leaves the origin straight out along `side` (so a single-origin fan
 *  stays monotonic — never crosses), eases into the child's near edge, and tapers trunk→tip with the
 *  width offset ⟂ the LOCAL tangent (even ribbon, trunk aligned to the branch). Pure. */
export function taperedRibbonPath(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  side: AttachSide,
  trunkHW: number,
  tipHW: number,
  bow = 0,
): string {
  const horizontal = side === "left" || side === "right";
  const dx = tx - sx;
  const dy = ty - sy;
  // Chord normal (also the degenerate-tangent fallback below).
  const chordLen = Math.hypot(dx, dy) || 1;
  const cnx = -dy / chordLen;
  const cny = dx / chordLen;
  // Straight-out departure along the side; ease in along the child's near-edge normal — plus an
  // optional perpendicular `bow` that arcs the WHOLE curve aside to route around an intervening box
  // (bow === 0 → byte-identical to the un-bowed ribbon, so branches with a clear path don't move).
  const c1x = (horizontal ? sx + dx * 0.5 : sx) + cnx * bow;
  const c1y = (horizontal ? sy : sy + dy * 0.5) + cny * bow;
  const c2x = (horizontal ? tx - dx * 0.5 : tx) + cnx * bow;
  const c2y = (horizontal ? ty : ty - dy * 0.5) + cny * bow;
  // Split the centre line at its middle and offset each half along its own normals: offsetting by the
  // end normals alone thinned a steep branch to a hairline halfway, where it runs across them.
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const p0: Pt = [sx, sy];
  const p1: Pt = [c1x, c1y];
  const p2: Pt = [c2x, c2y];
  const p3: Pt = [tx, ty];
  const a = mid(p0, p1);
  const b = mid(p1, p2);
  const c = mid(p2, p3);
  const d = mid(a, b);
  const e = mid(b, c);
  const m = mid(d, e);
  const half = (trunkHW + tipHW) / 2;
  const chord: Pt = [cnx, cny];
  const first = offsetCubic([p0, a, d, m], trunkHW, half, chord);
  const last = offsetCubic([m, e, c, p3], half, tipHW, chord);
  const at = ([x, y]: Pt) => `${r2(x)} ${r2(y)}`;
  const curve = ([, q, r, end]: Pt[]) => `C ${at(q)} ${at(r)} ${at(end)}`;
  return [
    `M ${at(first.left[0])}`,
    curve(first.left),
    curve(last.left),
    `L ${at(last.right[3])}`,
    curve(last.right.toReversed()),
    curve(first.right.toReversed()),
    "Z",
  ].join(" ");
}

type Pt = [number, number];

/** Both edges of a cubic with a width running from `from` to `to` (half-widths): each control point is
 *  moved along the mitred normal of the control-polygon legs meeting there. A leg with no length takes
 *  its neighbour's normal, and `fallback` when the whole curve is a point, so no ribbon collapses. */
function offsetCubic(points: Pt[], from: number, to: number, fallback: Pt) {
  const normals = [0, 1, 2].map((i): Pt | null => {
    const x = points[i + 1][0] - points[i][0];
    const y = points[i + 1][1] - points[i][1];
    const len = Math.hypot(x, y);
    return len < 1e-6 ? null : [-y / len, x / len];
  });
  const leg = (i: number): Pt =>
    normals[i] ?? normals.slice(i + 1).find(Boolean) ?? normals.findLast(Boolean) ?? fallback;
  const left: Pt[] = [];
  const right: Pt[] = [];
  points.forEach(([x, y], i) => {
    const before = leg(Math.max(i - 1, 0));
    const after = leg(Math.min(i, 2));
    // Capped, so legs that double back don't throw a spike.
    const miter = Math.max(1 + before[0] * after[0] + before[1] * after[1], 0.5);
    const hw = from + ((to - from) * i) / 3;
    const ox = ((before[0] + after[0]) / miter) * hw;
    const oy = ((before[1] + after[1]) / miter) * hw;
    left.push([x + ox, y + oy]);
    right.push([x - ox, y - oy]);
  });
  return { left, right };
}

/** How far along the relationship its type pill sits. */
const PILL_AT = 0.72;

/** The relationship (cross-link) curve: a cubic that bows along the X axis, with both control points
 *  pinned to the horizontal midpoint. Shared by the live canvas edge (BranchEdge's sibling
 *  CrosslinkEdge) AND the SVG exporter so a relationship bows the SAME way on screen and in every
 *  export — canvas == export. Without this the canvas used React Flow's default bottom/top handles
 *  (a vertical bow) while the exporter drew this horizontal S, so the two disagreed. The label sits at
 *  the curve's geometric midpoint; the type pill further along it, clear of the label and the arrowhead. */
export function crosslinkBezier(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  curve?: number,
): {
  path: string;
  labelX: number;
  labelY: number;
  pillX: number;
  pillY: number;
  /** Where the line comes from at the target's end, and goes to at the source's: arrowheads follow these. */
  c1x: number;
  c1y: number;
  c2x: number;
  c2y: number;
} {
  // Bow PERPENDICULAR to the chord (not a fixed axis), so the arc leaves/enters each end smoothly
  // instead of looking pinned. `curve` is the signed perpendicular offset of the arc's midpoint (a
  // draggable handle / the inspector sets it); absent = a gentle auto-bow proportional to the span.
  const dx = tx - sx;
  const dy = ty - sy;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len; // unit perpendicular (left of the chord)
  const ny = dx / len;
  const bow = curve ?? len * 0.14;
  const c1x = sx + dx / 3 + nx * bow;
  const c1y = sy + dy / 3 + ny * bow;
  const c2x = tx - dx / 3 + nx * bow;
  const c2y = ty - dy / 3 + ny * bow;
  const path = `M ${r2(sx)} ${r2(sy)} C ${r2(c1x)} ${r2(c1y)} ${r2(c2x)} ${r2(c2y)} ${r2(tx)} ${r2(ty)}`;
  // Label at the cubic's midpoint (t=0.5).
  const labelX = (sx + 3 * c1x + 3 * c2x + tx) / 8;
  const labelY = (sy + 3 * c1y + 3 * c2y + ty) / 8;
  const at = (p0: number, p1: number, p2: number, p3: number, t: number) =>
    (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3 * p3;
  const pillX = at(sx, c1x, c2x, tx, PILL_AT);
  const pillY = at(sy, c1y, c2y, ty, PILL_AT);
  return { path, labelX, labelY, pillX, pillY, c1x, c1y, c2x, c2y };
}

/** The width of a relationship label's backing, and of its type pill. */
export const linkLabelWidth = (label: string): number => labelUnits(label) * 6.6 + 8;
export const linkPillWidth = (type: string): number => estimateTextWidth(type, 10) + 12;

/** Where the type pill goes: its spot on the curve, or right under the label when a short line has no room
 *  for both. */
export function pillSpot(
  at: { labelX: number; labelY: number; pillX: number; pillY: number },
  label: string,
  type: string,
): { pillX: number; pillY: number } {
  const { labelX, labelY, pillX, pillY } = at;
  const clash =
    !!label &&
    Math.abs(pillX - labelX) < (linkLabelWidth(label) + linkPillWidth(type)) / 2 + 2 &&
    Math.abs(pillY - labelY) < 18;
  return clash ? { pillX: labelX, pillY: labelY + 18 } : { pillX, pillY };
}

/** A React-Flow node reduced to what hit-testing needs: its top-left position + measured size. */
export interface RfNodeRect {
  id: string;
  position: { x: number; y: number };
  measured?: { width?: number; height?: number };
}

/** The id of the topmost node whose box contains the flow-space point (x,y), or null. Later nodes in
 *  the array paint on top, so the scan runs back-to-front. Pure — drives the drag-a-file-onto-a-topic
 *  drop hit-test. */
export function nodeAtPoint(nodes: RfNodeRect[], x: number, y: number): string | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    const w = n.measured?.width ?? 0;
    const h = n.measured?.height ?? 0;
    if (x >= n.position.x && x <= n.position.x + w && y >= n.position.y && y <= n.position.y + h)
      return n.id;
  }
  return null;
}

/** Invert crosslinkBezier's midpoint geometry: given where the user dragged the midpoint handle
 *  (px,py), return the signed `curve` (perpendicular bow) that puts the arc's midpoint there. The
 *  midpoint sits at chordMid + 0.75·curve·n (n = unit perpendicular), so curve = perp / 0.75. Only the
 *  perpendicular component of the drag matters; movement along the chord is ignored. Pure. */
export function curveFromHandle(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  px: number,
  py: number,
): number {
  const dx = tx - sx;
  const dy = ty - sy;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const perp = (px - (sx + tx) / 2) * nx + (py - (sy + ty) / 2) * ny;
  return perp / 0.75;
}

/** Right-angle "org-chart" connector: a uniform-width path from the parent's near-edge CENTRE to the
 *  child's near-edge centre via a shared mid bus (a vertical bus for top/bottom, horizontal for
 *  left/right) with small rounded corners. Org-down/org-up layouts use this instead of the organic
 *  taper, which reads wrong for a formal hierarchy. Siblings share the parent-edge point and the bus
 *  level, so they form the classic org "T". Pure → canvas (BranchEdge) and exporter share it. */
export function elbowPath(parent: Box, child: Box, side: AttachSide): string {
  // Endpoints on the facing edge centres (the org-chart "drop from the bottom-centre").
  const { sx, sy, tx, ty } = sideEndpoints(parent, child, side);
  if (side === "top" || side === "bottom") {
    const my = (sy + ty) / 2;
    const hx = Math.sign(tx - sx) || 1;
    const vy = Math.sign(my - sy) || 1;
    const r = Math.max(0, Math.min(6, Math.abs(tx - sx) / 2, Math.abs(my - sy), Math.abs(ty - my)));
    if (r < 0.5)
      return `M ${r2(sx)} ${r2(sy)} L ${r2(sx)} ${r2(my)} L ${r2(tx)} ${r2(my)} L ${r2(tx)} ${r2(ty)}`;
    return [
      `M ${r2(sx)} ${r2(sy)}`,
      `L ${r2(sx)} ${r2(my - vy * r)}`,
      `Q ${r2(sx)} ${r2(my)} ${r2(sx + hx * r)} ${r2(my)}`,
      `L ${r2(tx - hx * r)} ${r2(my)}`,
      `Q ${r2(tx)} ${r2(my)} ${r2(tx)} ${r2(my + vy * r)}`,
      `L ${r2(tx)} ${r2(ty)}`,
    ].join(" ");
  }
  // Horizontal bus (left/right) — kept general though org layouts use the vertical case above.
  const mx = (sx + tx) / 2;
  const vy = Math.sign(ty - sy) || 1;
  const hx = Math.sign(mx - sx) || 1;
  const r = Math.max(0, Math.min(6, Math.abs(ty - sy) / 2, Math.abs(mx - sx), Math.abs(tx - mx)));
  if (r < 0.5)
    return `M ${r2(sx)} ${r2(sy)} L ${r2(mx)} ${r2(sy)} L ${r2(mx)} ${r2(ty)} L ${r2(tx)} ${r2(ty)}`;
  return [
    `M ${r2(sx)} ${r2(sy)}`,
    `L ${r2(mx - hx * r)} ${r2(sy)}`,
    `Q ${r2(mx)} ${r2(sy)} ${r2(mx)} ${r2(sy + vy * r)}`,
    `L ${r2(mx)} ${r2(ty - vy * r)}`,
    `Q ${r2(mx)} ${r2(ty)} ${r2(mx + hx * r)} ${r2(ty)}`,
    `L ${r2(tx)} ${r2(ty)}`,
  ].join(" ");
}

// ── Selectable connector styles ───────────────────────────────────────────────────────────────────
// The per-map connector style (MindManager's Line Style picker). "organic" is the adaptive default
// (chunky taper, or an org-chart elbow on org layouts); the rest force one shape everywhere.
export type ConnectorStyle = "organic" | "curved" | "elbow" | "straight";

/** Parent's near-edge centre + child's near-edge centre, on the parent's attach `side` — the endpoints
 *  for the uniform-stroke connector styles (straight / curved / elbow). */
export function sideEndpoints(parent: Box, child: Box, side: AttachSide): FloatingPoints {
  const p = drawnSides(parent);
  const c = drawnSides(child);
  if (side === "right") return { sx: p.right, sy: parent.cy, tx: c.left, ty: child.cy };
  if (side === "left") return { sx: p.left, sy: parent.cy, tx: c.right, ty: child.cy };
  if (side === "bottom") return { sx: parent.cx, sy: p.bottom, tx: child.cx, ty: c.top };
  return { sx: parent.cx, sy: p.top, tx: child.cx, ty: c.bottom };
}

/** A straight (direct) connector: one uniform line from the parent's edge to the child's near edge. */
export function straightPath(parent: Box, child: Box, side: AttachSide): string {
  const { sx, sy, tx, ty } = sideEndpoints(parent, child, side);
  return `M ${r2(sx)} ${r2(sy)} L ${r2(tx)} ${r2(ty)}`;
}

/** A smooth uniform curved connector: leaves the parent perpendicular to its `side` and eases into the
 *  child's near edge. */
export function curvedPath(parent: Box, child: Box, side: AttachSide): string {
  const { sx, sy, tx, ty } = sideEndpoints(parent, child, side);
  const horizontal = side === "left" || side === "right";
  const c1x = horizontal ? (sx + tx) / 2 : sx;
  const c1y = horizontal ? sy : (sy + ty) / 2;
  const c2x = horizontal ? (sx + tx) / 2 : tx;
  const c2y = horizontal ? ty : (sy + ty) / 2;
  return `M ${r2(sx)} ${r2(sy)} C ${r2(c1x)} ${r2(c1y)} ${r2(c2x)} ${r2(c2y)} ${r2(tx)} ${r2(ty)}`;
}

export interface BranchRender {
  /** SVG path `d`. */
  d: string;
  /** Set for the filled organic ribbon; null when the branch is a uniform stroke. */
  fill: string | null;
  /** Set for the uniform-stroke styles (elbow / straight / curved / dashed); null for the ribbon. */
  stroke: string | null;
  width: number;
  /** SVG stroke-dasharray ("" = solid). */
  dash: string;
}

/** The box around the centre line of a branch that `bow` arcs aside (taperedRibbonPath's own curve). */
export function bowedBranchBox(parent: Box, child: Box, side: AttachSide, bow: number) {
  const { sx, sy, tx, ty } = branchEndpoints(parent, child, side);
  const horizontal = side === "left" || side === "right";
  const dx = tx - sx;
  const dy = ty - sy;
  const len = Math.hypot(dx, dy) || 1;
  const c1x = (horizontal ? sx + dx / 2 : sx) - (dy / len) * bow;
  const c1y = (horizontal ? sy : sy + dy / 2) + (dx / len) * bow;
  const c2x = (horizontal ? tx - dx / 2 : tx) - (dy / len) * bow;
  const c2y = (horizontal ? ty : ty - dy / 2) + (dx / len) * bow;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const u = 1 - t;
    xs.push(u * u * u * sx + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * tx);
    ys.push(u * u * u * sy + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * ty);
  }
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** The perpendicular `bow` (signed offset of the tapered ribbon's control points) that routes a branch
 *  AROUND any node box (`others`, minus the two endpoint nodes `srcId`/`tgtId`) its straight path would
 *  otherwise pass behind. Returns 0 when the path is already clear (so a clear branch is byte-identical
 *  to before) AND when no displacement up to `maxBow` clears it — i.e. it NEVER returns a bow that still
 *  crosses a box: a branch is either fully cleared or left straight. Tries BOTH perpendicular directions
 *  and keeps the smallest |bow| that clears every nearby box. Pure → the canvas (sync stashes it on
 *  `data.attachBow`) and the SVG exporter both call it with the same boxes, so canvas == export. Only
 *  the tapered ribbon honours it. */
export function bowToClear(
  parent: Box,
  child: Box,
  side: AttachSide,
  others: readonly { id: string; box: Box }[],
  srcId: string,
  tgtId: string,
  margin = 8,
): number {
  if (others.length === 0) return 0;
  const { sx, sy, tx, ty } = branchEndpoints(parent, child, side);
  const horizontal = side === "left" || side === "right";
  const dx = tx - sx;
  const dy = ty - sy;
  const len = Math.hypot(dx, dy) || 1;
  const cnx = -dy / len;
  const cny = dx / len;
  const b1x = horizontal ? sx + dx * 0.5 : sx;
  const b1y = horizontal ? sy : sy + dy * 0.5;
  const b2x = horizontal ? tx - dx * 0.5 : tx;
  const b2y = horizontal ? ty : ty - dy * 0.5;
  // Cap the displacement so a bow can't fling wildly, but leave enough room to actually clear a box
  // wider than the branch is long (a short branch passing a big sibling needs a bow > its own length).
  const maxBow = Math.min(Math.max(len * 1.5, 180), 360);
  // Sample the centerline finely enough (~4px spacing, scaled to the bowed curve's length) that a short
  // obstacle box can't slip BETWEEN two samples — a coarse sampler would judge such a box cleared and
  // accept a bow whose true centerline still crosses it (the displaced-and-still-crossing failure).
  const samples = Math.min(Math.max(Math.ceil((len + maxBow) / 4), 120), 400);
  // Boxes (minus the endpoint nodes) overlapping the chord's bbox inflated by `pad`. The un-bowed cubic
  // stays inside the chord bbox, so band(margin) is all that can block a straight branch; a bowed branch
  // sweeps up to ~maxBow perpendicular, so band(maxBow+margin) is everything any bow ≤ maxBow can hit.
  const band = (pad: number): Box[] => {
    const loX = Math.min(sx, tx) - pad;
    const hiX = Math.max(sx, tx) + pad;
    const loY = Math.min(sy, ty) - pad;
    const hiY = Math.max(sy, ty) + pad;
    const out: Box[] = [];
    for (const o of others) {
      if (o.id === srcId || o.id === tgtId) continue;
      const b = o.box;
      if (
        b.cx + b.w / 2 >= loX &&
        b.cx - b.w / 2 <= hiX &&
        b.cy + b.h / 2 >= loY &&
        b.cy - b.h / 2 <= hiY
      )
        out.push(b);
    }
    return out;
  };
  // Whether the bowed centerline runs through ANY box in `boxes` (inside box+margin).
  const hits = (bow: number, boxes: readonly Box[]): boolean => {
    const c1x = b1x + cnx * bow;
    const c1y = b1y + cny * bow;
    const c2x = b2x + cnx * bow;
    const c2y = b2y + cny * bow;
    // Sample t ∈ [0, 1] INCLUSIVE — the endpoints (t=0/1) matter: a box sitting on a fixed branch
    // endpoint can't be cleared by any bow (the cubic always passes through it), so it must be seen
    // and the branch left straight rather than displaced with the endpoint still inside the box.
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const u = 1 - t;
      xs.push(u * u * u * sx + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * tx);
      ys.push(u * u * u * sy + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * ty);
    }
    // The curve stays inside its control points' bounds: most boxes of a wide fan are ruled out here.
    const loX = Math.min(sx, tx, c1x, c2x);
    const hiX = Math.max(sx, tx, c1x, c2x);
    const loY = Math.min(sy, ty, c1y, c2y);
    const hiY = Math.max(sy, ty, c1y, c2y);
    return boxes.some((b) => {
      const w = b.w / 2 + margin;
      const h = b.h / 2 + margin;
      if (b.cx + w <= loX || b.cx - w >= hiX || b.cy + h <= loY || b.cy - h >= hiY) return false;
      return xs.some((x, i) => Math.abs(x - b.cx) < w && Math.abs(ys[i] - b.cy) < h);
    });
  };
  // Fast path (the common case — a clear branch): only the tight band can block the straight cubic, and
  // if nothing there is penetrated the branch is already clear, so skip the wider scan entirely.
  const tight = band(margin);
  if (tight.length === 0 || !hits(0, tight)) return 0;
  // It grazes → search BOTH perpendicular directions over the full swept region for the smallest |bow|
  // that clears every box; keep the smaller. If neither direction clears within maxBow (boxes straddling
  // the chord, or a box over an endpoint), return 0 — leave the branch straight rather than displace it
  // into something it still overlaps.
  const wide = band(maxBow + margin);
  const step = Math.max(4, margin);
  let best = 0;
  let bestAbs = Number.POSITIVE_INFINITY;
  for (const dir of [-1, 1] as const) {
    for (let bow = dir * step; Math.abs(bow) <= maxBow; bow += dir * step) {
      if (!hits(bow, wide)) {
        if (Math.abs(bow) < bestAbs) {
          bestAbs = Math.abs(bow);
          best = bow;
        }
        break;
      }
    }
  }
  return best;
}

/** Resolve a branch edge to its path + paint, honouring the map's connector style + a per-branch dash.
 *  ONE shared decision so the live canvas (BranchEdge) and the SVG exporter render identically
 *  (canvas == export). `attachSide` is the per-parent fan side; `elbow` marks an org-chart branch
 *  (used only for the adaptive "organic" style). A dashed branch can't be a filled ribbon, so it
 *  falls back to a uniform stroked curve. `bow` arcs the tapered ribbon around an intervening box
 *  (from `bowToClear`; 0 = straight, the default — only the tapered ribbon honours it). */
export function branchRender(
  parent: Box,
  child: Box,
  attachSide: AttachSide,
  data: {
    depth?: number;
    branchColor?: string;
    elbow?: boolean;
    connectorStyle?: ConnectorStyle;
    dash?: "solid" | "dashed" | "dotted";
    branchGrowth?: BranchGrowth;
    fanCount?: number;
  },
  bow = 0,
): BranchRender {
  const color = data.branchColor ?? "#999";
  const dashArr = data.dash === "dashed" ? "6 4" : data.dash === "dotted" ? "2 4" : "";
  const cs = data.connectorStyle ?? "organic";
  const effective = cs === "organic" ? (data.elbow ? "elbow" : "taper") : cs;
  if (effective === "taper" && !dashArr) {
    const ep = branchEndpoints(parent, child, attachSide);
    const { trunk, tip } = branchWidths(data.depth ?? 1, data.branchGrowth, data.fanCount);
    return {
      d: taperedRibbonPath(ep.sx, ep.sy, ep.tx, ep.ty, attachSide, trunk, tip, bow),
      fill: color,
      stroke: null,
      width: 0,
      dash: "",
    };
  }
  const elbowSide: AttachSide = data.elbow
    ? child.cy >= parent.cy
      ? "bottom"
      : "top"
    : attachSide;
  const d =
    effective === "elbow"
      ? elbowPath(parent, child, elbowSide)
      : effective === "straight"
        ? straightPath(parent, child, attachSide)
        : curvedPath(parent, child, attachSide); // "curved", or a dashed taper
  const width =
    Math.max(1.6, 3.4 - (data.depth ?? 1) * 0.5) * branchGrowthFactor(data.branchGrowth);
  return { d, fill: null, stroke: color, width, dash: dashArr };
}

/** Whether a branch renders as the organic tapered ribbon — the ONLY style that honours `bow`. Mirrors
 *  branchRender's `effective === "taper" && !dashArr`, so callers skip the obstacle-bow computation for
 *  elbow/straight/curved/dashed branches (where the bow would be discarded). One source of truth. */
export function isTaperBranch(data: {
  elbow?: boolean;
  connectorStyle?: ConnectorStyle;
  dash?: "solid" | "dashed" | "dotted";
}): boolean {
  const cs = data.connectorStyle ?? "organic";
  return cs === "organic" && !data.elbow && data.dash !== "dashed" && data.dash !== "dotted";
}
