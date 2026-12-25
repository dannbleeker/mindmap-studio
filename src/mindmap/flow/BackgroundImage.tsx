import { ViewportPortal, useEdges, useNodes } from "@xyflow/react";
import type { MindMapDoc } from "../../model/types";
import type { LayoutKind } from "../contract";
import { EXPORT_MARGIN, type NodeRect, mapBounds } from "./exportSvg";
import type { FlowEdge } from "./types";

// The per-map canvas background image, drawn in flow space via ViewportPortal so it pans/zooms with
// the map and sits behind every node/edge/boundary. It covers what the SVG exporter's <image> covers, so
// canvas == export. The data: URL lives in doc.meta.backgroundImage. On top of the background
// colour (which the wrapper div paints), so the colour shows only where the image is transparent.

export function BackgroundImage({ doc, kind }: { doc: MindMapDoc; kind: LayoutKind }) {
  const url = doc.meta?.backgroundImage;
  return url ? <Picture url={url} doc={doc} kind={kind} /> : null;
}

function Picture({ url, doc, kind }: { url: string; doc: MindMapDoc; kind: LayoutKind }) {
  const nodes = useNodes();
  const edges = useEdges<FlowEdge>();
  const rects = new Map<string, NodeRect>();
  for (const n of nodes)
    if (!n.hidden && n.measured?.width)
      rects.set(n.id, { ...n.position, w: n.measured.width, h: n.measured.height ?? 0 });
  if (rects.size === 0) return null; // nodes not measured yet

  const box = mapBounds(doc, rects, edges, kind);
  const x = box.x - EXPORT_MARGIN;
  const y = box.y - EXPORT_MARGIN;
  const width = box.w + 2 * EXPORT_MARGIN;
  const height = box.h + 2 * EXPORT_MARGIN;

  return (
    <ViewportPortal>
      <img
        src={url}
        alt=""
        aria-hidden="true"
        draggable={false}
        style={{
          position: "absolute",
          left: x,
          top: y,
          width,
          height,
          objectFit: "cover",
          pointerEvents: "none",
          // ViewportPortal content paints above the node/edge panes by DOM order; a negative z drops
          // this opaque picture behind them, and behind the backdrop, boundaries and shapes, which are at -1. The image still sits
          // above the canvas dot-grid + background colour.
          zIndex: -2,
        }}
      />
    </ViewportPortal>
  );
}
