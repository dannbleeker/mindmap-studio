import { ViewportPortal, useNodes } from "@xyflow/react";
import { type CSSProperties, memo, useMemo, useRef, useState } from "react";
import type { Summary } from "../../model/types";
import type { LayoutKind } from "../contract";
import type { Rect } from "./geometry";
import { type ResolvedSummaryStyle, resolveSummaryStyle, summaryLabel } from "./style";
import { type SummarySide, summaryBracket, summarySide } from "./summaryGeometry";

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
  kind,
  onCommitLabel,
  allowEdit,
  selectedId,
  onSelect,
  onContextMenu,
}: {
  summaries: readonly Summary[];
  /** The layout on screen: it decides which side has room. */
  kind: LayoutKind;
  /** Commit an in-place label edit ("" removes the summary, matching the old prompt's semantics). */
  onCommitLabel: (id: string, label: string) => void;
  /** False when the map can't be edited right now (it tells the user why). */
  allowEdit: () => boolean;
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
    const byId = new Map(nodes.filter((n) => !n.hidden).map((n) => [n.id, n]));
    const rootNode = nodes.find((n) => (n.data as { isRoot?: boolean })?.isRoot);
    const rootCenter = {
      x: (rootNode?.position.x ?? 0) + (rootNode?.measured?.width ?? 0) / 2,
      y: (rootNode?.position.y ?? 0) + (rootNode?.measured?.height ?? 0) / 2,
    };
    const out: PlacedSummary[] = [];
    for (const s of summaries) {
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      let found = 0;
      for (const id of s.nodeIds) {
        const n = byId.get(id);
        if (!n) continue;
        minX = Math.min(minX, n.position.x);
        minY = Math.min(minY, n.position.y);
        maxX = Math.max(maxX, n.position.x + (n.measured?.width ?? 0));
        maxY = Math.max(maxY, n.position.y + (n.measured?.height ?? 0));
        found += 1;
      }
      if (found === 0) continue;
      const range = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
      const side = summarySide(kind, range, rootCenter);
      out.push({
        id: s.id,
        label: summaryLabel(s.label),
        rawLabel: s.label ?? "",
        side,
        bracket: summaryBracket(range, side),
        style: resolveSummaryStyle(s.color),
      });
    }
    return out;
  }, [nodes, summaries, kind]);

  if (placed.length === 0) return null;

  return (
    <ViewportPortal>
      {placed.map(({ id, label, rawLabel, side, bracket, style }) => {
        const selected = id === selectedId;
        const chipPlacement: CSSProperties = {
          ...labelChipBase,
          background: style.labelBg,
          color: style.labelColor,
          border: `1px solid ${style.labelBorder}`,
          ...chipPlace(side, bracket),
        };
        return (
          <div key={id} style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none" }}>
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
                onDoubleClick={() => allowEdit() && setEditingId(id)}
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
