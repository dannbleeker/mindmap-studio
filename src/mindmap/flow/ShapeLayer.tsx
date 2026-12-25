import { t } from "../../i18n/registry";
import "./messages";
import { ViewportPortal, useReactFlow, useStore } from "@xyflow/react";
import {
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { CanvasShape, CanvasShapeKind } from "../../model/types";
import { type ShapeBox, type ShapePrim, canvasShapeGeometry, dragBox } from "./canvasShapes";

/** One drawing primitive as an SVG element, keyed by its content (positional + stable per shape). */
function primEl(p: ShapePrim): ReactElement {
  switch (p.t) {
    case "rect":
      return (
        <rect
          key={`r${p.x},${p.y},${p.w}`}
          x={p.x}
          y={p.y}
          width={p.w}
          height={p.h}
          rx={p.rx}
          fill={p.fill}
          stroke={p.stroke}
          strokeWidth={2}
          pointerEvents="none"
        />
      );
    case "ellipse":
      return (
        <ellipse
          key={`e${p.cx},${p.cy}`}
          cx={p.cx}
          cy={p.cy}
          rx={p.rx}
          ry={p.ry}
          fill={p.fill}
          stroke={p.stroke}
          strokeWidth={2}
          pointerEvents="none"
        />
      );
    case "path":
      return (
        <path
          key={`p${p.d.slice(0, 20)}`}
          d={p.d}
          fill={p.fill}
          stroke={p.stroke}
          strokeWidth={2}
          pointerEvents="none"
        />
      );
    case "line":
      return (
        <line
          key={`l${p.x1},${p.y1},${p.x2},${p.y2}`}
          x1={p.x1}
          y1={p.y1}
          x2={p.x2}
          y2={p.y2}
          stroke={p.stroke}
          strokeWidth={1.5}
          pointerEvents="none"
        />
      );
    default:
      return (
        <text
          key={`t${p.x},${p.y}`}
          x={p.x}
          y={p.y}
          fontFamily="sans-serif"
          fontSize={14}
          fontWeight={600}
          fill={p.fill}
          textAnchor={p.anchor}
          pointerEvents="none"
        >
          {p.s}
        </text>
      );
  }
}

// The free background shapes + smart containers (Tier 4 items 23 + 22), drawn behind the topics in flow
// space via ViewportPortal so they pan/zoom with the map. Interactive: click to select, drag the body to
// move, drag a corner grip to resize; a selected shape shows an inline toolbar (recolour / change kind /
// delete). Geometry comes from ./canvasShapes so the SVG export matches (canvas == export). A drag
// updates a LOCAL preview box for smooth feedback and commits to the model once on release — so the
// whole gesture is a single undo step (mirroring the topic drag). Rendering is ungated (a shape shows
// whenever the doc has one); adding a shape flips free-canvas mode on so it reads as a whiteboard object.

// The display name for a shape kind — a FUNCTION, not a lookup into SHAPE_KINDS below, because a
// fresh per-call resolution is simpler to reason about here and costs nothing extra. Reuses the same
// catalogue keys SHAPE_KINDS and Toolbar's SHAPE_ITEMS already use for these six kinds, so the three
// surfaces cannot drift.
function shapeKindLabel(kind: CanvasShapeKind): string {
  switch (kind) {
    case "rect":
      return t("toolbar.rectangle");
    case "ellipse":
      return t("toolbar.ellipse");
    case "blockArrow":
      return t("toolbar.blockArrow");
    case "chevron":
      return t("toolbar.chevron");
    case "swimlane":
      return t("cmd.layout.swimlane");
    default:
      return t("canvas.matrix");
  }
}

// `title` is a getter: a plain `title: t("…")` here resolves ONCE at import and never follows a later
// `setLocale`. `kind` (the React key) and `glyph` stay plain literals.
const SHAPE_KINDS: { kind: CanvasShapeKind; glyph: string; title: string }[] = [
  {
    kind: "rect",
    glyph: "▭",
    get title() {
      return t("toolbar.rectangle");
    },
  },
  {
    kind: "ellipse",
    glyph: "⬭",
    get title() {
      return t("toolbar.ellipse");
    },
  },
  {
    kind: "blockArrow",
    glyph: "➜",
    get title() {
      return t("toolbar.blockArrow");
    },
  },
  {
    kind: "chevron",
    glyph: "❯",
    get title() {
      return t("toolbar.chevron");
    },
  },
  {
    kind: "swimlane",
    glyph: "▥",
    get title() {
      return t("cmd.layout.swimlane");
    },
  },
  {
    kind: "matrix",
    glyph: "▦",
    get title() {
      return t("canvas.matrix");
    },
  },
];

const COLORS = ["#8a84c6", "#e23b3b", "#3b8bd4", "#27852f", "#d98a17", "#7a3fb0", "#555555"];

/** Marks the surface of a shape: part of the background, for what the canvas does there. */
export const SHAPE_HIT = "mm-shape-hit";

type Box = ShapeBox;

interface Props {
  shapes: CanvasShape[];
  selectedId: string | null;
  /** View mode: a shape can be selected, not changed. */
  readOnly?: boolean;
  onSelect: (id: string) => void;
  /** Commit a moved shape (one undo step). */
  onMove: (id: string, x: number, y: number) => void;
  /** Commit a resized shape's box (one undo step). */
  onResize: (id: string, x: number, y: number, w: number, h: number) => void;
  onColor: (id: string, color: string) => void;
  onKind: (id: string, kind: CanvasShapeKind) => void;
  onDelete: (id: string) => void;
}

type Corner = "nw" | "ne" | "sw" | "se";

/** Room for a finger on a grip, whatever the zoom, though no more than leaves the shape a middle to drag. */
function FingerArea({ cx, cy, most }: { cx: number; cy: number; most: number }) {
  const zoom = useStore((s) => s.transform[2]);
  const size = Math.max(12, Math.min(36 / zoom, most * 0.6));
  return <rect x={cx - size / 2} y={cy - size / 2} width={size} height={size} fill="transparent" />;
}

/** Holds the toolbar above a shape: the same size at any zoom, and inside the canvas, over the shape where there is no room above it. */
function ToolbarBox({
  at,
  style,
  children,
}: { at: Box; style: CSSProperties; children: ReactNode }) {
  const [panX, panY, zoom] = useStore((s) => s.transform);
  const canvas = useStore((s) => s.width);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (el) setSize({ width: el.offsetWidth, height: el.offsetHeight });
  }, []);
  const x = at.x * zoom + panX;
  const inside = Math.max(8, Math.min(x, canvas - width - 8));
  const above = at.y * zoom + panY - height - 8;
  return (
    <div
      ref={measure}
      style={{
        ...style,
        position: "absolute",
        left: at.x + (inside - x) / zoom,
        top: (Math.max(8, above) - panY) / zoom,
        width: "max-content",
        maxWidth: canvas - 16,
        flexWrap: "wrap",
        transform: `scale(${1 / zoom})`,
        transformOrigin: "0 0",
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

function ShapeLayer({
  shapes,
  selectedId,
  readOnly,
  onSelect,
  onMove,
  onResize,
  onColor,
  onKind,
  onDelete,
}: Props) {
  const { screenToFlowPosition } = useReactFlow();
  // Live drag: the box the pointer is currently producing (local preview; not yet in the model).
  const [preview, setPreview] = useState<{ id: string; box: Box } | null>(null);
  const drag = useRef<{
    id: string;
    pointer: number;
    mode: "move" | Corner;
    start: { x: number; y: number };
    box: Box;
  } | null>(null);

  const computeBox = useCallback(
    (e: PointerEvent): Box | null => {
      const d = drag.current;
      if (!d) return null;
      const cur = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      return dragBox(d.box, d.mode, cur.x - d.start.x, cur.y - d.start.y);
    },
    [screenToFlowPosition],
  );

  const onPointerMove = useRef<(e: PointerEvent) => void>(() => {});
  const endDrag = useRef<(e: PointerEvent) => void>(() => {});
  onPointerMove.current = (e: PointerEvent) => {
    if (e.pointerId !== drag.current?.pointer) return;
    const box = computeBox(e);
    const d = drag.current;
    if (box && d) setPreview({ id: d.id, box });
  };
  endDrag.current = (e: PointerEvent) => {
    const d = drag.current;
    // A second finger makes it a pinch, which moves nothing; its other events are not the drag's.
    const second = e.type === "pointerdown";
    if (d && (e.pointerId === d.pointer) === second) return;
    const box = computeBox(e);
    // A plain click (or a cancelled gesture) moves nothing: committing it would add an empty undo step
    // and clear redo.
    const changed =
      box &&
      d &&
      (box.x !== d.box.x || box.y !== d.box.y || box.w !== d.box.w || box.h !== d.box.h);
    if (e.type === "pointerup" && changed) {
      if (d.mode === "move") onMove(d.id, box.x, box.y);
      else onResize(d.id, box.x, box.y, box.w, box.h);
    }
    drag.current = null;
    setPreview(null);
    window.removeEventListener("pointermove", moveListener);
    window.removeEventListener("pointerup", upListener);
    window.removeEventListener("pointercancel", upListener);
    window.removeEventListener("pointerdown", upListener, true);
  };
  const moveListener = useCallback((e: PointerEvent) => onPointerMove.current(e), []);
  const upListener = useCallback((e: PointerEvent) => endDrag.current(e), []);

  // A finger moves only the selected shape. On another one it pans, pinches and presses as on the canvas,
  // or a shape that fills a phone's screen would take every gesture; a tap selects it.
  const [byTouch, setByTouch] = useState(
    () => window.matchMedia?.("(pointer: coarse)").matches ?? false,
  );
  const inert = (shape: CanvasShape) => readOnly || (byTouch && shape.id !== selectedId);

  const beginDrag = useCallback(
    (e: ReactPointerEvent, shape: CanvasShape, mode: "move" | Corner) => {
      if (e.button !== 0 || !e.isPrimary) return; // the main button, or the first finger
      if (e.shiftKey && mode === "move") return; // a lasso around topics on the shape
      if (readOnly) return onSelect(shape.id); // and a drag moves the canvas
      e.stopPropagation();
      e.preventDefault(); // which also keeps the focus where it is, so end an edit by hand
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      onSelect(shape.id);
      drag.current = {
        id: shape.id,
        pointer: e.pointerId,
        mode,
        start: screenToFlowPosition({ x: e.clientX, y: e.clientY }),
        box: { x: shape.pos.x, y: shape.pos.y, w: shape.size.w, h: shape.size.h },
      };
      window.addEventListener("pointermove", moveListener);
      window.addEventListener("pointerup", upListener);
      window.addEventListener("pointercancel", upListener);
      window.addEventListener("pointerdown", upListener, true);
    },
    [screenToFlowPosition, readOnly, onSelect, moveListener, upListener],
  );

  useEffect(
    () => () => {
      window.removeEventListener("pointermove", moveListener);
      window.removeEventListener("pointerup", upListener);
      window.removeEventListener("pointercancel", upListener);
      window.removeEventListener("pointerdown", upListener, true);
    },
    [moveListener, upListener],
  );

  if (shapes.length === 0) return null;

  // The shape's effective box (the live preview while dragging it, else its model box).
  const boxOf = (shape: CanvasShape): Box =>
    preview && preview.id === shape.id
      ? preview.box
      : { x: shape.pos.x, y: shape.pos.y, w: shape.size.w, h: shape.size.h };

  const selected = shapes.find((s) => s.id === selectedId);
  const selBox = selected ? boxOf(selected) : null;
  const geometryOf = (shape: CanvasShape) => {
    const box = boxOf(shape);
    return canvasShapeGeometry({
      ...shape,
      pos: { x: box.x, y: box.y },
      size: { w: box.w, h: box.h },
    });
  };
  const selBounds = selected ? geometryOf(selected).bbox : null;
  const grip = (shape: CanvasShape, corner: Corner, cx: number, cy: number) => (
    <g
      key={corner}
      className="nodrag nopan"
      style={{ cursor: `${corner}-resize`, pointerEvents: "all", touchAction: "none" }}
      onPointerDown={(e) => beginDrag(e, shape, corner)}
    >
      <rect
        x={cx - 6}
        y={cy - 6}
        width={12}
        height={12}
        rx={2}
        fill="#fff"
        stroke="var(--ed-accent, #4f46e5)"
        strokeWidth={2}
      />
      {byTouch ? <FingerArea cx={cx} cy={cy} most={Math.min(shape.size.w, shape.size.h)} /> : null}
    </g>
  );

  return (
    <ViewportPortal>
      {shapes.map((shape) => {
        const { prims, bbox } = geometryOf(shape);
        return (
          <svg
            key={shape.id}
            viewBox={`${bbox.x} ${bbox.y} ${bbox.w} ${bbox.h}`}
            style={{
              position: "absolute",
              left: bbox.x,
              top: bbox.y,
              width: bbox.w,
              height: bbox.h,
              overflow: "visible",
              pointerEvents: "none",
              zIndex: -1, // behind the topics, which are what a press on one is for
            }}
          >
            <title>{t("canvas.shapeTitle", { kind: shapeKindLabel(shape.kind) })}</title>
            {/* An invisible hit-rect over the whole box: click to select, drag the body to move.
                nopan + touch-action keep that drag from panning the canvas as well. */}
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: a finger's tap; by keyboard it is Tab and Enter elsewhere */}
            <rect
              x={bbox.x}
              y={bbox.y}
              width={bbox.w}
              height={bbox.h}
              fill="transparent"
              className={`${SHAPE_HIT} nodrag${inert(shape) ? "" : " nopan"}`}
              style={{
                pointerEvents: "all",
                ...(readOnly ? {} : { cursor: "move", touchAction: "none" }),
              }}
              onPointerDown={(e) => {
                const touch = e.pointerType === "touch";
                setByTouch(touch); // rendered before the browser goes on to the touch events
                if (!touch || readOnly || shape.id === selectedId) beginDrag(e, shape, "move");
              }}
              onClick={() => byTouch && onSelect(shape.id)}
            />
            {prims.map(primEl)}
          </svg>
        );
      })}
      {/* The selected shape's outline and grips stay in front, or a topic could cover a grip. */}
      {selected && selBounds ? (
        <svg
          viewBox={`${selBounds.x} ${selBounds.y} ${selBounds.w} ${selBounds.h}`}
          style={{
            position: "absolute",
            left: selBounds.x,
            top: selBounds.y,
            width: selBounds.w,
            height: selBounds.h,
            overflow: "visible",
            pointerEvents: "none",
          }}
          aria-hidden="true"
        >
          <rect
            x={selBounds.x}
            y={selBounds.y}
            width={selBounds.w}
            height={selBounds.h}
            fill="none"
            stroke="var(--ed-accent, #4f46e5)"
            strokeWidth={1.5}
            strokeDasharray="5 4"
            pointerEvents="none"
          />
          {readOnly ? null : (
            <>
              {grip(selected, "nw", selBounds.x, selBounds.y)}
              {grip(selected, "ne", selBounds.x + selBounds.w, selBounds.y)}
              {grip(selected, "sw", selBounds.x, selBounds.y + selBounds.h)}
              {grip(selected, "se", selBounds.x + selBounds.w, selBounds.y + selBounds.h)}
            </>
          )}
        </svg>
      ) : null}
      {/* Inline toolbar for the selected shape (recolour / change kind / delete), pinned above it in
          flow space so it rides the pan/zoom. */}
      {selected && selBox && !readOnly ? (
        <ToolbarBox
          at={selBox}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            padding: "4px 6px",
            background: "var(--ed-card, #fff)",
            border: "1px solid var(--ed-border, #ddd)",
            borderRadius: 8,
            boxShadow: "0 2px 8px rgba(0,0,0,0.14)",
            pointerEvents: "all",
            whiteSpace: "nowrap",
          }}
        >
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              title={t("common.colourNamed", { colour: c })}
              aria-label={t("canvas.shapeColour", { colour: c })}
              onClick={() => onColor(selected.id, c === COLORS[0] ? "" : c)} // the first is the default
              style={{
                width: 16,
                height: 16,
                borderRadius: 4,
                border:
                  (selected.color ?? "#8a84c6") === c
                    ? "2px solid var(--ed-ink, #000)"
                    : "1px solid #ccc",
                background: c,
                cursor: "pointer",
                padding: 0,
              }}
            />
          ))}
          <span
            style={{ width: 1, height: 18, background: "var(--ed-divider, #eee)", margin: "0 2px" }}
          />
          {SHAPE_KINDS.map((k) => (
            <button
              key={k.kind}
              type="button"
              title={k.title}
              aria-label={k.title}
              aria-pressed={selected.kind === k.kind}
              onClick={() => onKind(selected.id, k.kind)}
              style={{
                fontSize: 13,
                lineHeight: 1,
                padding: "3px 5px",
                border: "1px solid var(--ed-border, #ddd)",
                borderRadius: 6,
                background:
                  selected.kind === k.kind ? "var(--ed-ink, #000)" : "var(--ed-card, #fff)",
                color: selected.kind === k.kind ? "var(--ed-page, #fff)" : "var(--ed-ink, #000)",
                cursor: "pointer",
              }}
            >
              {k.glyph}
            </button>
          ))}
          <span
            style={{ width: 1, height: 18, background: "var(--ed-divider, #eee)", margin: "0 2px" }}
          />
          <button
            type="button"
            title={t("canvas.deleteShape")}
            aria-label={t("canvas.deleteShape")}
            onClick={() => onDelete(selected.id)}
            style={{
              fontSize: 13,
              lineHeight: 1,
              padding: "3px 6px",
              border: "1px solid var(--ed-border, #ddd)",
              borderRadius: 6,
              background: "var(--ed-card, #fff)",
              color: "#c0392b",
              cursor: "pointer",
            }}
          >
            ✕
          </button>
        </ToolbarBox>
      ) : null}
    </ViewportPortal>
  );
}

const MemoShapeLayer = memo(ShapeLayer);
export { MemoShapeLayer as ShapeLayer };
