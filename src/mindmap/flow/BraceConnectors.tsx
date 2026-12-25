import { ViewportPortal, useNodes } from "@xyflow/react";
import { memo, useMemo } from "react";
import { type BraceGeometry, type BraceGroup, type BraceRect, braceGeometry } from "./brace";
import { outlineOf } from "./floating";
import { BRACE_STROKE } from "./style";
import type { TopicData } from "./types";

// Brace-map connectors: a "{" fork per parent, drawn in flow space via ViewportPortal so it
// pans/zooms with the map. Lines are plain bordered divs (like the summary bracket), positioned
// from the shared braceGeometry — so the SVG export matches exactly.

const DIMMED_LINE = 0.12; // as the branch lines

const line = (style: React.CSSProperties): React.CSSProperties => ({
  position: "absolute",
  pointerEvents: "none",
  ...style,
});

/** A brace group resolved to its drawable geometry from the live node rects. */
interface ResolvedBrace {
  parentId: string;
  g: BraceGeometry;
  /** Faded as a whole, and which of the children are. */
  dimmed: boolean;
  dimmedKids: boolean[];
}

function BraceConnectors({ braces }: { braces: BraceGroup[] }) {
  const nodes = useNodes();
  // Resolve each "{" fork's geometry once per node/brace change rather than on every parent
  // re-render. `nodes` is a fresh reference whenever a member moves, so the forks still track drags
  // live — same geometry, just not recomputed when nothing geometric changed.
  const resolved = useMemo<ResolvedBrace[]>(() => {
    if (braces.length === 0) return [];
    const byId = new Map(nodes.filter((n) => !n.hidden).map((n) => [n.id, n]));
    const rectOf = (id: string): BraceRect | null => {
      const n = byId.get(id);
      if (!n) return null;
      return {
        x: n.position.x,
        y: n.position.y,
        w: n.measured?.width ?? 0,
        h: n.measured?.height ?? 0,
        outline: outlineOf(n.data as TopicData),
      };
    };
    const out: ResolvedBrace[] = [];
    for (const { parentId, childIds } of braces) {
      const parent = rectOf(parentId);
      if (!parent) continue;
      const shown = childIds.filter((id) => byId.has(id));
      const kids = shown.map(rectOf).filter((r): r is BraceRect => r !== null);
      if (kids.length === 0) continue;
      const isDimmed = (id: string) => !!(byId.get(id)?.data as TopicData | undefined)?.dimmed;
      const dimmedKids = shown.map(isDimmed);
      const dimmed = isDimmed(parentId) || dimmedKids.every(Boolean);
      out.push({ parentId, g: braceGeometry(parent, kids), dimmed, dimmedKids });
    }
    return out;
  }, [nodes, braces]);

  if (resolved.length === 0) return null;
  const border = `2px solid ${BRACE_STROKE}`;

  return (
    <ViewportPortal>
      {resolved.map(({ parentId, g, dimmed, dimmedKids }) => (
        <div
          key={parentId}
          style={line({ left: 0, top: 0, zIndex: -1, opacity: dimmed ? DIMMED_LINE : undefined })}
        >
          {/* parent tee (horizontal) */}
          <div
            style={line({
              left: Math.min(g.spineX, g.parentRightX),
              top: g.parentTeeY,
              width: Math.abs(g.spineX - g.parentRightX),
              borderTop: border,
            })}
          />
          {/* spine (vertical) */}
          <div
            style={line({
              left: g.spineX,
              top: g.spineTop,
              height: g.spineBottom - g.spineTop,
              borderLeft: border,
            })}
          />
          {/* child stubs (horizontal) */}
          {g.stubs.map((s, i) => (
            <div
              key={`${parentId}:${s.toX},${s.y}`}
              style={line({
                left: s.fromX,
                top: s.y,
                width: s.toX - s.fromX,
                borderTop: border,
                opacity: dimmedKids[i] && !dimmed ? DIMMED_LINE : undefined,
              })}
            />
          ))}
        </div>
      ))}
    </ViewportPortal>
  );
}

const MemoBraceConnectors = memo(BraceConnectors);
export { MemoBraceConnectors as BraceConnectors };
