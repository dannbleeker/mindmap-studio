import { ViewportPortal, useNodes } from "@xyflow/react";
import { type CSSProperties, memo, useMemo, useRef, useState } from "react";
import type { Boundary, Summary } from "../../model/types";
import type { LayoutKind } from "../contract";
import { fadedIn } from "./faded";
import type { Rect } from "./geometry";
import { type ResolvedSummaryStyle, resolveSummaryStyle, summaryLabel } from "./style";
import { type SummarySide, placeSummaries } from "./summaryGeometry";

// Summary brackets: a labelled bracket drawn to one side of a node's subtree, in flow space via
// ViewportPortal (so it pans/zooms with the map), on the side that ./summaryGeometry picks.
// Double-click the label to rename it IN PLACE (like callouts and edge labels — no modal); an empty
// committed label removes the summary (unchanged semantics), Escape cancels. Geometry + colours
// are shared, so the SVG export matches.

// Label-chip layout (colours come per-bracket from the resolved style → a recoloured summary
// re-tints its chip).
const labelChipBase: CSSProperties = {
  position: "absolute",
  padding: "1px 8px",
  borderRadius: 8,
  fontSize: 12,
  fontWeight: 600,
  whiteSpace: "nowrap",
  unicodeBidi: "plaintext", // as a topic's title: Hebrew and Arabic run from right to left
  cursor: "text",
  pointerEvents: "auto",
};

/** The in-place label editor: Enter commits, Escape cancels (blur without Escape also commits —
 *  the standard inline-edit contract shared with callouts). Reports via onDone(null = cancelled). */
function SummaryLabelEditor({
  initial,
  chipStyle,
  onDone,
}: {
  initial: string;
  chipStyle: CSSProperties;
  onDone: (label: string | null) => void;
}) {
  const cancelled = useRef(false);
  return (
    <input
      // biome-ignore lint/a11y/noAutofocus: an inline editor the user just double-clicked into.
      autoFocus
      defaultValue={initial}
      aria-label="Summary label"
      placeholder="Label (empty removes)"
      className="nodrag nopan"
      style={{ ...chipStyle, cursor: "text", width: 150 }}
      onKeyDown={(e) => {
        e.stopPropagation(); // keep the canvas keymap (Delete, arrows…) out of the edit
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        else if (e.key === "Escape") {
          cancelled.current = true;
          (e.target as HTMLInputElement).blur();
        }
      }}
      onBlur={(e) => onDone(cancelled.current ? null : e.target.value)}
    />
  );
}

/** A summary bracket resolved to its drawn geometry from the live node rects + its resolved colours. */
interface PlacedSummary {
  id: string;
  nodeIds: readonly string[];
  label: string;
  /** The raw (possibly empty) stored label — the inline editor's seed, before the display default. */
  rawLabel: string;
  side: SummarySide;
  bracket: Rect;
  style: ResolvedSummaryStyle;
}

/** The label chip's place: beyond the bracket, in its middle. */
function chipPlace(side: SummarySide, { x, y, w, h }: Rect): CSSProperties {
  if (side === "left") return { left: x - 6, top: y + h / 2 - 11, transform: "translateX(-100%)" };
  if (side === "right") return { left: x + w + 6, top: y + h / 2 - 11 };
  if (side === "top") return { left: x + w / 2, top: y - 6, transform: "translate(-50%, -100%)" };
  return { left: x + w / 2, top: y + h + 6, transform: "translateX(-50%)" };
}

/** The bracket is open toward its topics: the border it leaves out. */
const OPEN = { left: "Right", right: "Left", top: "Bottom", bottom: "Top" } as const;

function Summaries({
  summaries,
  boundaries,
  kind,
  onCommitLabel,
  allowEdit,
  onEdit,
  selectedId,
  onSelect,
  onContextMenu,
}: {
  summaries: readonly Summary[];
  /** The boundaries on the map, whose title-tabs a bracket keeps clear of. */
  boundaries: readonly Boundary[];
  /** The layout on screen: it decides which side has room. */
  kind: LayoutKind;
  /** Commit an in-place label edit ("" removes the summary, matching the old prompt's semantics). */
  onCommitLabel: (id: string, label: string) => void;
  /** False when the map can't be edited right now (it tells the user why). */
  allowEdit: () => boolean;
  /** The text is about to be typed on the canvas. */
  onEdit?: () => void;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Right-click a summary → open its context menu (recolour / delete). */
  onContextMenu?: (e: React.MouseEvent, id: string) => void;
}) {
  const nodes = useNodes();
  const [editingId, setEditingId] = useState<string | null>(null);
  // Resolve each bracket's geometry once per node/summary change rather than on every parent
  // re-render. `nodes` is a fresh reference whenever a member moves, so brackets still track drags
  // live — identical geometry, just not recomputed needlessly.
  const placed = useMemo<PlacedSummary[]>(() => {
    if (summaries.length === 0) return [];
    const rects = new Map<string, Rect>();
    for (const n of nodes)
      if (!n.hidden)
        rects.set(n.id, { ...n.position, w: n.measured?.width ?? 0, h: n.measured?.height ?? 0 });
    const rootId = nodes.find((n) => (n.data as { isRoot?: boolean })?.isRoot)?.id ?? "";
    const out: PlacedSummary[] = [];
    const places = placeSummaries(summaries, rects, rootId, kind, boundaries);
    for (const [i, s] of summaries.entries()) {
      const place = places[i];
      if (!place) continue;
      out.push({
        id: s.id,
        nodeIds: s.nodeIds,
        label: summaryLabel(s.label),
        rawLabel: s.label ?? "",
        side: place.side,
        bracket: place.bracket,
        style: resolveSummaryStyle(s.color),
      });
    }
    return out;
  }, [nodes, summaries, boundaries, kind]);

  if (placed.length === 0) return null;
  const faded = fadedIn(nodes);

  return (
    <ViewportPortal>
      {placed.map(({ id, nodeIds, label, rawLabel, side, bracket, style }) => {
        const selected = id === selectedId;
        const chipPlacement: CSSProperties = {
          ...labelChipBase,
          background: style.labelBg,
          color: style.labelColor,
          border: `1px solid ${style.labelBorder}`,
          ...chipPlace(side, bracket),
        };
        return (
          <div
            key={id}
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              pointerEvents: "none",
              opacity: faded(nodeIds) ? 0.22 : undefined,
            }}
          >
            <div
              style={{
                position: "absolute",
                left: bracket.x,
                top: bracket.y,
                width: bracket.w,
                height: bracket.h,
                boxSizing: "border-box",
                borderStyle: "solid",
                borderColor: style.stroke,
                borderWidth: 2,
                [`border${OPEN[side]}Width`]: 0,
                pointerEvents: "none",
                // Selection halo (view-only, additive — not exported).
                filter: selected ? `drop-shadow(0 0 4px ${style.stroke})` : undefined,
              }}
            />
            {editingId === id ? (
              <SummaryLabelEditor
                initial={rawLabel}
                chipStyle={chipPlacement}
                onDone={(next) => {
                  setEditingId(null);
                  // Commit only a real change — so double-click + click-away on an unlabelled
                  // summary is a harmless no-op rather than an accidental empty-label delete.
                  if (next !== null && next.trim() !== rawLabel.trim()) onCommitLabel(id, next);
                }}
              />
            ) : (
              <button
                type="button"
                className="nodrag nopan"
                title="Click to select · double-click to rename this summary"
                onClick={() => onSelect?.(id)}
                onContextMenu={(e) => onContextMenu?.(e, id)}
                onDoubleClick={() => {
                  if (!allowEdit()) return;
                  onEdit?.();
                  setEditingId(id);
                }}
                style={{
                  ...chipPlacement,
                  cursor: "pointer",
                  boxShadow: selected ? `0 0 0 2px ${style.stroke}` : undefined,
                }}
              >
                {label}
              </button>
            )}
          </div>
        );
      })}
    </ViewportPortal>
  );
}

const MemoSummaries = memo(Summaries);
export { MemoSummaries as Summaries };
