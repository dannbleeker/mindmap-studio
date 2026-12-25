import type { MindMapDoc } from "../../model/types";
import type { LayoutKind } from "../contract";
import { computeBraces } from "./brace";
import {
  type Box,
  attachSideFor,
  axisForLayoutKind,
  bowToClear,
  computeAxisByParent,
  isTaperBranch,
  outlineOf,
} from "./floating";
import { computeLayout, estimateSizeOf } from "./layout";
import { project } from "./project";
import type { EdgeData, FlowEdge, TopicNode } from "./types";

// The PURE core of FlowMindMap.sync(): turn the canonical model into the React Flow node + edge arrays
// the canvas renders. Project → lay out (measured sizes win over estimates) → derive each node's box
// once → stamp per-branch attachSide/attachBow (the SAME shared floating.ts geometry the SVG exporter
// uses, so canvas == export) → carry the selection + filter-dimming flags. No React / refs / setState
// here — the component wrapper owns docRef, setRenderDoc and setNodes/setEdges — which makes this whole
// transform unit-testable in isolation.

/** Minimal shape of a live React Flow node we read for measured sizing (its full type is heavier). */
export interface MeasuredNode {
  id: string;
  measured?: { width?: number; height?: number } | null;
}

export interface BuildFlowStateArgs {
  doc: MindMapDoc;
  palette: string[];
  numbered: boolean;
  /** Precomputed by the caller: `doc.meta?.freeform ? "freeform" : direction`. */
  kind: LayoutKind;
  /** The live React Flow nodes — their measured sizes override the content estimate when present. */
  measured: readonly MeasuredNode[];
  /** The topic open in the inline editor. */
  editingId?: string | null;
  selectedIds: ReadonlySet<string>;
  selectedEdgeId: string | null;
  /** Power-filter "lit" set (matches + their ancestors); null = filter off, nothing dimmed. */
  litIds: ReadonlySet<string> | null;
  /** When true, non-lit nodes/edges are HIDDEN instead of dimmed (the filter's "hide" mode). */
  hideUnmatched?: boolean;
  /** Find-result set: these nodes get a highlight ring. null = no active search. */
  highlightIds?: ReadonlySet<string> | null;
  /** The map `doc` is a branch of, when that is shown alone. */
  whole?: MindMapDoc;
  /** Library map titles by id, for the label on a roll-up topic. */
  rollupTitles?: ReadonlyMap<string, string>;
}

export function buildFlowState(args: BuildFlowStateArgs): {
  nodes: TopicNode[];
  edges: FlowEdge[];
} {
  const { doc, palette, numbered, kind, measured, selectedIds, selectedEdgeId } = args;
  const highlightIds = args.highlightIds ?? null;
  // "Hide" filter mode: when on, non-lit nodes/edges are removed from the canvas (React Flow `hidden`)
  // instead of dimmed. Matches keep their layout positions, so the map reads as a spotlight.
  const hideUnmatched = !!args.hideUnmatched && !!args.litIds;
  // The topic being typed in stays, whatever the filter makes of it: its editor would go with it.
  const litIds =
    hideUnmatched && args.litIds && args.editingId
      ? new Set([...args.litIds, args.editingId])
      : args.litIds;
  const proj = project(doc, palette, numbered, kind, args.rollupTitles, args.whole);
  const est = estimateSizeOf(proj.nodes);
  // Index the live nodes by id ONCE; sizeOf is called a multiple of N times per layout pass.
  const measuredById = new Map(measured.map((n) => [n.id, n]));
  const sizeOf = (id: string) => {
    const m = measuredById.get(id);
    return m?.measured?.width && m?.measured?.height
      ? { width: m.measured.width, height: m.measured.height }
      : est(id);
  };
  const pos = computeLayout(proj.nodes, proj.edges, sizeOf, kind);
  const nodes: TopicNode[] = proj.nodes.map((n) => ({
    ...n,
    // React Flow hides a node it has no size for until it is measured again, which takes the focus and the
    // caret from an editor open in it. The others are measured afresh: their size may be about to change.
    ...(n.id === args.editingId
      ? { measured: measuredById.get(n.id)?.measured ?? undefined }
      : null),
    position: pos.get(n.id) ?? { x: 0, y: 0 },
    selected: selectedIds.has(n.id),
    // A hidden node isn't measured again: without the size it had, the next layout would go by an estimate.
    ...(hideUnmatched && litIds && !litIds.has(n.id)
      ? { hidden: true, measured: measuredById.get(n.id)?.measured ?? undefined }
      : {}),
    data:
      litIds || highlightIds
        ? {
            ...n.data,
            ...(litIds ? { dimmed: !litIds.has(n.id) } : null),
            ...(highlightIds ? { matched: highlightIds.has(n.id) } : null),
          }
        : n.data,
  }));

  // The "{" forks of a brace map replace the tapered branch ribbons; cross-links stay.
  const forked = new Set(computeBraces(doc, kind).map((b) => b.parentId));
  // Each node's box, computed ONCE per pass and reused for the attach-side fan + obstacle bow.
  const boxById = new Map<string, Box>();
  for (const n of proj.nodes) {
    const p = pos.get(n.id);
    if (!p || (hideUnmatched && litIds && !litIds.has(n.id))) continue; // hidden: nothing to go around
    const z = sizeOf(n.id);
    const at = { cx: p.x + z.width / 2, cy: p.y + z.height / 2, w: z.width, h: z.height };
    boxById.set(n.id, { ...at, outline: outlineOf(n.data) });
  }
  const rectOf = (id: string): Box | null => boxById.get(id) ?? null;
  const axisByParent = computeAxisByParent(proj.edges, rectOf, axisForLayoutKind(kind));
  const allBoxes = [...boxById.entries()].map(([id, box]) => ({ id, box }));
  const edges: FlowEdge[] = proj.edges.map((e) => {
    let data = e.data;
    if (!e.data?.crosslink) {
      const pb = rectOf(e.source);
      const cb = rectOf(e.target);
      const attachSide =
        pb && cb ? attachSideFor(pb, cb, axisByParent.get(e.source) ?? "h") : undefined;
      // Only the tapered ribbon honours the bow → skip the work for elbow/straight/curved/dashed.
      const attachBow =
        pb && cb && attachSide && isTaperBranch(e.data ?? {})
          ? bowToClear(pb, cb, attachSide, allBoxes, e.source, e.target)
          : 0;
      data = { ...(e.data as EdgeData), attachSide, attachBow };
    }
    if (litIds) {
      data = { ...(data as EdgeData), dimmed: !(litIds.has(e.source) && litIds.has(e.target)) };
    }
    // Stamp the map-wide accent onto relationships so CrosslinkEdge can use it as the default stroke.
    if (e.data?.crosslink && doc.meta?.accentColor) {
      data = { ...(data as EdgeData), accent: doc.meta.accentColor };
    }
    // Hide an edge when a fork stands for its ribbon OR (in hide-filter mode) either endpoint is unlit.
    const hidden =
      (!e.data?.crosslink && forked.has(e.source)) ||
      (hideUnmatched && litIds ? !(litIds.has(e.source) && litIds.has(e.target)) : false);
    return {
      ...e,
      // Persist the selected relationship's halo across re-projection (mirrors the node path).
      selected: e.id === selectedEdgeId,
      ...(hidden ? { hidden: true } : {}),
      data,
    };
  });
  return { nodes, edges };
}
