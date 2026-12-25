import type { MapNode, MindMapDoc, NodeShape } from "../../model/types";
import type { LayoutKind } from "../contract";
import { drawnSides } from "./floating";
import { type Rect, r2 } from "./geometry";
import { BRACE_GAP } from "./style";

// Brace-map connectors: a "{" fork joining a parent to its children, the Thinking-Maps brace.
// Pure geometry shared by the on-canvas overlay (BraceConnectors) and the SVG exporter, so the
// screen and the export stay identical. A fork is a vertical spine spanning the children's
// centres, a horizontal stub from the spine to each child, and a tee from the parent to the spine.

/** One brace group: a parent and the children it forks to (visible children only). */
export interface BraceGroup {
  parentId: string;
  childIds: string[];
}

export interface BraceGeometry {
  spineX: number;
  spineTop: number;
  spineBottom: number;
  parentRightX: number;
  parentTeeY: number;
  stubs: { y: number; fromX: number; toX: number }[];
}

/** A topic's box, and the outline it is drawn as, if any. */
export type BraceRect = Rect & { outline?: NodeShape };

/** Resolve a parent + its children rects into the fork's line coordinates (flow space). */
export function braceGeometry(parent: BraceRect, children: BraceRect[]): BraceGeometry {
  const drawn = ({ x, y, w, h, outline }: BraceRect) =>
    drawnSides({ cx: x + w / 2, cy: y + h / 2, w, h, outline });
  const centerY = (c: Rect) => c.y + c.h / 2;
  const ys = children.map(centerY);
  // The spine reaches the parent's centre, also where a child's own layout pushed the children past it.
  const parentTeeY = parent.y + parent.h / 2;
  const spineTop = Math.min(parentTeeY, ...ys);
  const spineBottom = Math.max(parentTeeY, ...ys);
  const childrenLeft = Math.min(...children.map((c) => c.x));
  const spineX = childrenLeft - BRACE_GAP;
  return {
    spineX,
    spineTop,
    spineBottom,
    parentRightX: drawn(parent).right,
    parentTeeY,
    stubs: children.map((c) => ({ y: centerY(c), fromX: spineX, toX: drawn(c).left })),
  };
}

/** The fork as an SVG path `d` (spine + child stubs + parent tee), absolute coords — for export. */
export function bracePath(g: BraceGeometry): string {
  const segs = [
    `M ${r2(g.parentRightX)} ${r2(g.parentTeeY)} L ${r2(g.spineX)} ${r2(g.parentTeeY)}`,
    `M ${r2(g.spineX)} ${r2(g.spineTop)} L ${r2(g.spineX)} ${r2(g.spineBottom)}`,
  ];
  for (const s of g.stubs) segs.push(`M ${r2(s.fromX)} ${r2(s.y)} L ${r2(s.toX)} ${r2(s.y)}`);
  return segs.join(" ");
}

/** Walk the doc for every visible parent→children grouping (the brace-map forks). A branch with a layout of
 *  its own has the ribbons of that one instead, and one laid out as a brace map has forks in any other. */
export function computeBraces(doc: MindMapDoc, kind: LayoutKind): BraceGroup[] {
  if (kind === "freeform") return []; // draws its own connectors
  const out: BraceGroup[] = [];
  const walk = (n: MapNode, outer: boolean): void => {
    if (n.collapsed || n.children.length === 0) return;
    // The central topic's is the map's, whatever it holds itself.
    const brace = n.layout && n !== doc.root ? n.layout === "brace" : outer;
    if (brace) out.push({ parentId: n.id, childIds: n.children.map((c) => c.id) });
    for (const c of n.children) walk(c, brace);
  };
  walk(doc.root, kind === "brace");
  for (const f of doc.floatingTopics ?? []) walk(f, kind === "brace");
  return out;
}
