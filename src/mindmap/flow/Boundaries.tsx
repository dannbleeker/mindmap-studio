import { ViewportPortal, useNodes } from "@xyflow/react";
import { type CSSProperties, memo, useMemo } from "react";
import type { Boundary } from "../../model/types";
import { boundaryBoxes } from "./boundaryGeometry";
import { fadedIn } from "./faded";
import { type Rect, boundaryPath, dashArray, svgId } from "./geometry";
import { readableTextOn, resolveBoundaryStyle } from "./style";

// Filled boundary boxes, rendered in the flow coordinate space via ViewportPortal so they
// pan/zoom with the map. Each box is the padded bbox of its member nodes (read from their
// live measured rects), with a label chip — a MindManager-style enclosure. Geometry +
// colours come from ./style so the SVG export draws an identical box.

// Title-tab layout: a filled tab fused to the top edge of the outline (replacing the old floating
// pill). Colours come per-box from the resolved style, so a recoloured boundary re-tints its tab too.
const tabBase: CSSProperties = {
  position: "absolute",
  boxSizing: "border-box",
  padding: "2px 9px",
  lineHeight: "15px",
  fontSize: 11.5,
  fontWeight: 600,
  whiteSpace: "nowrap",
  unicodeBidi: "plaintext", // as a topic's title: Hebrew and Arabic run from right to left
};

// The clickable border rim (px). The box interior stays pointer-transparent (so enclosed nodes still
// drag + the marquee still works); only this thin frame + the label chip select the boundary.
const RIM = 6;
const RIM_SIDES = [
  { side: "top", style: { top: 0, left: 0, right: 0, height: RIM } },
  { side: "bottom", style: { bottom: 0, left: 0, right: 0, height: RIM } },
  { side: "left", style: { top: 0, bottom: 0, left: 0, width: RIM } },
  { side: "right", style: { top: 0, bottom: 0, right: 0, width: RIM } },
] as const;

function Boundaries({
  boundaries,
  selectedId,
  onSelect,
  onContextMenu,
  accent,
}: {
  boundaries: readonly Boundary[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Right-click a boundary → open its context menu (recolour / shape / delete). */
  onContextMenu?: (e: React.MouseEvent, id: string) => void;
  /** Map-wide accent (meta.accentColor): the default colour for boundaries with no own colour. */
  accent?: string;
}) {
  const nodes = useNodes();
  // Resolve each boundary's bbox once per node/boundary change instead of on every parent re-render
  // (panning, selection, menus, …). `nodes` gets a fresh reference whenever a member moves, so the
  // boxes still track drags live — same output, just not recomputed when nothing geometric changed.
  const boxes = useMemo(() => {
    if (boundaries.length === 0) return [];
    const rects = new Map<string, Rect>();
    for (const n of nodes)
      if (!n.hidden)
        rects.set(n.id, { ...n.position, w: n.measured?.width ?? 0, h: n.measured?.height ?? 0 });
    return boundaryBoxes(boundaries, rects);
  }, [nodes, boundaries]);

  if (boxes.length === 0) return null;
  const faded = fadedIn(nodes);

  return (
    <ViewportPortal>
      {boxes.map(({ boundary, label, tab: spot, x, y, w, h }) => {
        const { id, shape } = boundary;
        const style = resolveBoundaryStyle(boundary.color, accent);
        const selected = id === selectedId;
        const d = boundaryPath(shape, 0, 0, w, h);
        const gid = svgId("bgrad", id);
        const dash = dashArray(boundary.dash);
        const tab: CSSProperties = {
          ...tabBase,
          left: (spot?.x ?? x) - x,
          top: (spot?.y ?? y) - y,
          height: spot?.h,
          borderRadius: spot?.y === y ? "0 0 7px 7px" : "7px 7px 0 0",
          background: style.stroke,
          color: readableTextOn(style.stroke),
        };
        return (
          <div
            key={id}
            style={{
              position: "absolute",
              left: x,
              top: y,
              width: w,
              height: h,
              // The box itself never blocks pointer events — enclosed nodes keep dragging and the
              // marquee keeps working. The rim strips + tab below opt back in to catch selection.
              pointerEvents: "none",
              opacity: faded(boundary.nodeIds) ? 0.22 : undefined,
            }}
          >
            {/* biome-ignore lint/a11y/noSvgWithoutTitle: decorative enclosure outline (aria-hidden) */}
            <svg
              width={w}
              height={h}
              style={{ position: "absolute", inset: 0, overflow: "visible", zIndex: -1 }} // behind its topics, as in an export
              aria-hidden
            >
              <defs>
                <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor={style.fillTop} />
                  <stop offset="1" stopColor={style.fillBottom} />
                </linearGradient>
              </defs>
              {/* Selection halo (view-only, additive — never exported, so canvas == export holds). */}
              {selected ? (
                <path d={d} fill="none" stroke={style.stroke} strokeWidth={5} opacity={0.35} />
              ) : null}
              <path
                d={d}
                fill={`url(#${gid})`}
                stroke={style.stroke}
                strokeWidth={1.5}
                strokeDasharray={dash || undefined}
              />
            </svg>
            {label ? (
              onSelect ? (
                <button
                  type="button"
                  className="nodrag nopan"
                  onClick={() => onSelect(id)}
                  onContextMenu={(e) => onContextMenu?.(e, id)}
                  title={`Select boundary "${label}"`}
                  style={{ ...tab, cursor: "pointer", pointerEvents: "auto", border: "none" }}
                >
                  {label}
                </button>
              ) : (
                <div style={tab}>{label}</div>
              )
            ) : null}
            {onSelect
              ? RIM_SIDES.map(({ side, style: rim }) => (
                  <button
                    key={side}
                    type="button"
                    className="nodrag nopan"
                    aria-label={`Select boundary${label ? ` "${label}"` : ""}`}
                    onClick={() => onSelect(id)}
                    onContextMenu={(e) => onContextMenu?.(e, id)}
                    style={{
                      position: "absolute",
                      ...rim,
                      padding: 0,
                      border: "none",
                      background: "transparent",
                      pointerEvents: "auto",
                      cursor: "pointer",
                    }}
                  />
                ))
              : null}
          </div>
        );
      })}
    </ViewportPortal>
  );
}

const MemoBoundaries = memo(Boundaries);
export { MemoBoundaries as Boundaries };
