import "@xyflow/react/dist/style.css";
import {
  ConnectionMode,
  ReactFlow,
  ReactFlowProvider,
  type Viewport,
  ViewportPortal,
  getViewportForBounds,
  useEdgesState,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  useStore,
  useStoreApi,
} from "@xyflow/react";
import {
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { ContextMenu, MenuItem, MenuLabel, MenuSeparator } from "../design/primitives";
import { colors, motion } from "../design/tokens";
import { useLongPress } from "../hooks/useLongPress";
// `../i18n/registry`, NOT the `../i18n` barrel: the barrel pulls in the eager core catalogue, which
// would drag the whole chrome catalogue into this lazy chunk. The side-effect import registers the
// canvas catalogue when this chunk loads. There's a test asserting the canvas strings stay out of the
// entry chunk.
import { t } from "../i18n/registry";
import { MARKER_PALETTE, markerImage } from "../icons";
import "./flow/messages";
import { parseOutline } from "../io/pasteOutline";
import { hasFormatting, richToPlain, sanitizeRich } from "../io/richText";
import { isDangerousUrl } from "../io/urlSafety";
import { onBackgroundEscape } from "../modal";
import { withTitle } from "../model/duplicate";
import type { Boundary, CanvasShape, MapNode, MindMapDoc, Summary } from "../model/types";
import { PRIORITY_LEVELS, cyclePriority, nodePriority, priorityLabel } from "../priority";
import { cycleTaskProgress, nextProgressLevel } from "../progress";
import { isStandalonePwa } from "../pwa/standalone";
import { setSavedViews } from "../savedViews";
import { getBranches, setBranches } from "../store/branchClipboard";
import { todayISO } from "../taskDate";
import { infoIsSheet, useIsMobile } from "../useIsMobile";
import { useToday } from "../useToday";
import {
  type CanvasSession,
  type DocSnapshot,
  MARKER_DND_TYPE,
  type MindMapHandle,
  type MindMapProps,
  type SelectedOverlay,
  classifyLink,
} from "./contract";
import { BackgroundImage } from "./flow/BackgroundImage";
import { Boundaries } from "./flow/Boundaries";
import { BraceConnectors } from "./flow/BraceConnectors";
import { BranchEdge } from "./flow/BranchEdge";
import { BulkNodeMenu } from "./flow/BulkNodeMenu";
import { type CalloutAnchor, Callouts } from "./flow/Callouts";
import {
  AffordanceScale,
  CoachMark,
  DropLabel,
  LegendPanel,
  MinimapPanel,
  StatusBar,
} from "./flow/CanvasOverlays";
import { CanvasOverlaysSR } from "./flow/CanvasOverlaysSR";
import { CanvasRelationshipsSR } from "./flow/CanvasRelationshipsSR";
import { CrosslinkEdge } from "./flow/CrosslinkEdge";
import { DiagramBackdrop } from "./flow/DiagramBackdrop";
import { NodePopover } from "./flow/NodePopover";
import { SHAPE_HIT, ShapeLayer } from "./flow/ShapeLayer";
import { Summaries } from "./flow/Summaries";
import { TopicNode } from "./flow/TopicNode";
import { LAYOUT_ANIM_MS, canAnimate, easeInOutCubic, lerp } from "./flow/animateLayout";
import { type BraceGroup, computeBraces } from "./flow/brace";
import { buildFlowState } from "./flow/buildFlowState";
import { canvasOwnsKey } from "./flow/canvasOwnsKey";
import { resolveDropTarget } from "./flow/dropTarget";
import { EditingContext } from "./flow/editing";
import {
  EXPORT_INFO_ATTR,
  EXPORT_TAG_ATTR,
  EXPORT_TOPIC_ATTR,
  chipWidths,
  labelLines,
  markerWidths,
  rowWidth,
  tagWidths,
} from "./flow/exportMeasure";
import { type NodeRect, buildFlowSvg, drawnRects, mapBounds } from "./flow/exportSvg";
import { nodeAtPoint } from "./flow/floating";
import type { Rect } from "./flow/geometry";
import {
  type History,
  createHistory,
  record,
  redo as redoHistory,
  undo as undoHistory,
} from "./flow/history";
import { keyIntent } from "./flow/keyIntent";
import { DEFAULT_SIZE, FREE_GAP, computeLayout, estimateSizeOf, growsLeft } from "./flow/layout";
import type { LinkCandidate } from "./flow/linkAutocomplete";
import { LinkEditContext } from "./flow/linkEdit";
import { FIT_MAX_ZOOM } from "./flow/nodeChrome";
import {
  countDescendants,
  countTopics,
  subtreeIds,
  walkTree as walkNodeTree,
} from "./flow/nodeWalk";
import {
  type OpResult,
  addAttachment,
  addCallout,
  addChild,
  addFloatingTopic,
  addHyperlink,
  addLink,
  addShape,
  addSibling,
  addStickyNote,
  addSubtree,
  alignNodes,
  applyAcrossIds,
  assignBranchColors,
  balanceMap,
  bulkToggleIcon,
  bulkToggleTag,
  clearBackdrop,
  deleteBoundary,
  deleteCallout,
  deleteLink,
  deleteNode,
  deleteNodes,
  deleteShape,
  deleteSummary,
  deleteTag,
  detachBranch,
  distributeNodes,
  findAnyNode,
  findNode,
  findParent,
  forgetPlaces,
  groupBranch,
  groupNodes,
  groupSummary,
  hasUnplaced,
  indent,
  indentSelection,
  isolateBranch,
  maximalBranchIds,
  mergeStyle,
  moveInTree,
  moveSelectionInTree,
  moveSibling,
  nextSelectionId,
  nodePath,
  orderedBranches,
  outdent,
  outdentSelection,
  pasteBranch,
  pasteBranches,
  pinDrawn,
  placeBranch,
  removeAttachment,
  removeHyperlink,
  renameTag,
  reparent,
  replaceTopics,
  resumeFreeform,
  sameContent,
  selectionFields,
  selectionMarkers,
  selectionTags,
  setAccentColor,
  setAllExpanded,
  setBackdrop,
  setBackdropColor,
  setBackdropRings,
  setBackground,
  setBackgroundImage,
  setBoundaryColor,
  setBoundaryDash,
  setBoundaryLabel,
  setBoundaryShape,
  setBranchColor,
  setBranchGrowth,
  setCalloutColor,
  setCalloutText,
  setConnectorStyle,
  setDue,
  setExpandedToLevel,
  setFontFamily,
  setFontScale,
  setFreeform,
  setGroupMarker,
  setHyperlink,
  setIcons,
  setImage,
  setLegend,
  setLineDash,
  setLineJumps,
  setLinkArrow,
  setLinkLabel,
  setLinkStyle,
  setNodeLayout,
  setNodePos,
  setNodePositions,
  setNodeSide,
  setNote,
  setNumberStyle,
  setPriority,
  setProgress,
  setRollup,
  setRules,
  setShapeColor,
  setShapeKind,
  setShapeRect,
  setShowLinkTypes,
  setSlides,
  setStart,
  setSummaryColor,
  setSummaryLabel,
  setTags,
  setTopic,
  setTopicRich,
  shiftDates,
  sortChildren,
  subtreeExportDoc,
  toggleCollapse,
  toggleIcon,
  toggleLocked,
  unfoldTo,
  viewDoc,
} from "./flow/ops";
import type { NodeSizes } from "./flow/ops";
import { type SideHint, project, recordSides, withSideHint } from "./flow/project";
import {
  type OverlaySelect,
  resolveSelectedEdge,
  resolveSelectedNode,
  resolveSelectedOverlay,
} from "./flow/selectionResolve";
import { capturedBy, carryFolded, moveShapeAndCapture } from "./flow/shapeCapture";
import { type GuideLine, computeSnap } from "./flow/snap";
import { pageInk } from "./flow/style";
import type { EdgeData, FlowEdge, TopicData, TopicNode as TopicNodeT } from "./flow/types";
import { useLatestRef } from "./flow/useLatestRef";
import { isViewIntent, onlyFoldsChanged } from "./flow/viewOnly";
import { shouldVirtualize } from "./flow/virtualize";
import { mindManagerTheme } from "./theme";

// React Flow canvas — a fully editable engine. Inline topic editing (double-click / F2),
// keyboard tree-building (Enter/Tab/Shift+Tab/Delete), drag-to-reparent, a right-click context
// menu, undo/redo (Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, doc-snapshot stack), theming via CSS vars,
// SVG export (native <text>, authored from the model + live node rects), and the model-mutating
// MindMapHandle methods. Every edit is a pure op on the canonical doc → re-project → re-layout →
// onChange, so the model is the single source of truth.

const nodeTypes = { topic: TopicNode };
// Module-level so the mount fit's options object is referentially stable across renders.
const FIT_VIEW_OPTIONS = { maxZoom: FIT_MAX_ZOOM };
// Were it a new list on each render, React Flow would listen anew and could miss the key's release.
const MULTI_SELECT_KEYS = ["Shift", "Meta", "Control"];
const edgeTypes = { branch: BranchEdge, crosslink: CrosslinkEdge };

/** `target` with what may have changed on the canvas since it was laid out taken from the topic as shown. */
function withLiveFlags(target: TopicNodeT, shown: TopicNodeT): TopicNodeT {
  const { dimmed, matched, dropTarget } = shown.data;
  const d = target.data;
  const same = d.dimmed === dimmed && d.matched === matched && d.dropTarget === dropTarget;
  return {
    ...target,
    selected: shown.selected,
    measured: shown.measured ?? target.measured,
    data: same ? d : { ...d, dimmed, matched, dropTarget },
  };
}

/** The relationships, boundaries and summaries of a map: what isn't drawn while drilled into a branch. */
/** The map with a branch open, and what is above it. */
const openedAt = (doc: MindMapDoc, branch: MapNode) =>
  unfoldTo(doc, branch.children[0]?.id ?? branch.id);

/** A folded parent opens when a topic is added to it, so what was in it is in the way of the `added` ones as
 *  well: at its place, or stacked beside the parent. */
function openingBoxes(
  parent: MapNode | null,
  added: string[],
  boxes: { id: string }[],
  x: number,
  y: number,
) {
  const known = new Set([...added, ...boxes.map((n) => n.id)]);
  const opening: { id: string; x: number; y: number; w: number; h: number }[] = [];
  let stacked = 0;
  for (const child of (parent?.children ?? []).filter((n) => !known.has(n.id)))
    walkNodeTree(child, (n) => {
      const at = n.pos ?? (n === child ? { x, y: y + 56 * stacked++ } : null);
      if (at) opening.push({ id: n.id, ...at, w: DEFAULT_SIZE.width, h: DEFAULT_SIZE.height });
    });
  return opening;
}

const positionsOf = (nodes: Pick<TopicNodeT, "id" | "position">[]) =>
  new Map(nodes.map((n) => [n.id, { x: n.position.x, y: n.position.y }]));

const countOverlays = (d: MindMapDoc): number =>
  (d.links?.length ?? 0) + (d.boundaries?.length ?? 0) + (d.summaries?.length ?? 0);

// Undo coalescing window (S4): repeated same-key cycle edits (priority/progress/task) inside this many
// ms collapse into one undo step, so a chip-spree reverts in a single Ctrl+Z.
const COALESCE_MS = 600;

// Per-overlay-kind op table: routes a label / colour / delete edit to the right boundary / summary /
// callout op, so the three-way kind dispatch lives in ONE place instead of being re-spelled in each
// overlay handle method (add a 4th overlay kind → one entry here, not three edits).
const OVERLAY_OPS: Record<
  SelectedOverlay["kind"],
  {
    label: (
      doc: MindMapDoc,
      sel: SelectedOverlay,
      value: string,
    ) => ReturnType<typeof setBoundaryLabel>;
    color: (
      doc: MindMapDoc,
      sel: SelectedOverlay,
      value: string,
    ) => ReturnType<typeof setBoundaryColor>;
    del: (doc: MindMapDoc, sel: SelectedOverlay) => ReturnType<typeof deleteBoundary>;
  }
> = {
  boundary: {
    label: (d, s, v) => setBoundaryLabel(d, s.id, v),
    color: (d, s, v) => setBoundaryColor(d, s.id, v),
    del: (d, s) => deleteBoundary(d, s.id),
  },
  summary: {
    label: (d, s, v) => setSummaryLabel(d, s.id, v),
    color: (d, s, v) => setSummaryColor(d, s.id, v),
    del: (d, s) => deleteSummary(d, s.id),
  },
  callout: {
    label: (d, s, v) => setCalloutText(d, s.nodeId ?? "", s.id, v),
    color: (d, s, v) => setCalloutColor(d, s.nodeId ?? "", s.id, v),
    del: (d, s) => deleteCallout(d, s.nodeId ?? "", s.id),
  },
};

// Shared empty arrays so the boundary/summary overlays get a stable prop ref when the doc has none
// (a fresh `[]` each render would defeat their React.memo). Frozen to flag them as never-mutated.
const EMPTY_BOUNDARIES: readonly Boundary[] = Object.freeze([]);
const EMPTY_SUMMARIES: readonly Summary[] = Object.freeze([]);
const EMPTY_SHAPES: CanvasShape[] = [];

// Keyboard hints shown right-aligned on the matching right-click menu rows (#2) — kept in step with
// the canvas keydown handler + the cheat-sheet (src/shortcuts.ts).
const MENU_SHORTCUT: Record<string, string> = {
  "Add child": "Tab",
  "Add sibling": "Enter",
  Rename: "F2",
  Delete: "Del",
  "Copy branch": "Ctrl/⌘+C",
  "Paste branch here": "Ctrl/⌘+Shift+V",
  "Link to…": "Ctrl/⌘+Shift+L",
};

function themeVars(theme: MindMapProps["theme"], page?: string): CSSProperties {
  const v = (theme ?? mindManagerTheme).cssVar;
  return {
    "--mm-node-bg": v["--bgcolor"],
    "--mm-color": v["--color"],
    "--mm-page-ink": pageInk(v["--color"], page || v["--main-bgcolor"]),
    "--mm-root-bg": v["--root-bgcolor"],
    "--mm-root-color": v["--root-color"],
    "--mm-line-color": v["--line-color"],
    background: v["--main-bgcolor"],
    // React Flow's own canvas is dark in dark mode, and would cover the one above.
    "--xy-background-color": "transparent",
  } as CSSProperties;
}

/** Whether a drag is of text onto an editor on the canvas, which moves it there by itself. */
function movesText(e: React.DragEvent): boolean {
  const field = (e.target as Element).closest?.('input, textarea, [contenteditable="true"]');
  return !!field && !e.dataTransfer.types.includes("Files");
}

function FlowInner({
  doc,
  theme,
  direction = "side",
  numbered = false,
  spellcheck = false,
  litIds = null,
  hideUnmatched = false,
  revealId = null,
  highlightIds = null,
  drillId = null,
  onChange,
  onSelect,
  onSelectionCount,
  onSelectionFields,
  onSelectionMarkerTags,
  onSelectEdge,
  onSelectOverlay,
  onOpenNote,
  onOpenInfo,
  readOnly = false,
  onMapLink,
  onDropFilesOnNode,
  onExportBranch,
  onHistory,
  onDelete,
  onHint,
  onReadOnly,
  initialSession,
  libraryMaps = [],
  reducedMotion = false,
  activeView = "map",
  onSetView,
  ref,
}: MindMapProps) {
  const palette = (theme ?? mindManagerTheme).palette;
  const isMobile = useIsMobile();
  // Latest-value ref so the many viewport-animation callsites can read the current reduced-motion
  // preference without each callback/handle taking it as a dependency (refs are exempt from
  // exhaustive-deps). Each animation duration becomes 0 when motion is reduced.
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  // Drill-in (#4): re-root the *view* at `drillId` so its subtree fills the canvas. `viewDoc` returns
  // the full doc unchanged when not drilled, so the normal path is untouched; edits still run on the
  // full doc (docRef), making drilling a pure view transform.
  const viewOf = useMemo(() => viewDoc(doc, drillId), [doc, drillId]);
  const rollupTitles = useMemo(
    () => new Map(libraryMaps.map((m) => [m.id, m.title])),
    [libraryMaps],
  );
  const projected = useMemo(
    () =>
      project(
        viewOf,
        palette,
        numbered,
        viewOf.meta?.freeform ? "freeform" : direction,
        rollupTitles,
        doc,
      ),
    [viewOf, doc, palette, numbered, direction, rollupTitles],
  );
  const initialNodes = useMemo(() => {
    const pos = computeLayout(
      projected.nodes,
      projected.edges,
      estimateSizeOf(projected.nodes),
      viewOf.meta?.freeform ? "freeform" : direction,
    );
    return projected.nodes.map((n) => ({ ...n, position: pos.get(n.id) ?? n.position }));
    // direction included so a fresh mount honours it; live changes handled by the effect below.
  }, [projected, viewOf, direction]);
  const [nodes, setNodes, onNodesChange] = useNodesState<TopicNodeT>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<FlowEdge>(projected.edges);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Multi-selection: this set drives the canvas selection flags; `selectedId` is the anchor (the
  // last-touched node) that every single-node behaviour — keyboard, popover, per-item edits — keeps
  // using. For a single selection the set is just {anchor}.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  // The selected relationship (cross-link) edge, if any. Mutually exclusive with node selection —
  // selecting an edge clears the node anchor/set and vice-versa; drives the EdgeInspector + the halo.
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  // The selected overlay object (boundary / summary / callout), if any. The 4th selection channel —
  // mutually exclusive with node + edge; drives the OverlayInspector + the overlay halo.
  const [selectedOverlay, setSelectedOverlay] = useState<SelectedOverlay | null>(null);
  // The selected free background shape / container (Tier 4 items 23 + 22), if any. A peer selection
  // channel — mutually exclusive with node / edge / overlay; drives the shape halo + inline toolbar.
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  // When edit was started by typing on a selected node, the character to seed the editor with
  // (caret at end); null for a normal edit (double-click / F2 / new node → seed topic, select all).
  const [editSeed, setEditSeed] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  // Relationship right-click menu (edit label / arrow / line / type / delete) — the edge counterpart
  // of the node menu, replacing the old jump-straight-to-delete confirm.
  const [edgeMenu, setEdgeMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  // Empty-pane right-click menu (add topic / paste branch / fit / reset zoom). Separate from the node
  // menu above; opened from the canvas wrapper's onContextMenu when the bare pane is the target.
  const [paneMenu, setPaneMenu] = useState<{ x: number; y: number } | null>(null);
  const isBackground = (target: EventTarget) =>
    target instanceof Element && target.matches(`.react-flow__pane, .${SHAPE_HIT}`);
  // Touch/pen long-press on the bare canvas → the same pane menu right-click opens (touch has no
  // right-click). The target guard mirrors onContextMenu so a press on a node/control doesn't fire it.
  const paneLongPress = useLongPress((e) => {
    if (isBackground(e.target)) {
      setMenu(null);
      setPaneMenu({ x: e.clientX, y: e.clientY });
    }
  });
  // Right-click menu for overlays (boundary / summary / callout) — recolour / shape / delete. Kept
  // separate from the node `menu` (which is keyed by node id) since it carries the selected overlay.
  const [overlayMenu, setOverlayMenu] = useState<{
    x: number;
    y: number;
    overlay: { kind: SelectedOverlay["kind"]; id: string; nodeId?: string };
  } | null>(null);
  // A right-click while editing is locked shows nothing, so nothing may pop up when it is unlocked.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the lock changes, not on its value.
  useEffect(() => {
    setMenu(null);
    setEdgeMenu(null);
    setPaneMenu(null);
    setOverlayMenu(null);
    stopLinking();
  }, [readOnly]);
  // While set, the next node click completes a relationship from this node (the "Link to…" gesture).
  const [linkingFrom, setLinkingFrom] = useState<string | null>(null);
  // Space-bar pan (A1): while the space bar is held the canvas enters "pan from anywhere" mode. Left
  // drag already pans the background, but in tree mode a drag that starts *on a topic* re-parents it —
  // so holding space makes every node pointer-inert (via the `.mm-space-pan` wrapper class), letting the
  // drag fall through to the pane's pan even over a topic, with a grab cursor. Matches Figma / XMind.
  const [spacePan, setSpacePan] = useState(false);
  // The corner minimap (toggled from the status bar's zoom menu); the choice persists. Off by default
  // everywhere — it covered topics in the bottom-right corner of even a 7-topic map — but an explicit
  // stored choice wins.
  const [minimapOpen, setMinimapOpen] = useState(() => {
    try {
      return localStorage.getItem("mindmap-minimap-open") === "true";
    } catch {
      return false;
    }
  });
  const toggleMinimap = () =>
    setMinimapOpen((v) => {
      const next = !v;
      try {
        localStorage.setItem("mindmap-minimap-open", String(next));
      } catch {
        // preference is best-effort
      }
      return next;
    });
  // The current doc, mirrored for render-time consumers (boundary + callout overlays). The
  // canvas is model-first: edits update docRef + RF state via sync(); App keeps the `doc` prop
  // stable during a session, so the overlays must track this live copy, not the prop.
  const [renderDoc, setRenderDoc] = useState(doc);
  // The empty-map coachmark (#1) is dismissed for good on the first edit (any path into edit mode).
  const [coachDismissed, setCoachDismissed] = useState(false);
  // During a drag-to-reparent, the node the dragged topic would drop under (highlighted live). (#11)
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  // During a drag-to-reorder, the sibling edge an insertion line marks (drop before/after). (#8)
  const [insertEdge, setInsertEdge] = useState<{ id: string; after: boolean } | null>(null);
  // Free-canvas alignment guide lines shown while dragging (cleared on drag stop).
  const [guides, setGuides] = useState<GuideLine[]>([]);
  // The cross-link whose label is being inline-edited on the canvas (double-click), or null.
  const [editingLinkId, setEditingLinkId] = useState<string | null>(null);
  const {
    fitView,
    getNodes,
    getEdges,
    setCenter,
    getViewport,
    setViewport,
    screenToFlowPosition,
    zoomTo,
  } = useReactFlow();
  const flowStore = useStoreApi();
  const initialized = useNodesInitialized();

  // Refs so the stable callbacks below always read the latest values.
  const docRef = useRef(doc);
  // Seed from a restored tab session (lossless tab switching) when one is supplied; else fresh.
  // Captured once at mount: App deletes the cached session right after restore (one-shot), so reading
  // the live prop later would flip ReactFlow's fitView false→true and re-fit away the restored
  // viewport. FlowInner remounts on a real tab/version change (its key), so this stays correct.
  const mountSession = useRef(initialSession);
  const historyRef = useRef<History<DocSnapshot>>(
    mountSession.current?.history ?? createHistory<DocSnapshot>(),
  );
  // Undo coalescing (S4): rapid repeated edits to the SAME node+field (priority / progress / task chip
  // spree) within COALESCE_MS collapse into ONE undo step — `apply` skips pushing a new snapshot while
  // the key matches inside the window, so undoing once jumps back to the pre-spree state. Any other
  // edit (no key / different key) resets it, preserving normal undo granularity.
  const coalesceRef = useRef<{ key: string; at: number } | null>(null);
  // Mirror refs: each tracks the latest prop/state so the stable callbacks below read live values
  // without re-creating. (docRef/historyRef/mountSession are NOT mirrors — they hold their own state.)
  const paletteRef = useLatestRef(palette);
  const directionRef = useLatestRef(direction);
  const rollupTitlesRef = useLatestRef(rollupTitles);
  const drillIdRef = useLatestRef(drillId);
  const revealIdRef = useLatestRef(revealId);
  const numberedRef = useLatestRef(numbered);
  const litIdsRef = useLatestRef(litIds);
  const hideUnmatchedRef = useLatestRef(hideUnmatched);
  const highlightIdsRef = useLatestRef(highlightIds);
  const selectedRef = useLatestRef(selectedId);
  const selectedIdsRef = useLatestRef(selectedIds);
  const selectedEdgeIdRef = useLatestRef(selectedEdgeId);
  const onSelectEdgeRef = useLatestRef(onSelectEdge);
  const selectedOverlayRef = useLatestRef(selectedOverlay);
  const onSelectOverlayRef = useLatestRef(onSelectOverlay);
  const editingRef = useLatestRef(editingId);
  const selectedShapeIdRef = useLatestRef(selectedShapeId);
  // The id of the node just created via an add-and-edit (Tab/Enter/＋), so leaving it empty (Escape or
  // click-away) can discard it instead of stranding a blank node — MindManager-style. Cleared on commit.
  const justAddedRef = useRef<string | null>(null);
  // The map on both sides of the edit that added it.
  const addedRef = useRef<{
    before: MindMapDoc;
    after: MindMapDoc;
    history: History<DocSnapshot>;
  } | null>(null);
  // Set to a node id by runSlashCommand: the editor is about to unmount and its blur would otherwise
  // commit/discard the "/query" buffer, clobbering the command's effect. This makes the next
  // commit/cancel for that id a no-op. Self-clears when consumed; also reset on entering a fresh edit.
  const suppressCommitRef = useRef<string | null>(null);
  const linkingFromRef = useLatestRef(linkingFrom);
  // Escape ends the link being drawn (see the key handler), and nothing behind it.
  useEffect(() => (linkingFrom ? onBackgroundEscape(() => {}, 3) : undefined), [linkingFrom]);
  const onChangeRef = useLatestRef(onChange);
  const onSelectRef = useLatestRef(onSelect);
  const onMapLinkRef = useLatestRef(onMapLink);
  const onOpenNoteRef = useLatestRef(onOpenNote);
  const onOpenInfoRef = useLatestRef(onOpenInfo);
  const readOnlyRef = useLatestRef(readOnly);
  const onDropFilesOnNodeRef = useLatestRef(onDropFilesOnNode);
  const onExportBranchRef = useLatestRef(onExportBranch);
  const onHistoryRef = useLatestRef(onHistory);
  const onDeleteRef = useLatestRef(onDelete);
  const onHintRef = useLatestRef(onHint);
  /** End the "Link to…" gesture, and take its hint away. */
  const stopLinking = useCallback(() => {
    if (linkingFromRef.current) onHintRef.current?.("");
    setLinkingFrom(null);
  }, []);
  const onReadOnlyRef = useLatestRef(onReadOnly);
  // On mount, report the (possibly restored) history depths so the chrome's undo/redo buttons match a
  // restored tab session. A fresh canvas reports nothing-to-undo, which is also correct.
  useEffect(() => {
    const h = historyRef.current;
    onHistoryRef.current?.(h.past.length > 0, h.future.length > 0);
  }, []);
  const themeRef = useLatestRef(theme);

  // Layout-transition tween bookkeeping (#16): the in-flight rAF id + the loop's start timestamp.
  const layoutRaf = useRef<number | null>(null);
  const layoutStart = useRef<number | null>(null);
  // The size each topic had when it was last laid out; none for one not measured by then.
  const laidOutRef = useRef<Map<string, TopicNodeT["measured"]>>(new Map());
  // The side each main branch was last drawn on (#184): fed back into every render so an edit doesn't
  // re-balance existing branches across the root. Session-only by design; see withSideHint.
  const sideHintRef = useRef<SideHint>(new Map());
  // Cancel a running tween if the canvas unmounts mid-animation.
  useEffect(
    () => () => {
      if (layoutRaf.current != null) cancelAnimationFrame(layoutRaf.current);
    },
    [],
  );

  // Where every topic sits, to seed free-canvas mode from. Drilled in, the canvas holds one branch laid
  // out as if it were the map, so the whole map is laid out afresh instead.
  const wholeMapNodes = useCallback(
    (full = docRef.current, live: TopicNodeT[] = []): TopicNodeT[] => {
      const { nodes } = buildFlowState({
        doc: withSideHint(full, sideHintRef.current),
        palette: paletteRef.current,
        numbered: numberedRef.current,
        kind: full.meta?.freeform ? "freeform" : directionRef.current,
        measured: live, // none when drilled in: the sizes on the canvas are those of topics a few levels nearer to the centre
        selectedIds: new Set<string>(),
        selectedEdgeId: null,
        litIds: litIdsRef.current,
        hideUnmatched: hideUnmatchedRef.current,
      });
      const guess = estimateSizeOf(nodes);
      return nodes.map((n) => ({ ...n, measured: guess(n.id) }));
    },
    [],
  );
  const wholeMapPositions = useCallback(() => {
    const drilled = drillIdRef.current && !docRef.current.meta?.freeform;
    const nodes = drilled ? wholeMapNodes() : getNodes();
    return positionsOf(nodes);
  }, [getNodes, wholeMapNodes]);
  // Where the topics were when a drag began: by the end of it, what was dragged is drawn at its new place.
  const dragFrom = useRef<Map<string, { x: number; y: number }> | null>(null);
  // Free-canvas mode: a topic without a position of its own is drawn in a stack that any edit could shift. So
  // an edit gives each the place it is drawn at, and a new one the place it gets in the stack.
  const settled = useCallback(
    (doc: MindMapDoc): MindMapDoc => {
      // The branch that is shown alone counts as open there, also when it is folded on the map.
      const lacks = (d: MindMapDoc) =>
        hasUnplaced(d) || hasUnplaced(viewDoc(d, drillIdRef.current));
      if (!doc.meta?.freeform || !lacks(doc)) return doc;
      const live = getNodes() as TopicNodeT[];
      const drilled = drillIdRef.current !== null;
      const drawn = new Map([
        ...(drilled ? positionsOf(wholeMapNodes()) : []),
        ...(dragFrom.current ?? positionsOf(live)),
      ]);
      const kept = pinDrawn(doc, drawn);
      if (!lacks(kept)) return kept;
      const whole = pinDrawn(kept, positionsOf(wholeMapNodes(kept, drilled ? [] : live)));
      const branch = viewDoc(whole, drillIdRef.current);
      return hasUnplaced(branch)
        ? pinDrawn(whole, positionsOf(wholeMapNodes(openedAt(whole, branch.root))))
        : whole;
    },
    [getNodes, wholeMapNodes],
  );
  const drillPlaces = useRef<{ id: string; at: ReturnType<typeof positionsOf> } | null>(null);
  // Re-project + re-layout from a doc (with measured sizes when available, else estimated).
  const sync = useCallback(
    (newDoc: MindMapDoc, nextSelected?: string | null, animate = false) => {
      // Cancel any in-flight layout tween — a fresh sync supersedes it (whether it animates or not).
      if (layoutRaf.current != null) {
        cancelAnimationFrame(layoutRaf.current);
        layoutRaf.current = null;
      }
      docRef.current = newDoc;
      // The view is re-rooted when drilled (pure transform); docRef stays the FULL doc so every edit,
      // undo, and onChange still operate on the whole map. Overlays read renderDoc, so it's the view.
      let shown = viewDoc(newDoc, drillIdRef.current);
      const live = getNodes();
      // A branch is shown where its topics are on the whole map, also those without a position of their own.
      if (shown !== newDoc && newDoc.meta?.freeform && hasUnplaced(shown)) {
        const id = shown.root.id;
        if (drillPlaces.current?.id !== id)
          drillPlaces.current = {
            id,
            at: new Map([
              ...positionsOf(wholeMapNodes(openedAt(newDoc, shown.root))),
              ...positionsOf(live),
            ]),
          };
        shown = viewDoc(pinDrawn(newDoc, drillPlaces.current.at), id);
      } else if (shown === newDoc) drillPlaces.current = null;
      const view = revealIdRef.current ? unfoldTo(shown, revealIdRef.current) : shown;
      setRenderDoc(view);
      // A structural op passes its result node as the next anchor → selection collapses to it. A
      // bulk edit passes nothing → the multi-selection set is preserved across the re-render.
      if (nextSelected !== undefined) {
        selectedRef.current = nextSelected;
        selectedIdsRef.current = nextSelected ? new Set([nextSelected]) : new Set();
      }
      // Free-canvas mode overrides the picked layout: nodes sit at their own `pos`. The kind also
      // drives project()'s org-chart elbow stamping, so compute it before projecting.
      const kind = newDoc.meta?.freeform ? "freeform" : directionRef.current;
      // The whole model→canvas transform (project → layout → attachSide/attachBow → selection/dimming
      // flags) is the pure, unit-tested buildFlowState(); sync() only owns the React side effects.
      // Existing main branches keep the side they were last drawn on (#184); only new ones are balanced.
      laidOutRef.current = new Map(live.map((n) => [n.id, n.measured]));
      const { nodes, edges } = buildFlowState({
        doc: withSideHint(view, sideHintRef.current),
        whole: newDoc,
        palette: paletteRef.current,
        numbered: numberedRef.current,
        kind,
        measured: live,
        editingId: editingRef.current,
        selectedIds: selectedIdsRef.current,
        selectedEdgeId: selectedEdgeIdRef.current,
        litIds: litIdsRef.current,
        hideUnmatched: hideUnmatchedRef.current,
        highlightIds: highlightIdsRef.current,
        rollupTitles: rollupTitlesRef.current,
      });
      sideHintRef.current = recordSides(sideHintRef.current, view, nodes);
      // What was folded away on the map gets its place now, and an undo back to here gives it the same.
      const places = drillPlaces.current?.at;
      if (places)
        for (const [id, at] of positionsOf(nodes)) if (!places.has(id)) places.set(id, at);
      // The top topic of a drilled-in branch is always shown open: no toggle on it.
      if (shown !== newDoc)
        for (const n of nodes)
          if (n.id === view.root.id) n.data = { ...n.data, hasChildren: false };
      // React Flow hides a topic until it has measured it again. One that is on the canvas already stays, or the
      // click that ended an edit elsewhere (and saved it) would go through it to the canvas.
      for (const n of nodes)
        if (laidOutRef.current.get(n.id)?.width) n.style = { ...n.style, visibility: "visible" };
      // Edges follow the live node positions, so set them once up front; the nodes either snap or tween.
      setEdges(edges);
      const from = animate ? new Map(getNodes().map((n) => [n.id, n.position])) : null;
      const moves =
        !!from &&
        !reducedMotionRef.current &&
        canAnimate() &&
        nodes.some((n) => {
          const f = from.get(n.id);
          return f && (f.x !== n.position.x || f.y !== n.position.y);
        });
      if (!moves) {
        setNodes(nodes);
        return;
      }
      // Tween every node that exists in both the old + new layout from its old position to its new one;
      // nodes that just appeared (expand) start at their target. One rAF loop, eased, ~240ms.
      const tick = (now: number) => {
        if (layoutStart.current == null) layoutStart.current = now;
        const t = Math.min(1, (now - layoutStart.current) / LAYOUT_ANIM_MS);
        const e = easeInOutCubic(t);
        // Only the positions are the tween's: a click, a measurement or the filter can change the rest
        // of a topic while it runs, and must not be put back to how it was at the start.
        setNodes((shown) => {
          const live = new Map(shown.map((n) => [n.id, n]));
          return nodes.map((target) => {
            const now = live.get(target.id);
            const n = now ? withLiveFlags(target, now) : target;
            const f = from?.get(n.id);
            return f
              ? { ...n, position: { x: lerp(f.x, n.position.x, e), y: lerp(f.y, n.position.y, e) } }
              : n;
          });
        });
        if (t < 1) {
          layoutRaf.current = requestAnimationFrame(tick);
        } else {
          layoutRaf.current = null;
          layoutStart.current = null;
        }
      };
      layoutStart.current = null;
      layoutRaf.current = requestAnimationFrame(tick);
    },
    [getNodes, setNodes, setEdges, wholeMapNodes],
  );

  // Re-project + refit when the drill target changes (enter / exit / switch). Skips the initial mount
  // so it doesn't fight the restored-session viewport; thereafter a drill change re-roots and fits.
  const drillMounted = useRef(false);
  // A new layout is fitted to the window once it is drawn: until the nodes are others than these, it isn't.
  // Undefined: nothing has moved the view of a map just opened yet.
  const fitAfterRef = useRef<typeof nodes | null | undefined>(
    mountSession.current?.viewport ? null : undefined,
  );
  const openingRef = useRef(true);
  // Zoom to the whole map. React Flow's own fit counts the topics alone, and cuts off a summary beside them.
  const fitMap = useCallback(
    (duration: number = motion.dur.fit) => {
      const { width, height, minZoom } = flowStore.getState();
      const rects = drawnRects(getNodes());
      if (rects.size === 0 || !width || !height) return void fitView(FIT_VIEW_OPTIONS);
      const shown = viewDoc(docRef.current, drillIdRef.current);
      const kind = shown.meta?.freeform ? "freeform" : directionRef.current;
      const { x, y, w, h } = mapBounds(shown, rects, getEdges() as FlowEdge[], kind);
      const free = height - 24; // the status bar is at the bottom
      // Too large to show whole: around the middle of the topics. A long relationship bows far away from them.
      const boxes = [...rects.values()];
      const across = w * minZoom > width;
      const down = h * minZoom > free;
      const left = across ? Math.min(...boxes.map((r) => r.x)) : x;
      const top = down ? Math.min(...boxes.map((r) => r.y)) : y;
      const box = {
        x: left,
        y: top,
        width: across ? Math.max(...boxes.map((r) => r.x + r.w)) - left : w,
        height: down ? Math.max(...boxes.map((r) => r.y + r.h)) - top : h,
      };
      setViewport(getViewportForBounds(box, width, free, minZoom, FIT_MAX_ZOOM, 0.1), {
        duration: reducedMotionRef.current ? 0 : duration,
      });
    },
    [flowStore, getNodes, getEdges, fitView, setViewport],
  );
  const viewportSetRef = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: sync reads drillIdRef; refit only on change.
  useEffect(() => {
    if (!drillMounted.current) {
      drillMounted.current = true;
      return;
    }
    sync(docRef.current);
    if (viewportSetRef.current) return; // a saved view brings its own
    fitAfterRef.current = nodes;
  }, [drillId, sync]);

  // The guided walk moved on, or ended.
  const revealedRef = useRef(revealId);
  useEffect(() => {
    if (revealedRef.current === revealId) return;
    revealedRef.current = revealId;
    sync(docRef.current);
  }, [revealId, sync]);

  const fireSelect = useCallback((id: string | null) => {
    onSelectRef.current?.(resolveSelectedNode(docRef.current, id));
  }, []);

  // Emit the selected relationship (resolved, defaults filled) to the app's EdgeInspector, or null.
  const fireSelectEdge = useCallback((id: string | null) => {
    onSelectEdgeRef.current?.(resolveSelectedEdge(docRef.current, id));
  }, []);

  // Clear any selected relationship (when a node / the pane is selected — they're mutually exclusive).
  const clearEdgeSelection = useCallback(() => {
    if (selectedEdgeIdRef.current !== null) {
      setSelectedEdgeId(null);
      onSelectEdgeRef.current?.(null);
    }
  }, []);

  // Resolve + emit the selected overlay (boundary/summary/callout) to the OverlayInspector, or null.
  // The label is the raw stored value (the inspector edits it; the canvas applies display defaults).
  const fireSelectOverlay = useCallback((sel: OverlaySelect | null) => {
    if (!sel) {
      setSelectedOverlay(null);
      onSelectOverlayRef.current?.(null);
      return;
    }
    const resolved = resolveSelectedOverlay(docRef.current, sel);
    if (!resolved) return; // the overlay is gone — leave the current selection unchanged
    setSelectedOverlay(resolved);
    setSelectedShapeId(null); // overlay selection clears the shape channel
    onSelectOverlayRef.current?.(resolved);
  }, []);

  // Clear any selected overlay (mutually exclusive with node + edge selection).
  const clearOverlaySelection = useCallback(() => {
    if (selectedOverlayRef.current !== null) {
      setSelectedOverlay(null);
      onSelectOverlayRef.current?.(null);
    }
  }, []);

  /** For a field on the canvas that the inspector's sheet would cover: the sheet closes with the selection. */
  const uncover = useCallback(() => {
    if (!infoIsSheet()) return;
    clearEdgeSelection();
    clearOverlaySelection();
  }, [clearEdgeSelection, clearOverlaySelection]);

  // A topic selection excludes the other three kinds (edge, overlay, shape).
  const clearOtherSelections = useCallback(() => {
    clearEdgeSelection();
    clearOverlaySelection();
    setSelectedShapeId(null);
  }, [clearEdgeSelection, clearOverlaySelection]);

  // Collapse the selection to a single anchor (the single-select path), or clear it (id = null).
  const selectOnly = useCallback((id: string | null) => {
    setSelectedId(id);
    setSelectedIds(id ? new Set([id]) : new Set());
  }, []);

  // Select a free background shape / container (Tier 4 items 23 + 22): clear the node / edge / overlay
  // channels (mutual exclusion) and set the shape as the active object.
  const selectShape = useCallback(
    (id: string) => {
      setMenu(null);
      stopLinking();
      selectOnly(null);
      fireSelect(null);
      clearEdgeSelection();
      clearOverlaySelection();
      setSelectedShapeId(id);
    },
    [selectOnly, fireSelect, clearEdgeSelection, clearOverlaySelection, stopLinking],
  );

  // Mirror React Flow's own selection (marquee drag-select + Shift/Ctrl-click) into our set. It also reports
  // what the selection-flag effect set, and that can come late, with an older selection than ours: taken over,
  // the two would keep overruling each other until React gives up. So unless the user selected something in
  // React Flow, its report only tells which of our topics are no longer drawn.
  const nodesRef = useLatestRef(nodes);
  const selectedInFlow = useRef(false);
  // The topic pressed with Ctrl/⌘ outside the selection: dragged, it is copied by itself. The press adds it to
  // the selection, but that has to stay where it is, as a place to drop on.
  const copiedAlone = useRef<string | null>(null);
  const handleNodesChange = useCallback(
    (changes: Parameters<typeof onNodesChange>[0]) => {
      if (changes.some((c) => c.type === "select")) selectedInFlow.current = true;
      const alone = docRef.current.meta?.freeform ? null : copiedAlone.current;
      onNodesChange(
        alone ? changes.filter((c) => c.type !== "position" || c.id === alone) : changes,
      );
    },
    [onNodesChange],
  );
  const onSelectionChange = useCallback(
    ({ nodes: selNodes }: { nodes: { id: string }[] }) => {
      const byUser = selectedInFlow.current;
      selectedInFlow.current = false;
      const cur = selectedIdsRef.current;
      const drawn = nodesRef.current.filter((n) => !n.hidden && cur.has(n.id));
      const ids = new Set((byUser ? selNodes : drawn).map((n) => n.id));
      if (ids.size === cur.size && [...ids].every((x) => cur.has(x))) return;
      if (ids.size > 0) {
        clearOtherSelections();
      }
      setSelectedIds(ids);
      // Keep the anchor if it's still selected, else adopt the most-recently-selected node.
      const anchor =
        selectedRef.current && ids.has(selectedRef.current)
          ? selectedRef.current
          : ([...ids].at(-1) ?? null);
      setSelectedId(anchor);
      fireSelect(anchor);
    },
    [fireSelect, clearOtherSelections],
  );

  // Push the current undo/redo depths up so the Row-1 undo/redo buttons can live-enable/disable (#8).
  const reportHistory = useCallback(() => {
    const h = historyRef.current;
    onHistoryRef.current?.(h.past.length > 0, h.future.length > 0);
  }, []);

  const isFilteredOut = useCallback(
    (id: string): boolean =>
      hideUnmatchedRef.current && !!litIdsRef.current && !litIdsRef.current.has(id),
    [],
  );

  // The boxes of the whole map's topics.
  const mapBoxes = useCallback(() => {
    // What isn't shown is in the way as well: hidden by the filter, or outside the branch shown alone.
    const shown = getNodes();
    const onCanvas = new Set(shown.map((n) => n.id));
    const outside = drillIdRef.current ? wholeMapNodes().filter((n) => !onCanvas.has(n.id)) : [];
    // In Free layout a topic that was just moved is on its new place in the map, but not yet on the canvas.
    const { freeform } = docRef.current.meta ?? {};
    return [...shown, ...outside].map((n) => ({
      id: n.id,
      ...((freeform && findAnyNode(docRef.current, n.id)?.pos) || n.position),
      w: n.measured?.width ?? DEFAULT_SIZE.width,
      h: n.measured?.height ?? DEFAULT_SIZE.height,
    }));
  }, [getNodes, wholeMapNodes]);
  // In free-canvas mode a branch from another map goes beside the topic it is pasted under, not to where it
  // was over there; one pasted on the canvas goes where the click was.
  const placePasted = useCallback(
    (
      pasted: OpResult,
      parentId: string | null,
      clips: MapNode[],
      point?: { x: number; y: number },
    ): OpResult => {
      const siblings = parentId
        ? findAnyNode(pasted.doc, parentId)?.children
        : pasted.doc.floatingTopics;
      const copies = (siblings ?? []).slice(-clips.length);
      // A copy of a topic here stays near it. The id alone doesn't tell: many maps have a "root".
      const isHere = ({ id, topic, pos }: MapNode) => {
        const here = findAnyNode(docRef.current, id);
        return here?.topic === topic && here.pos?.x === pos?.x && here.pos?.y === pos?.y;
      };
      if (!pasted.doc.meta?.freeform) {
        // Its places in the other map mean nothing here once Free layout is turned on.
        const strangers = copies.filter((_, i) => !isHere(clips[i])).map((n) => n.id);
        return { ...pasted, doc: forgetPlaces(pasted.doc, strangers) };
      }
      const boxes = mapBoxes();
      const beside = boxes.find((b) => b.id === parentId);
      const at = point ?? (beside && { x: beside.x + beside.w + 48, y: beside.y });
      if (!at) return pasted;
      const sizes = new Map(wholeMapNodes(pasted.doc).map((n) => [n.id, n.measured]));
      const sizeOf = (id: string) => ({
        w: sizes.get(id)?.width ?? DEFAULT_SIZE.width,
        h: sizes.get(id)?.height ?? DEFAULT_SIZE.height,
      });
      if (beside && !point) {
        const parent = findAnyNode(pasted.doc, beside.id);
        const fresh = copies.map((n) => n.id);
        boxes.push(...openingBoxes(parent, fresh, boxes, at.x, at.y));
      }
      let doc = pasted.doc;
      const hasSpot = (n: MapNode): boolean => !!n.pos || n.children.some(hasSpot);
      for (const [i, copy] of copies.entries())
        if (point || (hasSpot(copy) && !isHere(clips[i])))
          doc = placeBranch(doc, copy.id, at, boxes, sizeOf);
      return { ...pasted, doc };
    },
    [mapBoxes, wholeMapNodes],
  );
  // In free-canvas mode a new topic gets a place of its own beside its parent, below what is there already.
  // The new topic that got its place to the left of its parent, with that place and the parent's, until its
  // text is done. Once either has been moved, the topic stays where it is.
  const leftOfParentRef = useRef<{ id: string; x: number; from: number } | null>(null);
  const withSpot = useCallback(
    (added: OpResult): OpResult => {
      const id = added.selectId;
      if (!id || !added.doc.meta?.freeform || findAnyNode(added.doc, id)?.pos) return added;
      const boxes = mapBoxes();
      const parent = findParent(added.doc, id);
      // A floating topic's sibling goes below it.
      const beside = boxes.find((n) => n.id === (parent?.id ?? selectedRef.current));
      if (!beside) return added;
      const boxOf = (n: MapNode | null) => boxes.find((b) => n && b.id === n.id);
      const left =
        parent &&
        growsLeft(
          beside,
          parent.children.flatMap((n) => (n.id !== id && boxOf(n)) || []),
          boxOf(findParent(added.doc, parent.id)),
        );
      const x = left
        ? beside.x - FREE_GAP - DEFAULT_SIZE.width
        : parent
          ? beside.x + beside.w + FREE_GAP
          : beside.x;
      let y = parent ? beside.y : beside.y + beside.h + 16;
      boxes.push(...openingBoxes(parent, [id], boxes, x, beside.y));
      const inTheWay = (n: (typeof boxes)[number]) =>
        n.x < x + DEFAULT_SIZE.width &&
        n.x + n.w > x &&
        n.y < y + DEFAULT_SIZE.height + 8 &&
        n.y + n.h + 8 > y;
      for (let hit = boxes.find(inTheWay); hit; hit = boxes.find(inTheWay)) y = hit.y + hit.h + 16;
      leftOfParentRef.current = left ? { id, x, from: beside.x } : null;
      return { ...added, doc: setNodePos(added.doc, id, x, y).doc };
    },
    [mapBoxes],
  );
  // The text of a topic that was edited. One just put to the left of its parent, with room for a blank one,
  // grows away from it.
  const named = useCallback(
    (id: string, rich: string | undefined, plain: string): OpResult => {
      const doc = docRef.current;
      const result = setTopicRich(doc, id, rich, plain);
      const node = findAnyNode(doc, id);
      const parent = findParent(doc, id);
      const placed = leftOfParentRef.current;
      if (id !== placed?.id || node?.pos?.x !== placed.x || !parent) return result;
      const boxes = mapBoxes();
      const beside = boxes.find((b) => b.id === parent.id);
      const own = boxes.find((b) => b.id === id);
      if (beside?.x !== placed.from || !own) return result;
      const x = beside.x - FREE_GAP - own.w;
      placed.x = x;
      return { ...result, doc: setNodePos(result.doc, id, x, node.pos.y).doc };
    },
    [mapBoxes],
  );
  // Apply a pure op: persist + re-render; optionally enter edit on the resulting node. False when View
  // mode turned it down, so a caller doesn't report (or clean up after) an edit that never happened.
  const tellIfHidden = useCallback(
    (id: string, select = false) =>
      requestAnimationFrame(() => {
        const node = getNodes().find((n) => n.id === id);
        if (node?.hidden) onHintRef.current?.(t("canvas.hint.filteredOut"));
        else if (node && select && !selectedRef.current) {
          selectOnly(id);
          fireSelect(id);
        }
      }),
    [getNodes, selectOnly, fireSelect],
  );

  const apply = useCallback(
    (given: OpResult, edit = false, animate = false, coalesceKey?: string): boolean => {
      // What the filter hides can't be selected (React Flow would go round in circles), so say where a new
      // topic went, unless it turns out to match.
      const added = edit ? null : given.selectId;
      const result = edit
        ? withSpot(given)
        : added && isFilteredOut(added)
          ? { ...given, selectId: null }
          : given;
      if (added && result !== given) tellIfHidden(added, true);
      // View mode: every canvas edit funnels through here — let folds through, drop the rest whole
      // (including its selection, which may name a node the blocked op would have created).
      if (
        readOnlyRef.current &&
        result.doc !== docRef.current &&
        !onlyFoldsChanged(docRef.current, result.doc)
      ) {
        onReadOnlyRef.current?.();
        return false;
      }
      if (result.doc !== docRef.current && sameContent(result.doc, docRef.current)) {
        // Choosing what is chosen already is no step to undo. A dragged topic still goes back to its place.
        sync(docRef.current, result.selectId, animate);
      } else if (result.doc !== docRef.current) {
        const doc = settled(result.doc);
        // Coalesce repeated same-key edits within a short window into one undo step (S4): on a matching
        // key inside COALESCE_MS, skip pushing a snapshot (the pre-spree doc is already on top of `past`).
        const now = Date.now();
        const history = historyRef.current;
        const drilled = viewDoc(doc, drillIdRef.current) !== doc;
        if (drilled && countOverlays(doc) > countOverlays(docRef.current))
          onHintRef.current?.(t("canvas.hint.shownOnWholeMap"));
        const prevCoalesce = coalesceRef.current;
        const coalesce =
          coalesceKey !== undefined &&
          prevCoalesce?.key === coalesceKey &&
          now - prevCoalesce.at < COALESCE_MS;
        if (!coalesce) {
          // Snapshot the old doc + the anchor selected with it, so undo restores the selection.
          historyRef.current = record(historyRef.current, {
            doc: docRef.current,
            anchor: selectedRef.current,
          });
          reportHistory();
        }
        // Track the key for the next click; a non-keyed apply clears it, breaking the coalesce chain.
        // Naming a new topic is part of adding it, however long the typing takes.
        const key = edit ? `name:${result.selectId}` : coalesceKey;
        const at = edit
          ? Number.POSITIVE_INFINITY
          : Math.max(now, (coalesce && prevCoalesce.at) || 0);
        coalesceRef.current = key !== undefined ? { key, at } : null;
        if (edit) {
          addedRef.current = { before: docRef.current, after: doc, history };
          editingRef.current = result.selectId ?? null; // so that a filter doesn't hide it from the start
        }
        sync(doc, result.selectId, animate);
        onChangeRef.current?.(doc);
        // The panel about a selected line or overlay shows it as it is now.
        if (selectedEdgeIdRef.current) fireSelectEdge(selectedEdgeIdRef.current);
        if (selectedOverlayRef.current) fireSelectOverlay(selectedOverlayRef.current);
      }
      if (result.selectId !== undefined) {
        selectOnly(result.selectId);
        if (result.selectId) clearOtherSelections(); // or Delete would still act on that object
        fireSelect(result.selectId);
        if (edit) {
          setEditSeed(null); // a new node seeds with its (empty) topic, not a leftover typed char
          setEditingId(result.selectId);
          justAddedRef.current = result.selectId; // discardable if left empty (Escape / click-away)
        }
      }
      return true;
    },
    [
      sync,
      fireSelect,
      selectOnly,
      clearOtherSelections,
      reportHistory,
      tellIfHidden,
      isFilteredOut,
      settled,
      withSpot,
      fireSelectEdge,
      fireSelectOverlay,
    ],
  );
  // Once a new topic has its name, giving it another is a step of its own.
  useEffect(() => {
    if (!editingId) coalesceRef.current = null;
  }, [editingId]);
  // Drilled in, only one branch is drawn: its top topic's id, or null when the whole map is shown.
  const drilledRoot = useCallback((): string | null => {
    const shown = viewDoc(docRef.current, drillIdRef.current).root.id;
    return shown === docRef.current.root.id ? null : shown;
  }, []);
  // New topics have to land where they are drawn: drilled in, beside the branch's top topic is not on
  // the canvas, and neither is anything floating. Both become children of that topic instead.
  const newSibling = useCallback(
    (id: string): OpResult =>
      id === drilledRoot() ? addChild(docRef.current, id) : addSibling(docRef.current, id),
    [drilledRoot],
  );
  const newFreeTopic = useCallback(
    (topic: string, link?: string, at?: { x: number; y: number }): OpResult => {
      const parent = drilledRoot();
      if (!parent) return addFloatingTopic(docRef.current, topic, link, at);
      const added = addChild(docRef.current, parent);
      const id = added.selectId;
      if (!id) return added;
      let { doc } = topic ? setTopic(added.doc, id, topic) : added;
      if (link) doc = setHyperlink(doc, id, link).doc;
      if (at && doc.meta?.freeform) doc = setNodePos(doc, id, at.x, at.y).doc;
      return { doc, selectId: id };
    },
    [drilledRoot],
  );
  // Draw a relationship, silently, and open its label for typing on the line. Drilled in, relationships
  // aren't drawn, so there is no line to type on.
  const relate = useCallback(
    (from: string, to: string) => {
      const r = addLink(docRef.current, from, to, "");
      if (r.doc === docRef.current || !apply(r)) return;
      const created = (r.doc.links ?? []).find((l) => l.from === from && l.to === to);
      if (created && !drilledRoot()) setEditingLinkId(created.id);
    },
    [apply, drilledRoot],
  );
  // Shapes and backdrops aren't drawn while drilled in, and adding one re-lays out the whole map.
  const refuseDrilled = useCallback((): boolean => {
    if (!drilledRoot()) return false;
    onHintRef.current?.(t("canvas.hint.wholeMapOnly"));
    return true;
  }, [drilledRoot]);
  // For the edits that put a topic elsewhere in the map: not to where it would vanish from the canvas.
  const applyInView = useCallback(
    (result: OpResult, moved = result.selectId ? [result.selectId] : []): boolean => {
      const shown = viewDoc(result.doc, drillIdRef.current);
      const gone = drilledRoot() !== null && moved.some((id) => !findNode(shown, id));
      if (gone) onHintRef.current?.(t("canvas.hint.leavesBranch"));
      return gone ? false : apply(result);
    },
    [apply, drilledRoot],
  );
  const applyPlaced = useCallback(
    (ids: Iterable<string>, op: (doc: MindMapDoc) => OpResult, coalesceKey?: string): boolean => {
      const moving = [...ids];
      const doc = docRef.current;
      const drawn = dragFrom.current ?? positionsOf(getNodes());
      const result = op(doc);
      return apply(
        result.doc === doc
          ? result
          : { ...result, doc: carryFolded(doc, result.doc, moving, drawn) },
        false,
        false,
        coalesceKey,
      );
    },
    [apply, getNodes],
  );
  // Detach a branch. In free-canvas mode it stays where it is drawn, and so do the others.
  const detach = useCallback(
    (id: string): OpResult => {
      const doc = docRef.current;
      const at = getNodes().find((n) => n.id === id)?.position;
      const pinned = doc.meta?.freeform && at && !findAnyNode(doc, id)?.pos;
      const r = detachBranch(pinned ? setNodePos(doc, id, at.x, at.y).doc : doc, id);
      return r.selectId ? r : { doc: docRef.current };
    },
    [getNodes],
  );
  // Set / clear a main branch's pinned side. Back to Auto forgets where it was last drawn, so it is
  // balanced against the others rather than staying where the pin held it.
  const applySide = useCallback(
    (id: string, side: "left" | "right" | undefined) => {
      if (!side) {
        const next = new Map(sideHintRef.current);
        next.delete(id);
        sideHintRef.current = next;
      }
      apply(setNodeSide(docRef.current, id, side));
    },
    [apply],
  );

  // Enter inline edit for a node; `seed` is the character to start typing with (type-to-edit),
  // or null for a normal edit (seed the existing topic + select all).
  const allowEdit = useCallback((): boolean => {
    if (readOnlyRef.current) onReadOnlyRef.current?.();
    return !readOnlyRef.current;
  }, []);
  const startEdit = useCallback(
    (id: string, seed: string | null = null) => {
      if (!allowEdit()) return;
      suppressCommitRef.current = null; // a fresh edit is never a leftover slash-command suppression
      setEditSeed(seed);
      setEditingId(id);
    },
    [allowEdit],
  );

  // Undo/redo restore a snapshot (doc + its selection anchor) without recording it. Passing the anchor
  // as sync's nextSelected re-selects it — and re-fires it to the inspector — so undo restores what was
  // selected, not just the structure (MindManager-style). The anchor may be absent in the restored doc
  // (it's just not highlighted then), so this is safe.
  const restore = useCallback(
    ({ doc, anchor }: DocSnapshot) => {
      // What it selects gets the next key: not a topic outside the drilled-in branch or the filter.
      const shown = !!anchor && !!findAnyNode(viewDoc(doc, drillIdRef.current), anchor);
      // The filter hasn't been put to a topic that this brings back.
      const filtered = hideUnmatchedRef.current && !!litIdsRef.current;
      const hidden =
        filtered &&
        !litIdsRef.current?.has(anchor ?? "") &&
        !!findAnyNode(docRef.current, anchor ?? "");
      const visible = shown && !hidden;
      const snap = { doc, anchor: visible ? anchor : null };
      // As in `setFreeform`: this puts a branch drilled into elsewhere.
      if (drilledRoot() && !doc.meta?.freeform !== !docRef.current.meta?.freeform)
        fitAfterRef.current = nodesRef.current;
      sync(snap.doc, snap.anchor);
      // selectOnly drives the React selection STATE (not just the imperative ref sync writes) — without
      // it the state→ref mirror (useLatestRef) reverts the anchor on the next render, so the highlight,
      // the StatusBar count, and the next keyboard op would all stay on the pre-undo node.
      selectOnly(snap.anchor);
      fireSelect(snap.anchor);
      if (snap.anchor) clearOtherSelections();
      else {
        // A selected relationship / boundary / summary / callout keeps its selection, and its inspector
        // must show the restored values (or close, when the step took the object away).
        if (selectedEdgeIdRef.current) {
          if (snap.doc.links?.some((l) => l.id === selectedEdgeIdRef.current))
            fireSelectEdge(selectedEdgeIdRef.current);
          else clearEdgeSelection();
        }
        const overlay = selectedOverlayRef.current;
        if (overlay) fireSelectOverlay(resolveSelectedOverlay(snap.doc, overlay) ? overlay : null);
      }
      onChangeRef.current?.(snap.doc);
    },
    [
      drilledRoot,
      sync,
      selectOnly,
      fireSelect,
      clearOtherSelections,
      clearEdgeSelection,
      fireSelectEdge,
      fireSelectOverlay,
    ],
  );
  const undoAction = useCallback(() => {
    if (readOnlyRef.current) return onReadOnlyRef.current?.(); // history is frozen with the map
    // From the toolbar, in the middle of typing: that is what is undone. Leaving a new topic empty drops it.
    if (editingRef.current) {
      const added = justAddedRef.current;
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      if (added && !findAnyNode(docRef.current, added)) return;
    }
    coalesceRef.current = null; // an undo breaks any open coalesce chain (S4)
    const r = undoHistory(historyRef.current, { doc: docRef.current, anchor: selectedRef.current });
    if (r) {
      historyRef.current = r.history;
      reportHistory();
      restore(r.value);
    }
  }, [restore, reportHistory]);
  const redoAction = useCallback(() => {
    if (readOnlyRef.current) return onReadOnlyRef.current?.();
    coalesceRef.current = null; // a redo breaks any open coalesce chain (S4)
    const r = redoHistory(historyRef.current, { doc: docRef.current, anchor: selectedRef.current });
    if (r) {
      historyRef.current = r.history;
      reportHistory();
      restore(r.value);
    }
  }, [restore, reportHistory]);

  // Discard a just-created node that was left empty (no text, no children) — e.g. Tab/Enter spawned it
  // and the user pressed Escape or clicked away without typing. Removes ONLY that node from the current
  // doc (so any text committed onto a sibling in the same gesture — e.g. Enter, which commits the prior
  // node then adds this one — is preserved), then pops the add's snapshot so create+discard nets to
  // nothing in undo, and re-selects what was selected before the add — the way MindManager drops an
  // abandoned new topic. Returns false (caller leaves it be) if it isn't empty.
  const discardJustAdded = useCallback(
    (id: string): boolean => {
      coalesceRef.current = null; // popping the add's snapshot must not be coalesced into (S4)
      const node = findAnyNode(docRef.current, id);
      const added = addedRef.current?.after === docRef.current ? addedRef.current : null;
      // A tag / link / marker typed into it is content too, even with no text left. The text on record is
      // from a save in the middle of typing when nothing else has changed since: that has been cleared.
      if (
        !node ||
        (node.topic.trim() && !added) ||
        node.children.length > 0 ||
        node.tags?.length ||
        node.icons?.length ||
        node.hyperlink ||
        node.note ||
        node.image ||
        node.attachments?.length
      )
        return false;
      // Adding it may have opened its folded parent: with nothing else changed, go back to before.
      const r: OpResult = added ? { doc: added.before } : deleteNode(docRef.current, id);
      if (r.doc === docRef.current) return false; // couldn't remove (shouldn't happen for a non-root)
      const past = historyRef.current.past;
      const anchor = past.length > 0 ? past[past.length - 1].anchor : (r.selectId ?? null);
      if (added)
        historyRef.current = added.history; // with whatever could be redone
      else if (past.length > 0)
        historyRef.current = { past: past.slice(0, -1), future: historyRef.current.future };
      reportHistory();
      sync(r.doc, anchor);
      selectOnly(anchor);
      fireSelect(anchor);
      onChangeRef.current?.(r.doc);
      return true;
    },
    [sync, selectOnly, fireSelect, reportHistory],
  );

  // What a drop can land on: not the topics that the filter hides.
  const shownNodes = useCallback(() => getNodes().filter((n) => !n.hidden), [getNodes]);

  // Where a dragged topic would land: the node whose box contains the dragged node's centre (excluding
  // the dragged node + its own subtree), plus WHERE within it — the top quarter inserts the dragged
  // node as a sibling *before* the target, the bottom quarter *after* it, the broad middle nests it as
  // a *child* (the same band rule the outline panel uses, via outlineDropWhere). The root and the floating topics have no parent,
  // so before/after collapses to child there. Single source of truth for the live indicator + the drop.
  const findDropTarget = useCallback(
    (dragId: string, dropPos: { x: number; y: number }) =>
      resolveDropTarget(
        shownNodes(),
        dragId,
        subtreeIds(findAnyNode(docRef.current, dragId)),
        dropPos,
        new Set([
          drilledRoot() ?? docRef.current.root.id,
          ...(docRef.current.floatingTopics ?? []).map((f) => f.id),
        ]),
      ),
    [shownNodes, drilledRoot],
  );

  // Live drop-target highlight while dragging (skipped in free-canvas mode, where a drag just moves
  // the node). The exact node this resolves is the one handleDragStop will re-parent under.
  // The dragged box + the other nodes' boxes, for free-canvas alignment snapping. Pulled from the live
  // React Flow nodes (measured sizes), excluding the dragged node.
  const snapFor = useCallback(
    (dragId: string, dragPos: { x: number; y: number }) => {
      const nodes = shownNodes();
      const dn = nodes.find((n) => n.id === dragId);
      const w = dn?.measured?.width ?? 0;
      const h = dn?.measured?.height ?? 0;
      const others = nodes
        .filter((n) => n.id !== dragId && n.measured?.width && n.measured?.height)
        .map((n) => ({
          x: n.position.x,
          y: n.position.y,
          w: n.measured?.width ?? 0,
          h: n.measured?.height ?? 0,
        }));
      return computeSnap({ x: dragPos.x, y: dragPos.y, w, h }, others);
    },
    [shownNodes],
  );

  const draggingRef = useRef(false);
  const handleDrag = useCallback(
    (dragId: string, dragPos: { x: number; y: number }) => {
      draggingRef.current = true;
      if (docRef.current.meta?.freeform) {
        setDropTargetId(null);
        // A group drag moves the whole selection together (React Flow does the visual move); skip the
        // single-node alignment guides — they'd only track the cursor node, not the group.
        const ids = selectedIdsRef.current;
        if (ids.size > 1 && ids.has(dragId)) {
          setGuides([]);
          return;
        }
        // Preview alignment guides while dragging; the node itself snaps into place on release (below).
        setGuides(snapFor(dragId, dragPos).guides);
        return;
      }
      // Tree mode: highlight a child drop-target ring, or show an insertion line for a sibling reorder.
      const t = findDropTarget(dragId, dragPos);
      if (!t) {
        setDropTargetId(null);
        setInsertEdge(null);
      } else if (t.where === "child") {
        setDropTargetId(t.id);
        setInsertEdge(null);
      } else {
        setDropTargetId(null);
        setInsertEdge({ id: t.id, after: t.where === "after" });
      }
    },
    [findDropTarget, snapFor],
  );

  // Drag a node onto another to re-parent it; an invalid/empty drop snaps it back. In free-canvas
  // mode a drag instead persists the node's new (alignment-snapped) position (no re-parenting).
  const pressedSelection = useRef<ReadonlySet<string>>(new Set());
  // The siblings that `id` can be seen to change places with: not one the filter hides or outside the branch
  // drilled into, and for a main branch
  // of a two-sided map only those on its side.
  const passable = useCallback(
    (id: string): ((other: string) => boolean) => {
      const nodes = new Map(getNodes().map((n) => [n.id, n]));
      const sideOf = (n?: { data: unknown }) => (n?.data as TopicData | undefined)?.side;
      const sided =
        directionRef.current === "side" &&
        !docRef.current.meta?.freeform &&
        findParent(docRef.current, id)?.id === (drillIdRef.current ?? docRef.current.root.id);
      return (other) =>
        nodes.has(other) &&
        !nodes.get(other)?.hidden &&
        (!sided || sideOf(nodes.get(other)) === sideOf(nodes.get(id)));
    },
    [getNodes],
  );
  // Beside a main branch of the two-sided map means on its side: the pin says so, or the branch would go
  // back to where it was and only the order would change, out of sight.
  const besideTarget = useCallback(
    (r: OpResult, ids: Iterable<string>, target: { id: string; where: string }): OpResult => {
      if (target.where === "child" || directionRef.current !== "side") return r;
      const sideOf = (id: string) => (getNodes().find((n) => n.id === id)?.data as TopicData)?.side;
      const side = sideOf(target.id);
      const centre = drillIdRef.current ?? r.doc.root.id;
      const isMain = (d: MindMapDoc, id: string) => findParent(d, id)?.id === centre;
      if (!side || !isMain(r.doc, target.id)) return r;
      let doc = r.doc;
      for (const id of ids)
        if (isMain(doc, id) && !(isMain(docRef.current, id) && sideOf(id) === side))
          doc = setNodeSide(doc, id, side).doc;
      return { ...r, doc };
    },
    [getNodes],
  );

  const handleDragStop = useCallback(
    (
      dragId: string,
      dropPos: { x: number; y: number },
      mods?: { shift?: boolean; ctrl?: boolean },
    ) => {
      draggingRef.current = false;
      setDropTargetId(null);
      setInsertEdge(null);
      if (docRef.current.meta?.freeform) {
        setGuides([]);
        // Group drag: the whole selection moved together, so persist EVERY selected node's new
        // position (read live off the React Flow nodes, which onNodesChange kept in step) in one undo
        // step — otherwise only the cursor node would stick and the rest would snap back to layout.
        const ids = selectedIdsRef.current;
        if (ids.size > 1 && ids.has(dragId)) {
          const live = getNodes();
          const positions = [...ids]
            .map((id) => {
              const n = live.find((m) => m.id === id);
              if (!n || findAnyNode(docRef.current, id)?.locked) return null;
              return { id, x: n.position.x, y: n.position.y };
            })
            .filter((p): p is { id: string; x: number; y: number } => p !== null);
          if (positions.length > 0) applyPlaced(ids, (doc) => setNodePositions(doc, positions));
          return;
        }
        // A locked node is draggable:false so this rarely fires, but guard the write anyway.
        if (findAnyNode(docRef.current, dragId)?.locked) return;
        const snap = snapFor(dragId, dropPos);
        applyPlaced([dragId], (doc) => setNodePos(doc, dragId, snap.x, snap.y));
        return;
      }
      // Tree mode: nest as a child (centre) or reorder as a sibling before/after the target (edges).
      const t = findDropTarget(dragId, dropPos);
      const sel = selectedIdsRef.current;
      const group = sel.size > 1 && sel.has(dragId);
      const free = group
        ? [...sel].filter((id) => !findAnyNode(docRef.current, id)?.locked)
        : [dragId];
      if (!t) {
        // Shift+drop on empty canvas DETACHES the branch to a floating topic (MindManager's
        // drag-out-to-detach) instead of snapping back; a plain empty drop still snaps back.
        if (mods?.shift && dragId !== docRef.current.root.id) {
          const ids = orderedBranches(docRef.current, free);
          const d = applyAcrossIds(docRef.current, ids, detachBranch);
          if (d.doc !== docRef.current && applyInView(d, ids)) return;
        }
        sync(docRef.current); // no valid target → snap back to the computed layout
        return;
      }
      // Ctrl/⌘+drop COPIES the branch (fresh ids) to where it would have moved —
      // the original stays put (the re-layout after apply snaps it back to its computed position).
      if (mods?.ctrl && dragId !== docRef.current.root.id) {
        // Dragging with Ctrl adds the topic to the selection, or takes it out: what counts is the
        // selection it was pressed in.
        const had = pressedSelection.current;
        const nodes = (had.has(dragId) ? orderedBranches(docRef.current, had) : [dragId])
          .map((id) => findAnyNode(docRef.current, id))
          .filter((n): n is MapNode => Boolean(n));
        const beside = t.where === "child" ? null : findParent(docRef.current, t.id);
        let c = addSubtree(docRef.current, beside?.id ?? t.id, nodes);
        if (beside && c.selectId) {
          const first = c.selectId;
          const copies = (findParent(c.doc, first)?.children ?? []).slice(-nodes.length);
          const ids = copies.map((n) => n.id);
          c = besideTarget(moveSelectionInTree(c.doc, ids, first, t.id, t.where), ids, t);
          c.selectId = first;
        }
        if (c.doc !== docRef.current) apply(c);
        else sync(docRef.current);
        return;
      }
      // Group drag: when the grabbed node is part of a multi-selection, move every selected branch to
      // the target in one undo step (previously only the grabbed node moved — a silent surprise).
      const r = group
        ? moveSelectionInTree(docRef.current, free, dragId, t.id, t.where)
        : moveInTree(docRef.current, dragId, t.id, t.where);
      const moved = r.doc !== docRef.current && applyInView(besideTarget(r, free, t), free);
      if (!moved) sync(docRef.current); // snap back to the computed layout
    },
    [applyInView, applyPlaced, apply, sync, findDropTarget, snapFor, getNodes, besideTarget],
  );

  // Selecting a relationship opens the EdgeInspector; clear node + overlay (mutually exclusive), and the
  // menu / link-draw gesture.
  const selectEdge = (id: string) => {
    setMenu(null);
    stopLinking();
    selectOnly(null);
    fireSelect(null);
    clearOverlaySelection();
    setSelectedShapeId(null);
    setSelectedEdgeId(id);
    fireSelectEdge(id);
  };

  /** Type a relationship's label on its line. */
  const labelLink = (id: string) => {
    uncover();
    setEditingLinkId(id);
  };

  const selectNothing = () => {
    stopLinking();
    selectOnly(null);
    fireSelect(null);
    clearEdgeSelection();
    clearOverlaySelection();
    setSelectedShapeId(null);
    setMenu(null);
  };
  const selectNothingRef = useRef(selectNothing);
  selectNothingRef.current = selectNothing;

  // Pressing on a topic ends the edit in another one, which can lay the map out anew and move the
  // pressed topic away before the button is up. The click is still meant for the topic that was pressed.
  const pressedRef = useRef<{ id: string; x: number; y: number } | null>(null);
  // The same for a relationship, whose line is drawn anew when an edit ends: the browser then sends no click.
  const pressedEdge = useRef<{ id: string; x: number; y: number } | null>(null);
  const movedAway = useRef<{ id: string; at: number; x: number; y: number } | null>(null);
  const notePress = (e: ReactPointerEvent) => {
    const el = e.target as Element;
    const id = el.closest(".react-flow__node")?.getAttribute("data-id");
    const plain = e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey;
    // Shift selects topics here. The browser would select the page's text up to this point as well, and
    // Ctrl/⌘+C would then copy that.
    if (e.shiftKey && !el.closest("input, textarea, [contenteditable='true']"))
      window.getSelection()?.removeAllRanges();
    const ends = editingRef.current && id !== editingRef.current && !el.closest("button, a");
    const at = { x: e.clientX, y: e.clientY };
    pressedRef.current = id && plain && ends ? { id, ...at } : null;
    pressedSelection.current = selectedIdsRef.current;
    const alone = (e.ctrlKey || e.metaKey) && id && !selectedIdsRef.current.has(id);
    copiedAlone.current = alone ? id : null;
    const edge = el.closest(".react-flow__edge-crosslink")?.getAttribute("data-id");
    const field = document.activeElement?.matches("input, textarea, [contenteditable='true']");
    pressedEdge.current = edge && plain && field ? { id: edge, ...at } : null;
  };
  const releaseEdge = (e: ReactPointerEvent) => {
    const pressed = pressedEdge.current;
    pressedEdge.current = null;
    if (!pressed || Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 5) return; // a drag
    if (docRef.current.links?.some((link) => link.id === pressed.id)) selectEdge(pressed.id);
  };
  const clickPressed = (e: ReactMouseEvent) => {
    const pressed = pressedRef.current;
    pressedRef.current = null;
    if (!pressed || Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 5) return; // a drag
    const hit = (e.target as Element).closest(".react-flow__node")?.getAttribute("data-id");
    if (hit === pressed.id || !findAnyNode(docRef.current, pressed.id)) return;
    e.stopPropagation();
    clearOtherSelections();
    selectOnly(pressed.id);
    fireSelect(pressed.id);
    movedAway.current = { ...pressed, at: e.timeStamp };
  };
  // The second click of a double-click on such a topic falls where it was: on the bare canvas, or on
  // whatever is there now.
  const doubleClickPressed = (e: ReactMouseEvent) => {
    const moved = movedAway.current;
    movedAway.current = null;
    if (!moved || e.timeStamp - moved.at > 1000 || !findAnyNode(docRef.current, moved.id)) return;
    if (Math.hypot(e.clientX - moved.x, e.clientY - moved.y) > 5) return; // on something else
    e.stopPropagation();
    startEdit(moved.id);
  };
  // React Flow leaves a touch on a topic to the drag, so a second finger there didn't zoom. From then on the
  // touch is ours until the last finger is up: React Flow would go on panning with the first one.
  const pinch = useRef<{ at: Viewport; x: number; y: number; apart: number } | null>(null);
  const fingers = (e: React.TouchEvent) => {
    const [a, b] = [e.touches[0], e.touches[1]];
    const pane = e.currentTarget.getBoundingClientRect();
    return {
      x: (a.clientX + b.clientX) / 2 - pane.left,
      y: (a.clientY + b.clientY) / 2 - pane.top,
      apart: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
    };
  };
  const handleTouchStart = (e: React.TouchEvent) => {
    const landed = e.changedTouches[0]?.target;
    const onItem = landed instanceof Element && landed.closest(".nopan");
    if (e.touches.length === 2 && (onItem || pinch.current))
      pinch.current = { at: getViewport(), ...fingers(e) };
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    if (!pinch.current) return;
    e.stopPropagation();
    if (e.touches.length !== 2) return;
    const { at, ...from } = pinch.current;
    const to = fingers(e);
    const { minZoom, maxZoom } = flowStore.getState();
    const zoom = Math.min(maxZoom, Math.max(minZoom, (at.zoom * to.apart) / from.apart));
    // What was between the fingers stays there.
    const grown = zoom / at.zoom;
    setViewport({
      x: to.x - (from.x - at.x) * grown,
      y: to.y - (from.y - at.y) * grown,
      zoom,
    });
  };
  // React Flow drops a drag when a second finger comes down, without saying so: put the topic back once the
  // last finger is up. A drag that did end has been handled by the time the timer runs.
  const handleTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      if (e.touches.length === 0) pinch.current = null;
      if (e.touches.length > 0 || !draggingRef.current) return;
      setTimeout(() => {
        if (!draggingRef.current) return;
        draggingRef.current = false;
        setDropTargetId(null);
        setInsertEdge(null);
        setGuides([]);
        sync(docRef.current);
      }, 0);
    },
    [sync],
  );

  // Where a zoom step that is still on its way goes: the next one counts from there, not from half way.
  const zoomGoalRef = useRef({ zoom: 1, until: 0 });
  const zoomBy = useCallback(
    (factor: number) => {
      const duration = reducedMotionRef.current ? 0 : motion.dur.viewport;
      const { minZoom, maxZoom } = flowStore.getState();
      const goal = zoomGoalRef.current;
      const from = performance.now() < goal.until ? goal.zoom : getViewport().zoom;
      const zoom = Math.min(maxZoom, Math.max(minZoom, from * factor));
      zoomGoalRef.current = { zoom, until: performance.now() + duration };
      void zoomTo(zoom, { duration });
    },
    [flowStore, getViewport, zoomTo],
  );

  const centre = useCallback(
    (id: string, zoom = 1) => {
      const n = getNodes().find((m) => m.id === id);
      if (!n) return;
      const w = n.measured?.width ?? 0;
      const h = n.measured?.height ?? 0;
      setCenter(n.position.x + w / 2, n.position.y + h / 2, {
        zoom,
        duration: reducedMotionRef.current ? 0 : motion.dur.fit,
      });
    },
    [getNodes, setCenter],
  );
  // A topic being named has to be in view, also a new one that found its place outside the canvas, and one that
  // grows as it is typed: pan as far as it takes, once it is drawn.
  const editingSize = useStore((s) => {
    const m = editingId ? s.nodeLookup.get(editingId)?.measured : undefined;
    return m ? `${m.width} ${m.height}` : "";
  });
  // The right edge a topic on the left had when its editing began, and whether it was drawn elsewhere since.
  const editRightRef = useRef<{ id: string; right: number } | null>(null);
  const movedForEditRef = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: editingSize is the trigger, not an input.
  useEffect(() => {
    if (!editingId) {
      editRightRef.current = null;
      return;
    }
    let raf = 0;
    raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => {
        let n = getNodes().find((m) => m.id === editingId);
        if (!n || n.hidden) return;
        // A topic on the left grows away from its parent as it is typed, as it will be placed. Drawn only: the
        // layout or, in Free layout, the text being set decides its place.
        const own = n.measured?.width ?? DEFAULT_SIZE.width;
        let at: number | undefined;
        const placed = leftOfParentRef.current;
        if (
          editingId === placed?.id &&
          findAnyNode(docRef.current, editingId)?.pos?.x === placed.x
        ) {
          const parent = findParent(docRef.current, editingId);
          const beside = mapBoxes().find((b) => b.id === parent?.id);
          if (beside?.x === placed.from) at = beside.x - FREE_GAP - own;
        } else if (!docRef.current.meta?.freeform && n.data.tipLeft && !n.data.isRoot) {
          if (editRightRef.current?.id !== editingId)
            editRightRef.current = { id: editingId, right: n.position.x + own };
          at = editRightRef.current.right - own;
        }
        if (at !== undefined && at !== n.position.x) {
          const position = { x: at, y: n.position.y };
          n = { ...n, position };
          movedForEditRef.current = true;
          setNodes((all) => all.map((m) => (m.id === editingId ? { ...m, position } : m)));
        }
        const { x, y, zoom } = getViewport();
        const { width, height: full } = flowStore.getState();
        // The view bar covers the bottom edge, and the minimap, when shown, the corner above it.
        const right = (n.position.x + (n.measured?.width ?? DEFAULT_SIZE.width)) * zoom + x;
        const height = full - (minimapOpen && right > width - 230 ? 210 : 48);
        const bar = 36 * zoom; // the format bar, over the topic
        const shift = (at: number, size: number, room: number, margin = 24): number => {
          const over = at + size + margin - room;
          return Math.max(over > 0 ? -over : 0, margin - at); // its start above all
        };
        const left = n.position.x * zoom + x;
        const top = n.position.y * zoom + y;
        const w = (n.measured?.width ?? DEFAULT_SIZE.width) * zoom;
        const h = (n.measured?.height ?? DEFAULT_SIZE.height) * zoom;
        const wide = Math.max(w, 186 * zoom); // or as far as the format bar goes
        const inside = left >= 0 && top >= bar && left + wide <= width && top + h <= height;
        if (inside || !width || height <= 0) return;
        const dx = left >= 0 && left + wide <= width ? 0 : shift(left, wide, width);
        const dy =
          top >= bar && top + h <= height ? 0 : shift(top, h, height, Math.max(24, bar + 4));
        setViewport(
          { x: x + dx, y: y + dy, zoom },
          // Linear: the default dips the zoom on the way, and the next run would keep it there.
          { duration: reducedMotionRef.current ? 0 : motion.dur.viewport, interpolate: "linear" },
        );
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [
    editingId,
    editingSize,
    getNodes,
    getViewport,
    setViewport,
    flowStore,
    mapBoxes,
    setNodes,
    minimapOpen,
  ]);

  // Move the camera to a topic that isn't drawn yet, or whose place may still change: once it is measured and
  // the layout has settled. Given up after a second, or a later edit would move the camera.
  const jumpRef = useRef<{ id: string; go: () => void; until: number } | null>(null);
  const goWhenSettled = useCallback((id: string, go: () => void) => {
    jumpRef.current = { id, go, until: Date.now() + 1000 };
  }, []);

  // Centre + select a node by id (shared by the imperative handle and the in-map jump links).
  const focusNodeById = useCallback(
    (id: string, zoom = 1) => {
      fitAfterRef.current = null;
      const n = getNodes().find((m) => m.id === id);
      if (!n) {
        if (!findAnyNode(docRef.current, id)) return;
        if (!findAnyNode(viewDoc(docRef.current, drillIdRef.current), id)) {
          onHintRef.current?.(t("canvas.hint.outsideBranch"));
          return;
        }
        if (!isFilteredOut(id)) {
          // In a folded branch: open it, and go there once the topic is drawn and measured.
          clearOtherSelections();
          goWhenSettled(id, () => centre(id, zoom));
          const revealed = revealIdRef.current === id; // about to be drawn: leave the fold as it is
          apply({ doc: revealed ? docRef.current : unfoldTo(docRef.current, id), selectId: id });
          return;
        }
      }
      if (!n || n.hidden) {
        onHintRef.current?.(t("canvas.hint.filteredOut"));
        return;
      }
      clearOtherSelections();
      selectOnly(id);
      fireSelect(id);
      centre(id, zoom);
      if (revealIdRef.current === id) goWhenSettled(id, () => centre(id, zoom));
    },
    [
      getNodes,
      isFilteredOut,
      goWhenSettled,
      centre,
      fireSelect,
      apply,
      selectOnly,
      clearOtherSelections,
    ],
  );

  // Cinematic framing: animate the camera to fit a node's whole SUBTREE (zoom + pan), the building
  // block of the cinematic guided walk — stepping root→child→leaf progressively zooms in, Prezi-style.
  // Uses React Flow's fitView node filter so the zoom level adapts to the branch's on-screen size.
  const frameBranch = useCallback(
    (id: string, opts?: { duration?: number; padding?: number }) => {
      const node = findAnyNode(docRef.current, id);
      if (!node) return;
      fitAfterRef.current = null;
      clearOtherSelections();
      selectOnly(id);
      fireSelect(id);
      const ids = [...subtreeIds(node)].map((nid) => ({ id: nid }));
      const go = () =>
        void fitView({
          nodes: ids,
          duration: reducedMotionRef.current ? 0 : (opts?.duration ?? motion.dur.fit),
          padding: opts?.padding ?? 0.2,
        });
      go();
      if (revealIdRef.current === id) goWhenSettled(id, go);
    },
    [fitView, goWhenSettled, selectOnly, fireSelect, clearOtherSelections],
  );

  // Editing API for the topic nodes. Commits arrive as raw contenteditable HTML; sanitise to a
  // safe inline subset, derive the plain-text fallback, and store both — topicRich is dropped
  // when the text carries no formatting, so plain topics stay tidy.
  const editingApi = useMemo(() => {
    const parse = (html: string) => {
      const clean = sanitizeRich(html);
      return { rich: hasFormatting(clean) ? clean : undefined, plain: richToPlain(clean) };
    };
    const changed = (n: MapNode | null, rich: string | undefined, plain: string) =>
      !!n && (n.topic !== plain || (n.topicRich ?? undefined) !== rich);
    // A link or tag picked while typing is part of naming the topic, for undo. So is taking it off again,
    // however much later.
    const pick = (result: OpResult, id: string): boolean => {
      const done = apply(result, false, false, `name:${id}`);
      if (done && coalesceRef.current) coalesceRef.current.at = Number.POSITIVE_INFINITY;
      return done;
    };
    return {
      editingId,
      seed: editSeed,
      beginEdit: (id: string) => startEdit(id),
      // On-node hover ＋ affordances (#1): add a child/sibling and drop straight into editing it.
      // These never commit the node's own text (no inline-edit in flight), unlike commitAndAdd.
      addChild: (id: string) => apply(addChild(docRef.current, id), true),
      addSibling: (id: string) => apply(newSibling(id), true),
      // Escape passes the live editor buffer (`html`) so we can tell a typed-but-uncommitted new topic
      // from an empty one: an existing node just reverts (no commit), a brand-new node keeps what you
      // typed (commit) or — if still empty — is discarded rather than left as a blank box.
      cancelEdit: (html?: string) => {
        const id = editingRef.current;
        setEditingId(null);
        setEditSeed(null);
        // A slash command already handled this node (and its "/query" buffer); don't discard/revert it.
        if (id && suppressCommitRef.current === id) {
          suppressCommitRef.current = null;
          justAddedRef.current = null;
          return false;
        }
        const wasJustAdded = !!id && id === justAddedRef.current;
        justAddedRef.current = null;
        if (!id || !wasJustAdded) return true; // existing node → plain cancel (its committed text stands)
        const { rich, plain } = parse(html ?? "");
        if (!plain.trim()) {
          discardJustAdded(id);
          return false;
        }
        const n = findAnyNode(docRef.current, id);
        if (changed(n, rich, plain)) apply(named(id, rich, plain), false, false, `name:${id}`);
        leftOfParentRef.current = null;
        tellIfHidden(id);
        return false;
      },
      commitEdit: (id: string, html: string) => {
        setEditingId(null);
        setEditSeed(null);
        // The editor unmounting after a slash command fires this blur with the stale "/query" buffer —
        // ignore it so the command's effect (and the node's real topic) stands.
        if (suppressCommitRef.current === id) {
          suppressCommitRef.current = null;
          justAddedRef.current = null;
          return;
        }
        const { rich, plain } = parse(html);
        // Click-away (blur) that leaves a just-created node empty discards it (same as Escape).
        const wasJustAdded = id === justAddedRef.current;
        justAddedRef.current = null;
        if (wasJustAdded && !plain.trim() && discardJustAdded(id)) return;
        const n = id ? findAnyNode(docRef.current, id) : null;
        if (changed(n, rich, plain)) apply(named(id, rich, plain), false, false, `name:${id}`);
        leftOfParentRef.current = null;
        if (wasJustAdded) tellIfHidden(id);
      },
      saveEdit: (id: string, html: string) => {
        const { rich, plain } = parse(html);
        if (!plain.trim() || !changed(findAnyNode(docRef.current, id), rich, plain)) return;
        const added = addedRef.current;
        const justAdded = added?.after === docRef.current;
        // Still the same new topic: cleared and left empty after this, it goes without a trace as well.
        if (apply(named(id, rich, plain), false, false, `name:${id}`) && added && justAdded)
          added.after = docRef.current;
      },
      commitAndAdd: (id: string, html: string, what: "sibling" | "child") => {
        const { rich, plain } = parse(html);
        if (id === justAddedRef.current && plain.trim()) tellIfHidden(id);
        // A step of its own: a new topic left empty is dropped together with its undo step.
        if (changed(findAnyNode(docRef.current, id), rich, plain))
          apply(named(id, rich, plain), false, false, `name:${id}`);
        apply(what === "child" ? addChild(docRef.current, id) : newSibling(id), true);
      },
      toggleCollapse: (id: string) => apply(toggleCollapse(docRef.current, id), false, true),
      // On-canvas wrap-width grip (10b Layer 2): merge a maxWidth onto the node's style. An entire drag is
      // ONE undo step, however long it takes; key presses are one when they come quickly (S4).
      setWrapWidth: (id: string, maxWidth: string, began?: number) => {
        const key = `wrap:${id}:${began ?? ""}`;
        apply(mergeStyle(docRef.current, id, { maxWidth }), false, false, key);
        const chain = coalesceRef.current;
        if (began && chain?.key === key) chain.at = Number.POSITIVE_INFINITY;
      },
      // Follow a node's hyperlink: jump within the map (#node=), open another map (#map=), or
      // open an external URL in a new tab. Dangerous schemes are refused (the app-wide XSS guard).
      openLink: (url: string) => {
        const link = classifyLink(url);
        if (link.kind === "node") focusNodeById(link.id);
        else if (link.kind === "map") onMapLinkRef.current?.(link.id, link.nodeId);
        else if (!isDangerousUrl(link.url)) window.open(link.url, "_blank", "noopener,noreferrer");
      },
      // Click the on-canvas pie to step a leaf task's completion (0→25→50→75→100→0). A rapid spree on
      // the same node coalesces into one undo (S4) via the progress:id key.
      cycleProgress: (id: string) => {
        const n = findAnyNode(docRef.current, id);
        if (n)
          apply(
            setProgress(docRef.current, id, nextProgressLevel(n.task?.progress ?? 0)),
            false,
            false,
            `progress:${id}`,
          );
      },
      cycleTask: (id: string) => {
        const n = findAnyNode(docRef.current, id);
        if (n)
          apply(
            setProgress(docRef.current, id, cycleTaskProgress(n.task?.progress)),
            false,
            false,
            `progress:${id}`,
          );
      },
      // Click the on-canvas priority chip to step priority: none → High → Med → Low → none.
      cyclePriority: (id: string) => {
        const n = findAnyNode(docRef.current, id);
        if (n)
          apply(
            setPriority(docRef.current, id, cyclePriority(nodePriority(n))),
            false,
            false,
            `priority:${id}`,
          );
      },
      // Click the node's 📝 indicator → select it and ask the app to open the Notes tab.
      openNote: (id: string) => {
        selectOnly(id);
        clearOtherSelections();
        fireSelect(id);
        onOpenNoteRef.current?.();
      },
      // Drop a marker dragged from the palette onto a node — toggles it on that topic.
      dropMarker: (id: string, marker: string) => apply(toggleIcon(docRef.current, id, marker)),
      // Slash `/` command menu: the "/query" lives only in the uncommitted editor buffer, so leave edit
      // mode WITHOUT committing (the node keeps its real committed topic — empty for a fresh node) and
      // suppress the unmount blur, then apply the picked command's effect in one undo step. Add-commands
      // re-enter edit on the new node (apply select=true); the rest just stamp the attribute.
      runSlashCommand: (id: string, commandId: string) => {
        const d = docRef.current;
        suppressCommitRef.current = id;
        setEditingId(null);
        setEditSeed(null);
        justAddedRef.current = null;
        switch (commandId) {
          case "child":
            apply(addChild(d, id), true);
            return;
          case "sibling":
            apply(newSibling(id), true);
            return;
          case "todo":
            apply(setProgress(d, id, 0));
            return;
          case "done":
            apply(setProgress(d, id, 100));
            return;
          case "due-today":
            apply(setDue(d, id, todayISO()));
            return;
          case "priority-high":
            apply(setPriority(d, id, PRIORITY_LEVELS[0]));
            return;
          case "boundary":
            apply(groupBranch(d, id));
            return;
          case "marker-star":
            apply(toggleIcon(d, id, "⭐"));
            return;
          case "note":
            // No doc mutation — just select the node and open the inspector's Notes tab.
            selectOnly(id);
            clearOtherSelections();
            fireSelect(id);
            onOpenNoteRef.current?.();
            return;
          default:
            break; // unknown id: nothing to do (the "/query" buffer is discarded on unmount)
        }
      },
      // `[[`/`@` link autocomplete: every named topic in this map (tree + floating), minus the one being
      // edited (no self-link). The picker inserts the label into the text + attaches the link.
      linkCandidates: (excludeId: string) => {
        const out: LinkCandidate[] = [];
        const walk = (n: MapNode) => {
          if (n.id !== excludeId && n.topic.trim())
            out.push({ id: n.id, label: n.topic, link: `#node=${n.id}`, kind: "node" });
          for (const c of n.children) walk(c);
        };
        walk(docRef.current.root);
        for (const f of docRef.current.floatingTopics ?? []) walk(f);
        return out;
      },
      // Attach an autocompleted link: the first link becomes the visible primary hyperlink (canvas 🔗),
      // any further ones its additional hyperlinks. Edit stays open — the user keeps typing the topic.
      addNodeLink: (id: string, link: string) => {
        const n = findAnyNode(docRef.current, id);
        if (n?.hyperlink === link || n?.hyperlinks?.includes(link)) return false;
        return pick(
          n?.hyperlink
            ? addHyperlink(docRef.current, id, link)
            : setHyperlink(docRef.current, id, link),
          id,
        );
      },
      dropPicked: (id: string, { link, tag }: { link?: string; tag?: string }) => {
        const n = findAnyNode(docRef.current, id);
        if (!n) return;
        const doc = docRef.current;
        apply(
          tag !== undefined
            ? setTags(doc, id, n.tags?.filter((x) => x !== tag) ?? [])
            : n.hyperlink === link
              ? setHyperlink(doc, id, "")
              : removeHyperlink(doc, id, n.hyperlinks?.indexOf(link ?? "") ?? -1),
          false,
          false,
          `name:${id}`,
        );
        // With nothing else changed there is nothing left to undo on the map either.
        const { past, future } = historyRef.current;
        const before = past.at(-1);
        if (!before || !sameContent(before.doc, docRef.current)) return;
        historyRef.current = { past: past.slice(0, -1), future };
        coalesceRef.current = null;
        reportHistory();
      },
      // Inline #tag accelerator: every tag used anywhere in the map (deduped), for the suggestion list.
      tagCandidates: () => {
        const seen = new Set<string>();
        const walk = (n: MapNode) => {
          for (const t of n.tags ?? []) seen.add(t);
          for (const c of n.children) walk(c);
        };
        walk(docRef.current.root);
        for (const f of docRef.current.floatingTopics ?? []) walk(f);
        return [...seen];
      },
      // Commit an inline-picked tag: add it to the node's tags (setTags dedupes). Edit stays open.
      addNodeTag: (id: string, tag: string) => {
        const t = tag.trim();
        if (!t) return false;
        const n = findAnyNode(docRef.current, id);
        const tags = n?.tags ?? [];
        if (tags.some((x) => x.toLowerCase() === t.toLowerCase())) return false; // already tagged
        return pick(setTags(docRef.current, id, [...tags, t]), id);
      },
      // Native browser spell-check on the topic editors (view setting; off by default).
      spellcheck,
    };
  }, [
    named,
    tellIfHidden,
    newSibling,
    clearOtherSelections,
    editingId,
    editSeed,
    startEdit,
    apply,
    focusNodeById,
    selectOnly,
    fireSelect,
    spellcheck,
    discardJustAdded,
    reportHistory,
  ]);

  // Inline relationship-label editing (double-click a cross-link). Mirrors the topic editing context.
  const linkEditApi = useMemo(
    () => ({
      editingId: editingLinkId,
      commit: (id: string, label: string) => {
        apply(setLinkLabel(docRef.current, id, label.trim()));
        setEditingLinkId(null);
      },
      cancel: () => setEditingLinkId(null),
      // The on-canvas midpoint reshape handle (#1): set this relationship's perpendicular bow.
      setCurve: (id: string, curve: number) => apply(setLinkStyle(docRef.current, id, { curve })),
      readOnly,
    }),
    [editingLinkId, apply, readOnly],
  );

  // Flatten every node's callouts for the overlay, from the live doc (so freshly-added ones show).
  const calloutItems = useMemo<CalloutAnchor[]>(() => {
    const out: CalloutAnchor[] = [];
    const walk = (m: MapNode) => {
      for (const c of m.callouts ?? []) out.push({ nodeId: m.id, callout: c });
      for (const ch of m.children) walk(ch);
    };
    walk(renderDoc.root);
    for (const f of renderDoc.floatingTopics ?? []) walk(f);
    return out;
  }, [renderDoc]);

  // Brace-map fork connectors; positions resolve in the overlay.
  const braces = useMemo<BraceGroup[]>(
    () => computeBraces(renderDoc, renderDoc.meta?.freeform ? "freeform" : direction),
    [direction, renderDoc],
  );

  // Stable array refs for the boundary + summary overlays: the raw `?? []` fallback would mint a new
  // empty array on every render and defeat those components' React.memo. When the doc actually has
  // boundaries/summaries the ref is already stable (same doc → same array), so this only pins the
  // empty-case identity. The overlays are memoised, so a stable ref lets them skip unrelated renders.
  const boundaries = renderDoc.boundaries ?? EMPTY_BOUNDARIES;
  const summaries = renderDoc.summaries ?? EMPTY_SUMMARIES;

  // Empty-state coachmark (#1): when the map is just the bare root (≤1 topic), anchor a one-time
  // hint under it teaching the core add/rename gestures. Hidden once anything is added or edited.
  const showCoach =
    renderDoc.root.children.length === 0 &&
    !(renderDoc.floatingTopics?.length ?? 0) &&
    editingId === null &&
    !coachDismissed;

  // Stable overlay callbacks (deps: the stable `apply`) so the memoised Summaries/Callouts aren't
  // re-rendered by a fresh inline closure every render. Each reads docRef.current for live state.
  // Summary labels edit IN PLACE on the canvas (Summaries owns the input; this just commits) — an
  // empty committed label removes the summary, same semantics as the old prompt.
  const handleCommitSummaryLabel = useCallback(
    (sid: string, next: string) => {
      apply(
        next.trim()
          ? setSummaryLabel(docRef.current, sid, next)
          : deleteSummary(docRef.current, sid),
      );
    },
    [apply],
  );
  const handleCommitCallout = useCallback(
    (nid: string, cid: string, text: string) =>
      apply(setCalloutText(docRef.current, nid, cid, text)),
    [apply],
  );
  const handleDeleteCallout = useCallback(
    (nid: string, cid: string) => apply(deleteCallout(docRef.current, nid, cid)),
    [apply],
  );

  // Keep node selection flags in sync with the selection set (no re-layout). Drives the highlight
  // for app-side selection changes (click, keyboard, focus); React Flow's own marquee/Ctrl-click
  // round-trips through onSelectionChange, which the equality guard there keeps from looping.
  useEffect(() => {
    setNodes((nds) =>
      nds.map((n) =>
        n.selected === selectedIds.has(n.id) ? n : { ...n, selected: selectedIds.has(n.id) },
      ),
    );
  }, [selectedIds, setNodes]);

  // Mirror the selected relationship into the edges' `selected` flag (drives the halo), the same way
  // the node effect above does — so app-side edge selection + the live RF click stay in lockstep.
  useEffect(() => {
    setEdges((eds) =>
      eds.map((e) =>
        e.selected === (e.id === selectedEdgeId) ? e : { ...e, selected: e.id === selectedEdgeId },
      ),
    );
  }, [selectedEdgeId, setEdges]);

  // Prune a dangling edge selection: if the selected link is gone (deleted, or pruned with a node, or
  // an undo/redo restored a doc without it), clear it so the inspector doesn't show a stale edge.
  useEffect(() => {
    if (selectedEdgeId && !(renderDoc.links ?? []).some((l) => l.id === selectedEdgeId)) {
      setSelectedEdgeId(null);
      onSelectEdgeRef.current?.(null);
    }
  }, [renderDoc, selectedEdgeId]);

  // Prune a dangling overlay selection: if the selected boundary/summary/callout is gone (deleted, a
  // node pruned its callout, or undo/redo restored a doc without it), clear it.
  useEffect(() => {
    const sel = selectedOverlay;
    if (!sel) return;
    const gone =
      sel.kind === "boundary"
        ? !(renderDoc.boundaries ?? []).some((b) => b.id === sel.id)
        : sel.kind === "summary"
          ? !(renderDoc.summaries ?? []).some((s) => s.id === sel.id)
          : !findAnyNode(renderDoc, sel.nodeId ?? "")?.callouts?.some((c) => c.id === sel.id);
    if (gone) {
      setSelectedOverlay(null);
      onSelectOverlayRef.current?.(null);
    }
  }, [renderDoc, selectedOverlay]);

  // The same once nothing of it is drawn, in a folded branch or behind the filter: Delete must not take what
  // can't be seen.
  useEffect(() => {
    if (!selectedEdgeId && !selectedOverlay) return;
    const drawn = new Set(nodes.flatMap((n) => (n.hidden ? [] : [n.id])));
    const link = renderDoc.links?.find((l) => l.id === selectedEdgeId);
    if (link && !(drawn.has(link.from) && drawn.has(link.to))) clearEdgeSelection();
    if (!selectedOverlay) return;
    const { kind, id, nodeId } = selectedOverlay;
    const groups = kind === "boundary" ? renderDoc.boundaries : renderDoc.summaries;
    const around = nodeId ? [nodeId] : groups?.find((g) => g.id === id)?.nodeIds;
    if (around && !around.some((m) => drawn.has(m))) clearOverlaySelection();
  }, [
    nodes,
    renderDoc,
    selectedEdgeId,
    selectedOverlay,
    clearEdgeSelection,
    clearOverlaySelection,
  ]);

  // Dismiss the empty-map coachmark permanently once the user enters edit mode by any path
  // (double-click, F2, type-to-edit, or the ＋ affordance) — it never nags again this session.
  useEffect(() => {
    if (editingId) setCoachDismissed(true);
  }, [editingId]);

  // Report the selection count up (the inspector switches to bulk mode when >1).
  const onSelectionCountRef = useLatestRef(onSelectionCount);
  useEffect(() => {
    onSelectionCountRef.current?.(selectedIds.size);
  }, [selectedIds]);

  // Report a per-field "mixed" summary of the selection, so the inspector can blank-out + label a
  // task field the selected topics disagree on (instead of showing the anchor's value). Keyed on the
  // live doc too, so a bulk edit re-fires and collapses "Mixed" → the just-applied uniform value.
  const onSelectionFieldsRef = useLatestRef(onSelectionFields);
  useEffect(() => {
    const drawn = new Map((getNodes() as TopicNodeT[]).map((n) => [n.id, n.data.condStyle]));
    onSelectionFieldsRef.current?.(selectionFields(renderDoc, selectedIds, (id) => drawn.get(id)));
  }, [selectedIds, renderDoc, getNodes]);

  // Markers/tags-on-all-vs-some summary for tri-state bulk chips. Keyed on the live doc too, so a
  // bulk toggle re-fires and a value flips between "all" and "some" as topics gain/lose it.
  const onSelectionMarkerTagsRef = useLatestRef(onSelectionMarkerTags);
  useEffect(() => {
    onSelectionMarkerTagsRef.current?.({
      markers: selectionMarkers(renderDoc, selectedIds),
      tags: selectionTags(renderDoc, selectedIds),
    });
  }, [selectedIds, renderDoc]);

  // Rules on overdue topics give another look the next day.
  const today = useToday();
  const drawnOn = useRef(today);
  useEffect(() => {
    if (drawnOn.current === today) return;
    drawnOn.current = today;
    sync(docRef.current);
  }, [today, sync]);

  // Re-layout on a live layout-kind change (initial mount is already laid out).
  const firstRun = useRef(true);
  // The layout on screen, for what is drawn around the topics.
  const kind = renderDoc.meta?.freeform ? "freeform" : direction;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `direction` is the trigger; sync reads directionRef.
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    sync(docRef.current);
    fitAfterRef.current = nodes;
  }, [direction, sync]);

  // Re-project + re-layout when auto-numbering is toggled (number prefixes change node widths), and when
  // another theme brings other branch colours. (By value: a custom theme's list can be a new one each time.)
  const branchColors = palette.join();
  const firstLookRun = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `numbered` and `branchColors` are the triggers; sync reads their refs.
  useEffect(() => {
    if (firstLookRun.current) {
      firstLookRun.current = false;
      return;
    }
    sync(docRef.current);
  }, [numbered, branchColors, sync]);

  // Apply the read-only Power Filter by toggling node/edge opacity in place — no re-layout, since
  // dimming doesn't change sizes. Lit = matches + their ancestors (computed in App); null = off.
  // The "hide" mode instead removes non-lit nodes/edges (React Flow `hidden`); that interacts with the
  // brace-map's own hidden ribbons, so it can't be done in place — a full rebuild gets it right. We
  // also rebuild on the frame hide turns OFF (wasHideRef) so stale `hidden` flags clear cleanly.
  const wasHideRef = useRef(false);
  // A topic that the filter hides is no longer selected: Delete must not take what can't be seen.
  const dropHiddenSelection = useCallback(() => {
    const lit = hideUnmatchedRef.current ? litIdsRef.current : null;
    const cur = selectedIdsRef.current;
    const ids = new Set([...cur].filter((id) => !lit || lit.has(id) || id === editingRef.current));
    if (ids.size === cur.size) return;
    const was = selectedRef.current;
    const anchor = was && ids.has(was) ? was : ([...ids].at(-1) ?? null);
    selectedIdsRef.current = ids;
    selectedRef.current = anchor;
    setSelectedIds(ids);
    setSelectedId(anchor);
    fireSelect(anchor);
  }, [fireSelect]);
  useEffect(() => {
    if (hideUnmatched || wasHideRef.current) {
      wasHideRef.current = hideUnmatched;
      dropHiddenSelection();
      sync(docRef.current);
      return;
    }
    setNodes((ns) =>
      ns.map((n) => {
        const dimmed = litIds ? !litIds.has(n.id) : false;
        const matched = highlightIds ? highlightIds.has(n.id) : false;
        return Boolean(n.data.dimmed) === dimmed && Boolean(n.data.matched) === matched
          ? n
          : { ...n, data: { ...n.data, dimmed, matched } };
      }),
    );
    setEdges((es) =>
      es.map((e) => {
        const dimmed = litIds ? !(litIds.has(e.source) && litIds.has(e.target)) : false;
        return Boolean(e.data?.dimmed) === dimmed
          ? e
          : { ...e, data: { ...(e.data as EdgeData), dimmed } };
      }),
    );
  }, [litIds, highlightIds, hideUnmatched, sync, setNodes, setEdges, dropHiddenSelection]);

  // Reflect the live drag-to-reparent target as a node-data flag so TopicNode rings it (#11). Only
  // the target's `data` changes (the equality guard skips the rest); cleared when the drag ends.
  useEffect(() => {
    setNodes((ns) =>
      ns.map((n) => {
        const isTarget = n.id === dropTargetId;
        return Boolean(n.data.dropTarget) === isTarget
          ? n
          : { ...n, data: { ...n.data, dropTarget: isTarget } };
      }),
    );
  }, [dropTargetId, setNodes]);

  // One-time refine once React Flow has measured the nodes (better sizing than estimates).
  const refined = useRef(false);
  useEffect(() => {
    if (!initialized || refined.current) return;
    refined.current = true;
    sync(docRef.current);
    if (fitAfterRef.current === undefined) fitAfterRef.current = nodes;
  }, [initialized, nodes, sync]);

  // A topic's size is known only once it is drawn: a picture dropped on it, or an unfolded branch, was
  // laid out from a guess. Lay out again when the real size differs, or it would cover its neighbours.
  // Free layout places topics by hand.
  const wasEditing = useRef(false);
  const [editSettled, setEditSettled] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `editSettled` only asks for another look.
  useEffect(() => {
    if (editingId) {
      wasEditing.current = true;
      if (openingRef.current) fitAfterRef.current = null; // a map opened to name its topic: stay there
    }
    if (!refined.current || editingId || layoutRaf.current != null) return;
    const arrive = () => {
      const measured = nodes.every((n) => n.hidden || n.measured?.width);
      if (fitAfterRef.current && fitAfterRef.current !== nodes && measured) {
        requestAnimationFrame(() => {
          if (!fitAfterRef.current) return; // went to a topic instead
          fitAfterRef.current = null;
          fitMap(openingRef.current ? 0 : undefined);
          openingRef.current = false;
        });
      }
      const jump = jumpRef.current;
      if (!jump || !nodes.find((n) => n.id === jump.id)?.measured?.width) return;
      jumpRef.current = null;
      if (Date.now() < jump.until) jump.go();
    };
    if (docRef.current.meta?.freeform) return arrive();
    if (nodes.some((n) => n.dragging)) return;
    if (wasEditing.current) {
      // The size on record is still the editor's: look again once the topic itself has been drawn.
      wasEditing.current = false;
      let raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(() => setEditSettled((n) => n + 1));
      });
      return () => cancelAnimationFrame(raf);
    }
    const stale =
      movedForEditRef.current ||
      nodes.some((n) => {
        const { width, height } = n.measured ?? {};
        if (!width || !height) return false;
        const used = laidOutRef.current.get(n.id);
        if (!used?.width || !used.height) return true;
        return Math.abs(used.width - width) > 1 || Math.abs(used.height - height) > 1;
      });
    movedForEditRef.current = false;
    if (stale) sync(docRef.current, undefined, true);
    else arrive();
  }, [nodes, editingId, editSettled, sync]);

  // Delete a node and its branch immediately — no blocking "Are you sure?" modal (#9). The delete is
  // a normal undoable edit, and App turns the onDelete report into a "… deleted — Undo" toast wired
  // to undo(), so it's always reversible. Shared by the keyboard Delete, the context menu, and the
  // on-node popover. A no-op (deleting the root / a missing node) reports nothing.
  // It leaves the next topic selected, or the nearest one above that isn't filtered out: another Delete
  // must not take something the user can't see.
  const hiddenIds = useCallback(
    () => new Set(getNodes().flatMap((n) => (n.hidden ? [n.id] : []))),
    [getNodes],
  );
  const selectShown = useCallback(
    <R extends OpResult>(r: R): R => {
      const hidden = hiddenIds();
      if (!r.selectId || !hidden.has(r.selectId)) return r;
      const above = nodePath(r.doc, r.selectId)?.ancestors.reverse() ?? [];
      return { ...r, selectId: above.find((n) => !hidden.has(n.id))?.id ?? null };
    },
    [hiddenIds],
  );
  const deleteNodeWithUndo = useCallback(
    (id: string) => {
      const node = findAnyNode(docRef.current, id);
      const doc = docRef.current;
      const r = selectShown(deleteNode(doc, id));
      if (r.doc === doc) {
        // No-op: the central topic can't be deleted. Tell the user why nothing happened (a missing
        // node — already gone — is silent; only the root case reaches here with a live node).
        if (node && id === docRef.current.root.id)
          onHintRef.current?.(t("canvas.hint.rootUndeletable"));
        return;
      }
      if (!apply(r)) return;
      onDeleteRef.current?.(
        `“${node?.topic?.trim() || "topic"}”`,
        node ? countDescendants(node) : 0,
      );
    },
    [apply, selectShown],
  );

  // Delete the WHOLE selection (every selected node's branch) as one undoable edit — the Delete key
  // and the inspector's Delete both route here. A single selection keeps the original per-topic
  // "… deleted — Undo" wording; a multi-select reports "N topics". Returns false if nothing's selected.
  const deleteSelectionWithUndo = useCallback((): boolean => {
    const ids = [...selectedIdsRef.current];
    const list = ids.length > 0 ? ids : selectedRef.current ? [selectedRef.current] : [];
    if (list.length === 0) return false;
    if (list.length === 1) {
      deleteNodeWithUndo(list[0]);
      return true;
    }
    const doc = docRef.current;
    const r = selectShown(deleteNodes(doc, list));
    if (r.doc === doc) {
      // Every selected id was the root / already gone (e.g. only the central topic was selected).
      if (list.includes(docRef.current.root.id))
        onHintRef.current?.(t("canvas.hint.rootUndeletable"));
      return true;
    }
    if (!apply(r)) return true;
    const gone = countTopics(doc) - countTopics(r.doc);
    onDeleteRef.current?.(`${r.removed} topic${r.removed === 1 ? "" : "s"}`, gone - r.removed);
    return true;
  }, [apply, deleteNodeWithUndo, selectShown]);

  // Keyboard tree-building (when a node is selected and we're not inline-editing or in a field). The
  // pure key→intent mapping lives in flow/keyIntent.ts; here we only wire the listener + dispatch.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!canvasOwnsKey(e)) return;
      // Fit-to-view shortcuts: Shift+1 = fit all, Shift+2 = fit the current selection. Keyed on e.code
      // (Digit1/Digit2) so they're keyboard-layout robust — e.key would be "!"/"@" with Shift held, and
      // would otherwise fall through to type-to-edit. Skipped while inline-editing or focused in a field.
      // With Ctrl/⌘ held they set the priority instead (keyIntent).
      if (
        e.shiftKey &&
        !(e.ctrlKey || e.metaKey || e.altKey) &&
        (e.code === "Digit1" || e.code === "Digit2") &&
        !editingRef.current
      ) {
        const tgt = e.target as HTMLElement | null;
        const inField =
          !!tgt?.isContentEditable ||
          (tgt?.tagName ? /^(INPUT|TEXTAREA|SELECT)$/.test(tgt.tagName) : false);
        if (!inField) {
          e.preventDefault();
          if (e.code === "Digit1") fitMap();
          else {
            const ids = [...selectedIdsRef.current];
            fitView({
              duration: reducedMotionRef.current ? 0 : motion.dur.fit,
              maxZoom: 1.5,
              nodes: ids.length ? ids.map((id) => ({ id })) : undefined,
            });
          }
          return;
        }
      }
      const intent = keyIntent(
        {
          key: e.key,
          code: e.code,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          target: e.target as HTMLElement | null,
        },
        {
          editing: !!editingRef.current,
          // First-run: on an empty map (bare root, nothing selected) fall back to the root, so the
          // coachmark's advertised Tab / Enter / type-to-edit keys act on it instead of no-op'ing on
          // a null selection. Doesn't touch the mount render (the fresh-map Map panel is unchanged).
          selectedId:
            selectedRef.current ??
            (docRef.current.root.children.length === 0 &&
            !(docRef.current.floatingTopics?.length ?? 0)
              ? docRef.current.root.id
              : null),
          linking: !!linkingFromRef.current,
          freeform: !!docRef.current.meta?.freeform,
          pwa: isStandalonePwa(),
        },
      );
      if (!intent) return;
      // View mode: honour only reading / navigating keys; say why an editing key did nothing.
      if (readOnlyRef.current && !isViewIntent(intent.kind)) {
        onReadOnlyRef.current?.();
        return;
      }
      // Text selected on the page (in a panel, say) is what Ctrl/⌘+C means then: leave it to the browser.
      if (intent.kind === "copyBranch" && window.getSelection()?.isCollapsed === false) return;
      // Every intent but the two clears consumes the key.
      if (intent.kind !== "clearLinking" && intent.kind !== "clearDropTarget") e.preventDefault();
      switch (intent.kind) {
        case "clearLinking":
          stopLinking();
          break;
        case "startLinking":
          setLinkingFrom(intent.id);
          onHintRef.current?.(t("canvas.hint.linkingKeyboard"));
          break;
        case "completeLink": {
          const from = linkingFromRef.current;
          stopLinking();
          if (from && from !== intent.id) relate(from, intent.id);
          break;
        }
        case "nudge": {
          // Keyboard reposition in freeform (WCAG 2.5.7). Base off the node's stored pos, or its live
          // on-screen position if it's never been dragged; locked nodes don't move.
          const ids = selectedIdsRef.current.size > 0 ? [...selectedIdsRef.current] : [intent.id];
          const STEP = 10;
          const dx = intent.dir === "left" ? -STEP : intent.dir === "right" ? STEP : 0;
          const dy = intent.dir === "up" ? -STEP : intent.dir === "down" ? STEP : 0;
          const drawn = new Map(getNodes().map((n) => [n.id, n.position]));
          const to = ids.flatMap((id) => {
            const n = findAnyNode(docRef.current, id);
            const at = n?.pos ?? drawn.get(id);
            return n && !n.locked && at ? [{ id, x: at.x + dx, y: at.y + dy }] : [];
          });
          // A held key is one step to undo.
          if (to.length > 0)
            applyPlaced(ids, (doc) => setNodePositions(doc, to), `nudge:${ids.join()}`);
          break;
        }
        case "setPriority":
          apply(
            applyAcrossIds(
              docRef.current,
              selectedIdsRef.current.size > 0 ? selectedIdsRef.current : [intent.id],
              (doc, id) => setPriority(doc, id, intent.level),
            ),
          );
          break;
        case "zoomIn":
          zoomBy(1.2);
          break;
        case "zoomOut":
          zoomBy(1 / 1.2);
          break;
        case "zoomReset":
          void zoomTo(1, { duration: reducedMotionRef.current ? 0 : motion.dur.viewport });
          break;
        case "clearDropTarget":
          setDropTargetId(null); // clear a stray drag-reparent indicator
          break;
        case "undo":
          undoAction();
          break;
        case "redo":
          redoAction();
          break;
        case "addChild":
          apply(addChild(docRef.current, intent.id), true);
          break;
        case "addSibling":
          apply(newSibling(intent.id), true);
          break;
        // Indent / outdent apply to the WHOLE selection (one undo step) when several are selected —
        // not just the anchor — so multi-select restructuring matches multi-select Delete.
        case "outdent": {
          const ids = selectedIdsRef.current;
          if (ids.size > 1) applyInView(outdentSelection(docRef.current, ids), [...ids]);
          else applyInView(outdent(docRef.current, intent.id));
          break;
        }
        case "indent": {
          const top = drilledRoot();
          const all = selectedIdsRef.current;
          const ids = (all.size > 1 ? [...all] : [intent.id]).filter((id) => id !== top);
          // It would go under a topic that isn't shown.
          if (ids.length === 0) onHintRef.current?.(t("canvas.hint.topOfBranch"));
          else if (ids.length > 1) apply(indentSelection(docRef.current, ids));
          else apply(indent(docRef.current, ids[0]));
          break;
        }
        case "moveUp":
          apply(moveSibling(docRef.current, intent.id, "up", passable(intent.id)));
          break;
        case "moveDown":
          apply(moveSibling(docRef.current, intent.id, "down", passable(intent.id)));
          break;
        case "delete":
          deleteSelectionWithUndo();
          break;
        case "openNote":
          editingApi.openNote(intent.id);
          break;
        case "rename":
          startEdit(intent.id);
          break;
        case "typeEdit":
          startEdit(intent.id, intent.seed);
          break;
        case "selectDir": {
          const hidden = hiddenIds();
          const next = nextSelectionId(
            viewDoc(docRef.current, drillIdRef.current),
            intent.id,
            intent.dir,
            (id) => !hidden.has(id),
          );
          if (next) focusNodeById(next, getViewport().zoom); // moving about keeps the zoom
          break;
        }
        case "copyBranch": {
          // Multi-select copies every selected branch (minus any nested inside another); a single
          // selection copies just the anchor. Both land in the cross-map clipboard for paste.
          const sel = selectedIdsRef.current;
          const ids = sel.size > 1 ? maximalBranchIds(docRef.current, [...sel]) : [intent.id];
          const nodes = ids
            .map((id) => findAnyNode(docRef.current, id))
            .filter((n): n is MapNode => Boolean(n))
            .map((n) => structuredClone(n));
          if (nodes.length === 0) break;
          setBranches(nodes);
          // One plural message, not a hand-written `=== 1` ternary: English needs two forms here but
          // Slavic languages need four, and `Intl.PluralRules` picks the arm from `n`.
          onHintRef.current?.(t("canvas.hint.branchCopied", { n: nodes.length }));
          break;
        }
        case "duplicateBranch": {
          const sel = selectedIdsRef.current;
          const ids = (
            sel.size > 1 ? maximalBranchIds(docRef.current, [...sel]) : [intent.id]
          ).filter((id) => id !== docRef.current.root.id && findAnyNode(docRef.current, id));
          if (ids.length === 0) {
            onHintRef.current?.(t("canvas.hint.selectToDuplicate"));
            break;
          }
          // Paste a clone under the same parent → a sibling (or floating if the node has no parent).
          const duplicate = (doc: MindMapDoc, id: string): OpResult =>
            pasteBranch(doc, findParent(doc, id)?.id ?? null, findAnyNode(doc, id) as MapNode);
          const r =
            ids.length > 1
              ? applyAcrossIds(docRef.current, ids, duplicate)
              : duplicate(docRef.current, ids[0]);
          if (!applyInView(r)) break;
          onHintRef.current?.(t("canvas.hint.branchDuplicated", { n: ids.length }));
          break;
        }
        case "pasteBranch": {
          const clips = getBranches();
          if (clips.length === 0) {
            onHintRef.current?.(t("canvas.hint.nothingToPaste"));
            break;
          }
          // Graft all copied branches under the selection in one undo step (addSubtree re-ids them).
          apply(placePasted(addSubtree(docRef.current, intent.id, clips), intent.id, clips));
          onHintRef.current?.(t("canvas.hint.branchPasted", { n: clips.length }));
          break;
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [
    passable,
    placePasted,
    applyPlaced,
    applyInView,
    drilledRoot,
    relate,
    hiddenIds,
    newSibling,
    apply,
    undoAction,
    redoAction,
    deleteSelectionWithUndo,
    startEdit,
    focusNodeById,
    editingApi,
    fitView,
    fitMap,
    getNodes,
    zoomBy,
    getViewport,
    zoomTo,
    stopLinking,
  ]);

  // (The context menu's own outside-pointerdown + Escape close lives in the ContextMenu primitive.)

  // Space-bar pan (A1): hold Space → "pan from anywhere" (see the spacePan state). Guarded against the
  // inline topic editor / any text field so a typed space still types; preventDefault on keydown stops
  // the page from scrolling. A window blur resets the flag so the mode can't get stuck held.
  useEffect(() => {
    const inField = () => {
      const el = document.activeElement as HTMLElement | null;
      return (
        !!editingRef.current ||
        !!el?.isContentEditable ||
        (!!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
      );
    };
    const onDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" && e.key !== " ") return;
      if (e.repeat || inField() || !canvasOwnsKey(e)) return;
      // A focused button or link needs its Space.
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('button, a[href], summary, [role="button"], [role="option"]')) return;
      e.preventDefault();
      setSpacePan(true);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.key === " ") setSpacePan(false);
    };
    const reset = () => setSpacePan(false);
    document.addEventListener("keydown", onDown);
    document.addEventListener("keyup", onUp);
    window.addEventListener("blur", reset);
    return () => {
      document.removeEventListener("keydown", onDown);
      document.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", reset);
    };
  }, []);

  const withSelected = useCallback((fn: (id: string) => unknown): boolean => {
    const id = selectedRef.current;
    return !!id && fn(id) !== false;
  }, []);

  // Fold a pure op over every selected node and commit the result as ONE undo step. Used by the
  // value-setting bulk edits (style / progress / dates / priority) — for a single selection this is
  // identical to the old single-node path (the set is {anchor}). Per-item edits (note / image /
  // hyperlink / attachments / tags / markers) stay on `withSelected` (the anchor only).
  const withSelectedAll = useCallback(
    (op: (doc: MindMapDoc, id: string) => OpResult, coalesceKey?: string): boolean => {
      const ids = [...selectedIdsRef.current];
      if (ids.length === 0) return false;
      const { doc } = applyAcrossIds(docRef.current, ids, op);
      const key = coalesceKey && `${coalesceKey}:${ids.join()}`;
      return doc === docRef.current || apply({ doc }, false, false, key);
    },
    [apply],
  );

  // Measured on-canvas node sizes (id → w/h), for align/distribute (centre + right/bottom need widths).
  const measuredSizes = useCallback((): NodeSizes => {
    const out: NodeSizes = {};
    for (const n of getNodes())
      out[n.id] = { w: n.measured?.width ?? 0, h: n.measured?.height ?? 0, ...n.position };
    return out;
  }, [getNodes]);

  // Apply a pure cross-link op to the selected relationship edge (the edge-inspector path); false if
  // no edge is selected. Mirrors withSelected for nodes.
  const withSelectedLink = useCallback(
    (op: (doc: MindMapDoc, id: string) => OpResult, coalesceKey?: string): boolean => {
      const id = selectedEdgeIdRef.current;
      if (id === null) return false;
      return apply(op(docRef.current, id), false, false, coalesceKey && `${coalesceKey}:${id}`);
    },
    [apply],
  );

  // Apply a pure op to the selected overlay (the op picks the right transform by kind); false if none.
  const withSelectedOverlay = useCallback(
    (op: (sel: SelectedOverlay) => OpResult, coalesceKey?: string): boolean => {
      const sel = selectedOverlayRef.current;
      return !!sel && apply(op(sel), false, false, coalesceKey && `${coalesceKey}:${sel.id}`);
    },
    [apply],
  );

  // Delete the selected overlay (boundary / summary / callout). Shared by the imperative handle and the
  // keyboard listener below — pressing Delete with an overlay selected used to be a silent no-op.
  const deleteSelectedOverlay = useCallback((): boolean => {
    const ok = withSelectedOverlay((sel) => OVERLAY_OPS[sel.kind].del(docRef.current, sel));
    if (ok) clearOverlaySelection();
    return ok;
  }, [withSelectedOverlay, clearOverlaySelection]);

  const deleteSelectedLink = useCallback((): boolean => {
    const ok = withSelectedLink((doc, id) => deleteLink(doc, id));
    if (ok) {
      setSelectedEdgeId(null);
      onSelectEdgeRef.current?.(null);
    }
    return ok;
  }, [withSelectedLink]);

  const deleteSelectedShape = useCallback((): void => {
    const id = selectedShapeIdRef.current;
    if (id && apply(deleteShape(docRef.current, id))) setSelectedShapeId(null);
  }, [apply]);

  // Keyboard delete for what isn't a topic. keyIntent only fires for node selections (and node selection
  // is cleared while anything else is selected), so the others need their own Delete listener.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      const remove = selectedOverlayRef.current
        ? deleteSelectedOverlay
        : selectedEdgeIdRef.current
          ? deleteSelectedLink
          : selectedShapeIdRef.current
            ? deleteSelectedShape
            : null;
      if (!remove || editingRef.current || !canvasOwnsKey(e)) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      remove();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [deleteSelectedOverlay, deleteSelectedLink, deleteSelectedShape]);

  // Select an overlay (clears node + edge first — mutually exclusive), then resolve + fire.
  const selectOverlay = useCallback(
    (sel: { kind: SelectedOverlay["kind"]; id: string; nodeId?: string }) => {
      setMenu(null);
      stopLinking();
      selectOnly(null);
      fireSelect(null);
      clearEdgeSelection();
      fireSelectOverlay(sel);
    },
    [selectOnly, fireSelect, clearEdgeSelection, fireSelectOverlay, stopLinking],
  );
  // Right-click an overlay → select it (so the mutators target it) + open its context menu.
  const openOverlayMenu = useCallback(
    (
      e: React.MouseEvent,
      overlay: { kind: SelectedOverlay["kind"]; id: string; nodeId?: string },
    ) => {
      e.preventDefault();
      selectOverlay(overlay);
      setOverlayMenu({ x: e.clientX, y: e.clientY, overlay });
    },
    [selectOverlay],
  );
  // Open the full node right-click menu at a node by id — the popover's "More…" opener (C6). The node's
  // on-screen rect comes from the DOM (useReactFlow() here doesn't expose flowToScreenPosition); the
  // ContextMenu primitive clamps to the viewport, so a node near an edge still opens on-screen.
  const openNodeMenuAt = useCallback(
    (id: string) => {
      clearOtherSelections();
      selectOnly(id);
      fireSelect(id);
      // Compared, not put in the selector: an id from an imported file can hold any character.
      const rect = [...document.querySelectorAll<HTMLElement>(".react-flow__node")]
        .find((el) => el.dataset.id === id)
        ?.getBoundingClientRect();
      if (!rect) return;
      setMenu({ x: rect.left + rect.width / 2, y: rect.top, id });
    },
    [clearOtherSelections, selectOnly, fireSelect],
  );
  const handleSelectBoundary = useCallback(
    (id: string) => selectOverlay({ kind: "boundary", id }),
    [selectOverlay],
  );
  const handleSelectSummaryOverlay = useCallback(
    (id: string) => selectOverlay({ kind: "summary", id }),
    [selectOverlay],
  );
  const handleSelectCallout = useCallback(
    (nodeId: string, calloutId: string) =>
      selectOverlay({ kind: "callout", id: calloutId, nodeId }),
    [selectOverlay],
  );

  useImperativeHandle(
    ref,
    (): MindMapHandle => ({
      // Author a clean native-text SVG straight from the model + the live node rects
      // (position + measured size). Flows through useMapExports.cleanSvg() to drive
      // png/svg/html/pdf — and, unlike the old export, carries arrow + boundary labels.
      exportSvg: (rootId, transparent, wholeMap) => {
        // Scoped ("Export this branch", B4): render a subtree doc rooted at `rootId`, keeping the live
        // node positions (subtreeExportDoc preserves ids) filtered to that subtree so the branch renders
        // exactly as on canvas, framed to its own bounds. No rootId → what the canvas shows: the whole
        // map, or the branch drilled into.
        const relay = !!wholeMap && drilledRoot() !== null;
        const shown = relay ? docRef.current : viewDoc(docRef.current, drillIdRef.current);
        const branch = rootId ? subtreeExportDoc(docRef.current, rootId) : null;
        const exportDoc = branch ?? (rootId ? docRef.current : shown);
        const keep = branch ? new Set(subtreeIds(branch.root)) : null;
        const rects = new Map<string, NodeRect>();
        const around = new Map<string, Rect>();
        // Labels break in the export where the browser broke them (#187).
        const labels = new Map<string, Element>();
        const range = document.createRange();
        const inside = new Map<
          string,
          Pick<
            NodeRect,
            "tagWidths" | "tagLines" | "chipWidths" | "markerWidths" | "rowWidth" | "infoLines"
          >
        >();
        const drawn = relay
          ? []
          : flowStore.getState().domNode?.querySelectorAll(".react-flow__node");
        for (const node of drawn ?? []) {
          const id = node.getAttribute("data-id");
          const label = node.querySelector(`[${EXPORT_TOPIC_ATTR}]`);
          if (id && label) labels.set(id, label);
          const info = node.querySelector(`[${EXPORT_INFO_ATTR}]`);
          if (id)
            inside.set(id, {
              tagWidths: tagWidths(node),
              tagLines: Array.from(node.querySelectorAll(`[${EXPORT_TAG_ATTR}]`), (tag) =>
                labelLines(tag, range),
              ),
              chipWidths: chipWidths(node),
              markerWidths: markerWidths(node),
              rowWidth: rowWidth(node),
              infoLines: info ? labelLines(info, range) : undefined,
            });
        }
        for (const n of relay ? wholeMapNodes() : getNodes()) {
          if (n.hidden) continue; // filtered out of the canvas
          const box = {
            x: n.position.x,
            y: n.position.y,
            w: n.measured?.width ?? 0,
            h: n.measured?.height ?? 0,
          };
          around.set(n.id, box);
          if (keep && !keep.has(n.id)) continue;
          const label = labels.get(n.id);
          const d = n.data as TopicData;
          const cap = Number.parseFloat({ ...d.condStyle, ...d.style }.maxWidth ?? "") || 320;
          // Scrolled out of view a big map's topics leave the DOM. A box is as wide as its text up to the
          // cap, so in one below that nothing wrapped.
          const unwrapped = !label && (n.measured?.width ?? cap) < cap - 1;
          rects.set(n.id, {
            labelLines: label
              ? labelLines(label, range)
              : unwrapped
                ? d.topic.split("\n")
                : undefined,
            ...inside.get(n.id),
            ...box,
          });
        }
        // Not on the canvas (folded away, filtered out, or outside the branch drilled into): no picture.
        // The whole map can do without its central topic, when only floating ones pass the filter.
        if (rootId ? !rects.has(rootId) : rects.size === 0) return null;
        const cssVar = (themeRef.current ?? mindManagerTheme).cssVar;
        const svg = buildFlowSvg(
          // Same sides as the canvas, so connectors leave each branch on the side it's drawn on.
          withSideHint(exportDoc, sideHintRef.current),
          rects,
          paletteRef.current,
          cssVar,
          numberedRef.current,
          todayISO(),
          // As on the canvas: a branch alone doesn't show the layout it is in.
          computeBraces(shown, exportDoc.meta?.freeform ? "freeform" : directionRef.current),
          exportDoc.meta?.freeform ? "freeform" : directionRef.current,
          transparent,
          withSideHint(shown, sideHintRef.current),
          docRef.current,
          around,
        );
        return new Blob([svg], { type: "image/svg+xml" });
      },
      fit: () => fitMap(),
      // Snapshot viewport + undo/redo stacks so the tab switcher can restore them on a remount.
      getSession: (): CanvasSession => ({ viewport: getViewport(), history: historyRef.current }),
      getViewport: () => getViewport(),
      setViewport: (vp) => {
        fitAfterRef.current = null;
        viewportSetRef.current = true; // for a change of branch made along with it
        setTimeout(() => {
          viewportSetRef.current = false;
        }, 50);
        setViewport(vp, { duration: reducedMotionRef.current ? 0 : motion.dur.viewport });
      },
      focusNode: focusNodeById,
      clearSelection: () => selectNothingRef.current(),
      frameBranch,
      setSelectedImage: (image) => withSelected((id) => apply(setImage(docRef.current, id, image))),
      // Id-based variants for the drag-a-file-onto-a-topic path (the target is the dropped-on node,
      // not necessarily the selected one). Return false if the node no longer exists.
      setNodeImage: (id, image) => {
        if (!findAnyNode(docRef.current, id)) return false;
        return apply(setImage(docRef.current, id, image));
      },
      addNodeAttachment: (id, attachment) => {
        if (!findAnyNode(docRef.current, id)) return false;
        return apply(addAttachment(docRef.current, id, attachment));
      },
      setNote: (id, note) => apply(setNote(docRef.current, id, note)),
      toggleSelectedIcon: (icon) =>
        withSelected((id) => apply(toggleIcon(docRef.current, id, icon))),
      bulkToggleSelectedIcon: (icon) => {
        const ids = [...selectedIdsRef.current];
        if (ids.length === 0) return false;
        return apply(bulkToggleIcon(docRef.current, ids, icon));
      },
      bulkToggleSelectedTag: (tag) => {
        const ids = [...selectedIdsRef.current];
        if (ids.length === 0) return false;
        return apply(bulkToggleTag(docRef.current, ids, tag));
      },
      replaceTopics: (query, replacement, scope) => {
        const res = replaceTopics(docRef.current, query, replacement, scope);
        if (res.count > 0 && !apply({ doc: res.doc })) return null;
        fireSelect(selectedRef.current); // an open note shows the new text
        return res.count;
      },
      replaceDoc: (next) => apply({ doc: next }),
      setAllExpanded: (expanded) =>
        apply(setAllExpanded(docRef.current, expanded, drilledRoot()), false, true),
      setExpandedToLevel: (level) =>
        apply(setExpandedToLevel(docRef.current, level, drilledRoot())),
      setNodeSide: (id, side) => applySide(id, side),
      // Forget where branches were last drawn, so every unpinned branch is balanced afresh — also when
      // nothing was pinned (balanceMap then leaves the doc as is, so re-sync explicitly).
      balanceMap: () => {
        // The sides the topics were on so far no longer count; those outside the topic shown alone stay.
        const top = drilledRoot();
        const hints = new Map(top ? sideHintRef.current : []);
        if (top)
          for (const c of findAnyNode(docRef.current, top)?.children ?? []) hints.delete(c.id);
        sideHintRef.current = hints;
        const result = balanceMap(docRef.current, top);
        if (result.doc !== docRef.current) apply(result);
        else sync(docRef.current, undefined, true);
      },
      setFreeform: (on) => {
        const before = docRef.current;
        if (on) {
          // Back to where the topics were the last time. The first time, they stay where they sit now.
          const now = docRef.current;
          apply(
            now.root.pos && !now.meta?.freeform
              ? resumeFreeform(now, wholeMapPositions(), measuredSizes())
              : setFreeform(now, true, wholeMapPositions()),
          );
        } else {
          apply(setFreeform(docRef.current, false));
        }
        // A branch drilled into is drawn at the origin, and in Free layout at its place in the map.
        if (docRef.current !== before && drilledRoot()) fitAfterRef.current = nodesRef.current;
      },
      setBackdrop: (kind) => {
        if (refuseDrilled()) return;
        // Add the frame and switch to free-canvas mode so topics drag into its regions (one undo).
        const positions = wholeMapPositions();
        const withBackdrop = setBackdrop(docRef.current, kind).doc;
        apply({ doc: setFreeform(withBackdrop, true, positions).doc });
      },
      setBackdropRings: (delta) => apply(setBackdropRings(docRef.current, delta)),
      clearBackdrop: () => apply(clearBackdrop(docRef.current)),
      addShape: (kind) => {
        if (refuseDrilled()) return false;
        // Drop the shape at the viewport centre + switch to free-canvas mode (preserving node
        // positions), in one undo step, then select it so its inline toolbar shows.
        const pane = document.querySelector(".react-flow__pane");
        const rect = pane?.getBoundingClientRect();
        const centre = rect
          ? screenToFlowPosition({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 })
          : { x: 0, y: 0 };
        const positions = wholeMapPositions();
        const res = addShape(docRef.current, kind, centre);
        if (!apply({ doc: setFreeform(res.doc, true, positions).doc })) return false;
        if (res.selectId) selectShape(res.selectId);
        return true;
      },
      // Keyed, so dragging in a colour picker or the wrap slider is one undo step (S4).
      setSelectedStyle: (patch) =>
        withSelectedAll(
          (doc, id) => mergeStyle(doc, id, patch),
          `style:${Object.keys(patch).join()}`,
        ),
      setSelectedBranchColor: (color) =>
        withSelectedAll((doc, id) => setBranchColor(doc, id, color), "branchColor"),
      copySelectedStyle: () => {
        const id = selectedRef.current;
        return id ? (findAnyNode(docRef.current, id)?.style ?? {}) : null;
      },
      shuffleBranchColors: () =>
        apply(assignBranchColors(docRef.current, paletteRef.current, drilledRoot())),
      alignSelection: (mode) =>
        applyPlaced(selectedIdsRef.current, (doc) =>
          alignNodes(doc, selectedIdsRef.current, mode, measuredSizes()),
        ),
      distributeSelection: (axis) =>
        applyPlaced(selectedIdsRef.current, (doc) =>
          distributeNodes(doc, selectedIdsRef.current, axis, measuredSizes()),
        ),
      toggleLocked: (id) => apply(toggleLocked(docRef.current, id)),
      setSelectedHyperlink: (url) =>
        withSelected((id) => {
          if (isDangerousUrl(url)) onHintRef.current?.(t("canvas.hint.unsafeLink"));
          else apply(setHyperlink(docRef.current, id, url));
        }),
      addSelectedHyperlink: (url) =>
        withSelected((id) => {
          if (isDangerousUrl(url)) onHintRef.current?.(t("canvas.hint.unsafeLink"));
          else apply(addHyperlink(docRef.current, id, url));
        }),
      removeSelectedHyperlink: (index) =>
        withSelected((id) => apply(removeHyperlink(docRef.current, id, index))),
      groupBranch: (id) => {
        apply(groupBranch(docRef.current, id));
        return Boolean(findAnyNode(docRef.current, id));
      },
      sortChildren: (id, by) => {
        const node = findAnyNode(docRef.current, id);
        if (!node) return false;
        apply(sortChildren(docRef.current, id, by));
        return true;
      },
      groupSelection: () => {
        const ids = [...selectedIdsRef.current];
        if (ids.length < 2) return false;
        apply(groupNodes(docRef.current, ids));
        return true;
      },
      groupSummary: (id) => {
        apply(groupSummary(docRef.current, id));
        return Boolean(findAnyNode(docRef.current, id));
      },
      isolateBranch: (id) => {
        const result = isolateBranch(docRef.current, id, drilledRoot());
        apply(result);
        return !!result.selectId; // also when the branch was isolated already
      },
      detachBranch: (id) => {
        const r = detach(id);
        return r.doc !== docRef.current && applyInView(r);
      },
      renameMap: (title) => apply({ doc: withTitle(docRef.current, title) }),
      renameNode: (id, topic) => apply(setTopic(docRef.current, id, topic)),
      indentNode: (id, dir) =>
        apply(dir === "in" ? indent(docRef.current, id) : outdent(docRef.current, id)),
      moveOutlineNode: (dragId, targetId, where) =>
        apply(moveInTree(docRef.current, dragId, targetId, where)),
      addOutlineChild: (id) => {
        const res = addChild(docRef.current, id);
        return res.selectId && apply(res) ? res.selectId : null;
      },
      addOutlineSibling: (id) => {
        const res = addSibling(docRef.current, id);
        return res.selectId && apply(res) ? res.selectId : null;
      },
      setBackground: (color) =>
        apply(setBackground(docRef.current, color), false, false, "background"),
      setAccentColor: (color) =>
        apply(setAccentColor(docRef.current, color), false, false, "accentColor"),
      setBackgroundImage: (url) => apply(setBackgroundImage(docRef.current, url)),
      setLineJumps: (on) => apply(setLineJumps(docRef.current, on)),
      setSavedViews: (views) => apply({ doc: setSavedViews(docRef.current, views) }),
      setConnectorStyle: (style) => apply(setConnectorStyle(docRef.current, style)),
      setBranchGrowth: (growth) => apply(setBranchGrowth(docRef.current, growth)),
      setDesign: ({ accentColor, connectorStyle, branchGrowth, fontFamily }) => {
        let next = docRef.current;
        if (accentColor !== undefined) next = setAccentColor(next, accentColor).doc;
        if (connectorStyle) next = setConnectorStyle(next, connectorStyle).doc;
        if (branchGrowth) next = setBranchGrowth(next, branchGrowth).doc;
        if (fontFamily !== undefined) next = setFontFamily(next, fontFamily).doc;
        return apply({ doc: next });
      },
      setNumberStyle: (style) => apply(setNumberStyle(docRef.current, style)),
      setFontFamily: (family) => apply(setFontFamily(docRef.current, family)),
      setFontScale: (scale) => apply(setFontScale(docRef.current, scale)),
      setLegend: (on) => apply(setLegend(docRef.current, on)),
      setShowLinkTypes: (on) => apply(setShowLinkTypes(docRef.current, on)),
      setRules: (rules, coalesceKey) =>
        apply(setRules(docRef.current, rules), false, false, coalesceKey),
      setSlides: (slides, coalesceKey) =>
        apply(setSlides(docRef.current, slides), false, false, coalesceKey),
      setSelectedTags: (tags) => withSelected((id) => apply(setTags(docRef.current, id, tags))),
      setNodeTags: (id, tags) => {
        if (!findAnyNode(docRef.current, id)) return false;
        return apply(setTags(docRef.current, id, tags));
      },
      setNodeMarkers: (id, icons) => {
        if (!findAnyNode(docRef.current, id)) return false;
        return apply(setIcons(docRef.current, id, icons));
      },
      setNodePriority: (id, priority) => {
        if (!findAnyNode(docRef.current, id)) return false;
        return apply(setPriority(docRef.current, id, priority));
      },
      setNodeDue: (id, due) => {
        if (!findAnyNode(docRef.current, id)) return false;
        return apply(setDue(docRef.current, id, due));
      },
      renameTag: (from, to) => apply(renameTag(docRef.current, from, to)),
      deleteTag: (tag) => apply(deleteTag(docRef.current, tag)),
      setSelectedProgress: (progress) =>
        withSelectedAll((doc, id) => setProgress(doc, id, progress)),
      setSelectedDue: (due) => withSelectedAll((doc, id) => setDue(doc, id, due)),
      setSelectedStart: (start) => withSelectedAll((doc, id) => setStart(doc, id, start)),
      // Keeps a 1️⃣–9️⃣ marker in step with the new level, as the Board does (setPriority).
      setSelectedPriority: (priority) =>
        withSelectedAll((doc, id) => setPriority(doc, id, priority)),
      setSelectedGroupMarker: (group, marker) =>
        withSelectedAll((doc, id) => setGroupMarker(doc, id, group, marker)),
      shiftDates: (days, scope) => {
        // "map" → whole map (root scope); "branch" → the selected node's subtree (needs a selection).
        const scopeId =
          scope === "map" ? docRef.current.root.id : (selectedRef.current ?? undefined);
        if (scope === "branch" && !scopeId) return false;
        const r = shiftDates(docRef.current, days, scopeId);
        if (r.doc === docRef.current) return false; // nothing dated in scope → no-op, report false
        return apply(r);
      },
      addSelectedAttachment: (attachment) =>
        withSelected((id) => apply(addAttachment(docRef.current, id, attachment))),
      removeSelectedAttachment: (index) =>
        withSelected((id) => apply(removeAttachment(docRef.current, id, index))),
      addSubtreeToSelected: (nodes, drawn) =>
        withSelected((id) => {
          const from = nodes.map((n) => ({ ...n, id: "" })); // from elsewhere, whatever ids they have
          return apply(placePasted(addSubtree(docRef.current, id, nodes, drawn), id, from));
        }),
      addStickyNote: (color) => {
        // In Free layout: beside the central topic, or the first free place below that.
        const at = { x: 40, y: 40 };
        const rects = [...drawnRects(getNodes()).values()].sort((a, b) => a.y - b.y);
        for (const r of rects)
          if (r.x < at.x + 160 && at.x < r.x + r.w + 12 && r.y < at.y + 48 && at.y < r.y + r.h + 12)
            at.y = r.y + r.h + 24;
        const added = addStickyNote(docRef.current, undefined, color, at);
        const parent = drilledRoot();
        return apply(
          parent && added.selectId ? reparent(added.doc, added.selectId, parent) : added,
        );
      },
      addFloatingTopic: (text) => {
        const t = text.trim();
        const added = newFreeTopic(t);
        return !!t && apply(added, true) && (added.selectId ?? false);
      },
      setSelectedRollup: (mapId) =>
        withSelected((id) => apply(setRollup(docRef.current, id, mapId || undefined))),
      quickAdd: (text) => {
        const t = text.trim();
        if (!t) return false;
        const parentId = selectedRef.current ?? drilledRoot() ?? docRef.current.root.id;
        // Burst capture: a pasted MULTI-line outline becomes a whole subtree (indentation/headings →
        // nesting) in one undo step. A single line is captured verbatim — parseOutline would strip a
        // leading bullet/number/heading from a lone topic (e.g. "1. Intro" → "Intro"). addSubtree re-ids.
        // From `text`: the first line's indentation counts.
        const parsed = t.includes("\n") ? parseOutline(text) : [];
        const nodes = parsed.length ? parsed : [{ id: "q", topic: t, children: [] }];
        // Apply without a selectId so the parent stays selected — rapid entry adds siblings.
        const res = addSubtree(docRef.current, parentId, nodes);
        if (!apply({ doc: res.doc })) return false;
        const added = findAnyNode(docRef.current, parentId)?.children.at(-1);
        if (added) tellIfHidden(added.id);
        return true;
      },
      addChildToSelected: () => withSelected((id) => apply(addChild(docRef.current, id), true)),
      // Start drawing a relationship FROM the selected topic (the ⌘K / command path for the keyboard
      // Ctrl/⌘+Shift+L gesture): arm linking mode, then the next click on another topic completes it
      // (with the label prompt). False if nothing is selected.
      startLinkFromSelected: () => withSelected((id) => setLinkingFrom(id)),
      deleteSelected: () => deleteSelectionWithUndo(),
      undo: undoAction,
      redo: redoAction,
      // Relationship (cross-link) edits — applied to the selected edge (false if none selected).
      setLinkLabel: (label) => withSelectedLink((doc, id) => setLinkLabel(doc, id, label)),
      setLinkArrow: (arrow) => withSelectedLink((doc, id) => setLinkArrow(doc, id, arrow)),
      setLinkStyle: (patch) =>
        withSelectedLink(
          (doc, id) => setLinkStyle(doc, id, patch),
          `linkStyle:${Object.keys(patch).join()}`,
        ),
      deleteLink: deleteSelectedLink,
      // Overlay (boundary / summary / callout) edits — applied to the selected overlay by kind.
      setOverlayLabel: (label) =>
        withSelectedOverlay((sel) => OVERLAY_OPS[sel.kind].label(docRef.current, sel, label)),
      setOverlayColor: (color) =>
        withSelectedOverlay(
          (sel) => OVERLAY_OPS[sel.kind].color(docRef.current, sel, color),
          "overlayColor",
        ),
      setOverlayShape: (shape) =>
        selectedOverlayRef.current?.kind === "boundary" &&
        withSelectedOverlay((sel) => setBoundaryShape(docRef.current, sel.id, shape)),
      setOverlayDash: (dash) =>
        selectedOverlayRef.current?.kind === "boundary" &&
        withSelectedOverlay((sel) => setBoundaryDash(docRef.current, sel.id, dash)),
      deleteOverlay: () => deleteSelectedOverlay(),
      setBackdropColor: (color) =>
        apply(setBackdropColor(docRef.current, color), false, false, "backdropColor"),
    }),
    [
      placePasted,
      tellIfHidden,
      fireSelect,
      applyPlaced,
      deleteSelectedLink,
      applyInView,
      detach,
      drilledRoot,
      refuseDrilled,
      newFreeTopic,
      fitMap,
      wholeMapNodes,
      wholeMapPositions,
      applySide,
      flowStore,
      sync,
      getNodes,
      getViewport,
      setViewport,
      screenToFlowPosition,
      apply,
      withSelected,
      withSelectedAll,
      withSelectedLink,
      withSelectedOverlay,
      measuredSizes,
      deleteSelectedOverlay,
      focusNodeById,
      frameBranch,
      selectShape,
      deleteSelectionWithUndo,
      undoAction,
      redoAction,
    ],
  );

  // Terse selection narration for the canvas live region (the SVG graph is otherwise silent to AT).
  // Kept short so a marquee drag doesn't produce a chatty stream of announcements.
  const selectionAnnounce =
    selectedIds.size === 0
      ? ""
      : selectedIds.size === 1
        ? `Selected: ${findAnyNode(renderDoc, [...selectedIds][0])?.topic?.trim() || "topic"}`
        : `${selectedIds.size} topics selected`;

  // Memoised so the read-only SR overview only re-renders when the doc changes (not on every
  // selection/hover), keeping its O(nodes) list off the hot path.
  const relationshipsSr = useMemo(
    () => (
      <>
        <CanvasRelationshipsSR doc={renderDoc} />
        <CanvasOverlaysSR doc={renderDoc} />
      </>
    ),
    [renderDoc],
  );

  return (
    <EditingContext.Provider value={editingApi}>
      <LinkEditContext.Provider value={linkEditApi}>
        <section
          // Name the principal region so assistive tech can identify the canvas (otherwise the
          // ReactFlow SVG graph is an anonymous box) and the skip-link has a target (#mm-canvas).
          // A <section> with an accessible name is a navigable landmark — better than role on a div.
          id="mm-canvas"
          // `mm-space-pan` (A1): while the space bar is held, editor.css makes topics pointer-inert and
          // shows a grab/grabbing cursor so a left drag pans from anywhere, even over a topic.
          // `mm-view-only`: editor.css hides the node editing affordances in View mode.
          className={
            [spacePan ? "mm-space-pan" : "", readOnly ? "mm-view-only" : ""].join(" ").trim() ||
            undefined
          }
          tabIndex={-1}
          aria-roledescription="mind map canvas"
          aria-label={t("canvas.region.label", {
            title: renderDoc.title?.trim() || t("canvas.region.untitledMap"),
          })}
          {...paneLongPress}
          style={{
            height: "100%",
            width: "100%",
            ...themeVars(theme, renderDoc.meta?.background),
            // Per-map background overrides the theme's canvas colour (reads the live mirror).
            ...(renderDoc.meta?.background ? { background: renderDoc.meta.background } : {}),
          }}
          // Drop a link (or text) from the browser onto the canvas → a new floating topic.
          onDragOver={(e) => {
            if (movesText(e) || e.dataTransfer.types.includes(MARKER_DND_TYPE)) return;
            if (
              e.dataTransfer.types.includes("Files") ||
              e.dataTransfer.types.includes("text/uri-list") ||
              e.dataTransfer.types.includes("text/plain")
            ) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }
          }}
          onDrop={(e) => {
            // Desktop files dropped onto a topic → attach to that topic (image = its picture, anything
            // else = an attachment). Resolve the drop target by hit-testing the flow-space point against
            // the live node boxes; ignore file drops that miss every node.
            const files = Array.from(e.dataTransfer.files ?? []);
            if (files.length > 0) {
              e.preventDefault();
              const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
              const id = nodeAtPoint(shownNodes(), p.x, p.y);
              if (id) onDropFilesOnNodeRef.current?.(id, files);
              return;
            }
            if (movesText(e)) return;
            // A list of addresses can hold comments; dropped text is one topic, all of it.
            const addresses = e.dataTransfer.getData("text/uri-list").split(/\r?\n/);
            const first =
              addresses.find((l) => l.trim() && !l.startsWith("#"))?.trim() ||
              e.dataTransfer.getData("text/plain").replace(/\r\n?/g, "\n").trim();
            if (!first) return;
            e.preventDefault();
            if (/^(data:[\w.+-]+\/|blob:\S)/i.test(first)) return; // a picture of the app itself, not an address
            let topic = first;
            let link: string | undefined;
            if (/^https?:\/\/\S+$/i.test(first) && !isDangerousUrl(first)) {
              link = first;
              try {
                topic = new URL(first).hostname.replace(/^www\./, "") || first;
              } catch {
                topic = first;
              }
            }
            const at = screenToFlowPosition({ x: e.clientX, y: e.clientY });
            apply(newFreeTopic(topic, link, at));
          }}
          onPointerDownCapture={notePress}
          onPointerUpCapture={releaseEdge}
          onClickCapture={clickPressed}
          onDoubleClickCapture={doubleClickPressed}
          onTouchStartCapture={handleTouchStart}
          onTouchMoveCapture={handleTouchMove}
          onTouchEndCapture={handleTouchEnd}
          onTouchCancelCapture={handleTouchEnd}
          // Double-click the empty canvas to drop a new floating topic and edit it straight away (#6).
          // Node double-clicks stopPropagation (→ inline edit), so only bare-pane double-clicks reach
          // here; the target guard keeps clicks on the controls / minimap from creating stray topics.
          onDoubleClick={(e) => {
            if (isBackground(e.target)) {
              const at = screenToFlowPosition({ x: e.clientX, y: e.clientY });
              apply(newFreeTopic("", undefined, at), true);
            }
          }}
          // Right-click the bare pane → a canvas menu (add topic / paste branch / fit / reset zoom). The
          // pane-target guard means a right-click on a node still gets the node menu (onNodeContextMenu)
          // and never a stray pane menu.
          onContextMenu={(e) => {
            if (isBackground(e.target)) {
              e.preventDefault();
              setMenu(null);
              setPaneMenu({ x: e.clientX, y: e.clientY });
            }
          }}
        >
          {/* Polite live region narrating selection changes — gives screen-reader users a sense of
              "you are here" on a canvas that's otherwise an opaque SVG graph. */}
          <div className="mm-sr-only" aria-live="polite">
            {selectionAnnounce}
          </div>
          {/* Always-present, read-only SR list of the map's relationships (cross-links) — otherwise
              non-focusable SVG edges, invisible to assistive tech, listed nowhere else. (UI-5 a11y tail.) */}
          {relationshipsSr}
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={handleNodesChange}
            onEdgesChange={onEdgesChange}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            // While space-pan is held, nodes are made pointer-inert by the `.mm-space-pan` class on the
            // wrapper (pointer-events:none in editor.css), so a left drag falls through to the pane and
            // pans even over a topic; `nodesDraggable={!spacePan}` keeps RF's drag state in agreement. (A1)
            nodesDraggable={!spacePan && !readOnly}
            // Drag-to-relate: pulling from a topic's hover handle onto another topic draws a cross-link
            // and opens its label for inline editing on the line — type to label it, Escape/click-away keeps it
            // unlabelled. React Flow only knows handles; the drag may end anywhere on a topic.
            nodesConnectable
            connectionMode={ConnectionMode.Loose}
            // Clicking two grips one after the other is React Flow's own way to connect, not one of ours.
            connectOnClick={false}
            onConnectEnd={(e, { fromNode, toNode, isValid }) => {
              const { clientX, clientY } = "changedTouches" in e ? e.changedTouches[0] : e;
              // Over a panel beside the canvas, the topic behind it isn't what was meant.
              const pane = document.querySelector(".react-flow__pane")?.getBoundingClientRect();
              if (!pane || clientX < pane.left || clientX > pane.right) return;
              if (clientY < pane.top || clientY > pane.bottom) return;
              const at = screenToFlowPosition({ x: clientX, y: clientY });
              const to =
                nodeAtPoint(shownNodes(), at.x, at.y) ?? (isValid ? toNode?.id : undefined);
              if (fromNode && to && to !== fromNode.id) relate(fromNode.id, to);
            }}
            deleteKeyCode={null}
            // Keyboard is owned end-to-end by the app's custom keymap (keyIntent.ts on a document
            // listener): Tab=add-child, Enter=add-sibling, arrows=move selection, F2=rename, Delete,
            // reorder, undo/redo. React Flow's built-in node-keyboard a11y (Tab-to-node + arrow-move)
            // would otherwise fire alongside it and double-handle those keys — so disable RF's model
            // outright and make our keymap the single source of truth. The accessible tree lives in the
            // Outline panel (role="tree"); canvas nodes carry names/roles but aren't RF tab stops. (UI-5)
            disableKeyboardA11y
            nodesFocusable={false}
            edgesFocusable={false}
            zoomOnDoubleClick={false}
            colorMode={(theme ?? mindManagerTheme).type}
            proOptions={{ hideAttribution: true }}
            minZoom={0.2}
            maxZoom={3}
            // Big-map virtualisation: above a node-count threshold, let React Flow cull off-screen
            // nodes/edges from the DOM so pan/zoom/edit stays fluid (nodes carry measured sizes, which
            // RF needs to compute visibility). Off on smaller maps to avoid pop-in + per-frame overhead.
            onlyRenderVisibleElements={shouldVirtualize(nodes.length)}
            // Restore a saved viewport (lossless tab switch) when present; else fit to view on mount.
            // Read from the mount-captured session so a later re-render (after App clears the one-shot
            // cache) can't flip fitView back on and re-fit away the restored viewport.
            fitView={!mountSession.current?.viewport}
            fitViewOptions={FIT_VIEW_OPTIONS}
            defaultViewport={mountSession.current?.viewport}
            // Left-drag the background to pan (the gesture most people reach for first); the +/−/fit
            // controls stay too. Scroll / ⌘-scroll zooms (React Flow's defaults). Hold Shift and drag
            // to rubber-band a marquee selection; Shift/Ctrl/Cmd-click extends the selection. (#6)
            panOnDrag
            selectionKeyCode="Shift"
            multiSelectionKeyCode={MULTI_SELECT_KEYS}
            onSelectionChange={onSelectionChange}
            onNodeClick={(ev, node) => {
              // In "Link to…" mode, the next click on a *different* node completes the relationship —
              // silently (no modal), then opens the new line's label for inline editing.
              if (linkingFrom && node.id !== linkingFrom) {
                stopLinking();
                relate(linkingFrom, node.id);
                return;
              }
              stopLinking();
              setMenu(null);
              clearOtherSelections();
              // Text left selected in a panel would keep Ctrl/⌘+C from copying this topic.
              if (!editingRef.current) window.getSelection()?.removeAllRanges();
              // A modified click extends the selection — React Flow toggles it and we mirror the
              // result via onSelectionChange; a plain click is a single (anchor) select.
              if (ev.shiftKey || ev.metaKey || ev.ctrlKey) return;
              selectOnly(node.id);
              fireSelect(node.id);
            }}
            onEdgeClick={(_, edge) => {
              if (edge.type === "crosslink") selectEdge(edge.id);
            }}
            onEdgeDoubleClick={(_, edge) => {
              // Inline-edit a relationship's label right on the canvas (double-click the line).
              if (edge.type === "crosslink" && allowEdit()) labelLink(edge.id);
            }}
            onPaneClick={selectNothing}
            onNodeContextMenu={(e, node) => {
              e.preventDefault();
              clearEdgeSelection();
              clearOverlaySelection();
              setSelectedShapeId(null);
              // Keep an existing multi-selection when right-clicking one of its members — so the menu
              // can offer bulk actions instead of collapsing to a single node (the natural mouse path
              // for batch work). Otherwise select just this node.
              const sel = selectedIdsRef.current;
              if (!(sel.size > 1 && sel.has(node.id))) {
                selectOnly(node.id);
                fireSelect(node.id);
              }
              setMenu({ x: e.clientX, y: e.clientY, id: node.id });
            }}
            onNodeDrag={(_, node) => handleDrag(node.id, node.position)}
            onNodeDragStart={() => {
              dragFrom.current = positionsOf(getNodes());
            }}
            onNodeDragStop={(e, node) => {
              handleDragStop(node.id, node.position, {
                shift: e.shiftKey,
                ctrl: e.ctrlKey || e.metaKey,
              });
              dragFrom.current = null;
            }}
            onEdgeContextMenu={(e, edge) => {
              e.preventDefault();
              if (edge.type !== "crosslink") return;
              // Select the edge (so the EdgeInspector reflects it, mirroring onEdgeClick) and open
              // the relationship context menu — no more jump-straight-to-delete confirm.
              setMenu(null);
              stopLinking();
              selectOnly(null);
              fireSelect(null);
              clearOverlaySelection();
              setSelectedShapeId(null);
              setSelectedEdgeId(edge.id);
              fireSelectEdge(edge.id);
              setEdgeMenu({ x: e.clientX, y: e.clientY, id: edge.id });
            }}
          >
            <BackgroundImage doc={renderDoc} kind={kind} />
            <DiagramBackdrop backdrop={renderDoc.backdrop} />
            <ShapeLayer
              shapes={renderDoc.shapes ?? EMPTY_SHAPES}
              selectedId={selectedShapeId}
              readOnly={readOnly}
              onSelect={selectShape}
              onMove={(id, x, y) => {
                // A container carries the topics inside it; a plain shape just moves. One undo step.
                const rects = getNodes().map((n) => ({
                  id: n.id,
                  x: n.position.x,
                  y: n.position.y,
                  w: n.measured?.width ?? 0,
                  h: n.measured?.height ?? 0,
                }));
                const shape = docRef.current.shapes?.find((s) => s.id === id);
                applyPlaced(shape ? capturedBy(shape, rects) : [], (doc) =>
                  moveShapeAndCapture(doc, id, x, y, rects),
                );
              }}
              onResize={(id, x, y, w, h) => apply(setShapeRect(docRef.current, id, x, y, w, h))}
              onColor={(id, c) => apply(setShapeColor(docRef.current, id, c))}
              onKind={(id, k) => apply(setShapeKind(docRef.current, id, k))}
              onDelete={deleteSelectedShape}
            />
            <BraceConnectors braces={braces} />
            <Boundaries
              boundaries={boundaries}
              selectedId={selectedOverlay?.kind === "boundary" ? selectedOverlay.id : null}
              onSelect={handleSelectBoundary}
              onContextMenu={(e, id) => openOverlayMenu(e, { kind: "boundary", id })}
              accent={renderDoc.meta?.accentColor}
            />
            <Summaries
              summaries={summaries}
              boundaries={boundaries}
              kind={kind}
              onCommitLabel={handleCommitSummaryLabel}
              allowEdit={allowEdit}
              onEdit={uncover}
              selectedId={selectedOverlay?.kind === "summary" ? selectedOverlay.id : null}
              onSelect={handleSelectSummaryOverlay}
              onContextMenu={(e, id) => openOverlayMenu(e, { kind: "summary", id })}
            />
            <Callouts
              items={calloutItems}
              onCommit={handleCommitCallout}
              allowEdit={allowEdit}
              onEdit={uncover}
              onDelete={handleDeleteCallout}
              selectedId={selectedOverlay?.kind === "callout" ? selectedOverlay.id : null}
              onSelect={handleSelectCallout}
              onContextMenu={(e, nodeId, calloutId) =>
                openOverlayMenu(e, { kind: "callout", id: calloutId, nodeId })
              }
            />
            <NodePopover
              // View mode has no action bar — every button in it edits (ⓘ is in the Panels menu). While a
              // topic is dragged it would cover where that goes.
              selectedId={readOnly || dropTargetId || insertEdge ? null : selectedId}
              selectedIds={selectedIds}
              editingId={editingId}
              doc={renderDoc}
              onToggleCollapse={(id) => apply(toggleCollapse(docRef.current, id))}
              canCollapse={selectedId !== drilledRoot()}
              onOpenNote={editingApi.openNote}
              onSetPriority={(p) => withSelectedAll((doc, id) => setPriority(doc, id, p))}
              onSetGroupMarker={(group, marker) =>
                withSelectedAll((doc, id) => setGroupMarker(doc, id, group, marker))
              }
              onStartLink={(id) => {
                setLinkingFrom(id);
                // The target is picked with the arrow keys too, which a focused button would keep.
                document.getElementById("mm-canvas")?.focus({ preventScroll: true });
                onHintRef.current?.(t("canvas.hint.linkingPointer"));
              }}
              onMore={openNodeMenuAt}
              onAddChild={editingApi.addChild}
              onAddSibling={editingApi.addSibling}
              onOpenInfo={() => onOpenInfoRef.current?.()}
            />
            <CoachMark show={showCoach} rootId={renderDoc.root.id} touch={isMobile} />
            <DropLabel dropTargetId={dropTargetId} doc={renderDoc} />
            {/* Sibling-reorder insertion line (#8): a bar at the target node's top/bottom edge. */}
            {insertEdge
              ? (() => {
                  const n = nodes.find((m) => m.id === insertEdge.id);
                  if (!n) return null;
                  const w = n.measured?.width ?? 0;
                  const h = n.measured?.height ?? 0;
                  const y = insertEdge.after ? n.position.y + h : n.position.y;
                  return (
                    <ViewportPortal>
                      <div
                        style={{
                          position: "absolute",
                          left: n.position.x - 4,
                          top: y - 1.5,
                          width: w + 8,
                          height: 3,
                          background: "#1b8a5e",
                          borderRadius: 2,
                          boxShadow: "0 0 0 1px rgba(255,255,255,0.7)",
                          pointerEvents: "none",
                          zIndex: 5,
                        }}
                      />
                    </ViewportPortal>
                  );
                })()
              : null}
            {renderDoc.meta?.legend ? <LegendPanel doc={renderDoc} /> : null}
            {guides.length > 0 ? (
              <ViewportPortal>
                {guides.map((g, i) => (
                  <div
                    key={`${g.axis}:${g.pos}:${i}`}
                    style={{
                      position: "absolute",
                      background: "#f5a623",
                      pointerEvents: "none",
                      ...(g.axis === "x"
                        ? { left: g.pos, top: g.start, width: 1, height: g.end - g.start }
                        : { left: g.start, top: g.pos, height: 1, width: g.end - g.start }),
                    }}
                  />
                ))}
              </ViewportPortal>
            ) : null}
            <AffordanceScale />
            <StatusBar
              topics={nodes.length}
              selected={selectedIds.size}
              activeView={activeView}
              onSetView={onSetView}
              compact={isMobile}
              zoom={{
                zoomIn: () => zoomBy(1.2),
                zoomOut: () => zoomBy(1 / 1.2),
                reset: () =>
                  zoomTo(1, { duration: reducedMotionRef.current ? 0 : motion.dur.viewport }),
                fitMap: () => fitMap(),
                fitSelection: () => {
                  const ids = [...selectedIds];
                  if (ids.length)
                    fitView({
                      nodes: ids.map((id) => ({ id })),
                      duration: reducedMotionRef.current ? 0 : motion.dur.fit,
                      maxZoom: 1.5,
                    });
                },
                minimapOpen,
                toggleMinimap,
              }}
            />
            <MinimapPanel open={minimapOpen} />
          </ReactFlow>
          {edgeMenu && !readOnly ? (
            <ContextMenu
              x={edgeMenu.x}
              y={edgeMenu.y}
              onClose={() => setEdgeMenu(null)}
              menuAriaLabel={t("canvas.menu.relationshipActions")}
              sheet={isMobile}
            >
              {(() => {
                const id = edgeMenu.id;
                const link = (docRef.current.links ?? []).find((l) => l.id === id);
                const patch = (p: Parameters<typeof setLinkStyle>[2]) =>
                  apply(setLinkStyle(docRef.current, id, p));
                return (
                  <>
                    <MenuItem
                      label={t("canvas.link.editLabel")}
                      onSelect={() => {
                        labelLink(id);
                        setEdgeMenu(null);
                      }}
                    />
                    <MenuSeparator />
                    <MenuLabel>{t("canvas.link.arrowheads")}</MenuLabel>
                    <div className="mm-menu-row">
                      {(
                        [
                          ["to", "→"],
                          ["from", "←"],
                          ["both", "↔"],
                          ["none", "—"],
                        ] as const
                      ).map(([arrow, glyph]) => (
                        <button
                          key={arrow}
                          type="button"
                          className="mm-menu-chip"
                          aria-label={t("canvas.arrowheadsNamed", { arrow })}
                          aria-pressed={(link?.arrow ?? "to") === arrow}
                          data-on={(link?.arrow ?? "to") === arrow || undefined}
                          onClick={() => patch({ arrow })}
                        >
                          {glyph}
                        </button>
                      ))}
                    </div>
                    <MenuLabel>{t("canvas.link.line")}</MenuLabel>
                    <div className="mm-menu-row">
                      {(["dashed", "solid", "dotted"] as const).map((dash) => (
                        <button
                          key={dash}
                          type="button"
                          className="mm-menu-chip"
                          aria-label={t("canvas.link.lineStyle", { style: dash })}
                          aria-pressed={(link?.dash ?? "dashed") === dash}
                          data-on={(link?.dash ?? "dashed") === dash || undefined}
                          onClick={() => patch({ dash })}
                        >
                          {dash}
                        </button>
                      ))}
                    </div>
                    <MenuLabel>{t("panel.type")}</MenuLabel>
                    <div className="mm-menu-row">
                      {(["relates-to", "depends-on", "causes", "supports", "blocks"] as const).map(
                        // `kind`, not `t` — the loop variable shadowed the translation function, which
                        // is why the aria-label below stayed hardcoded through the first canvas pass.
                        (kind) => (
                          <button
                            key={kind}
                            type="button"
                            className="mm-menu-chip"
                            aria-label={t("canvas.link.typeNamed", { type: kind })}
                            aria-pressed={(link?.type ?? "relates-to") === kind}
                            data-on={(link?.type ?? "relates-to") === kind || undefined}
                            onClick={() => patch({ type: kind })}
                          >
                            {kind}
                          </button>
                        ),
                      )}
                    </div>
                    <MenuSeparator />
                    <MenuItem
                      label={t("panel.deleteRelationship")}
                      danger
                      onSelect={() => {
                        apply(deleteLink(docRef.current, id));
                        setEdgeMenu(null);
                      }}
                    />
                  </>
                );
              })()}
            </ContextMenu>
          ) : null}
          {menu && !readOnly ? (
            <ContextMenu
              x={menu.x}
              y={menu.y}
              onClose={() => setMenu(null)}
              menuAriaLabel={t("canvas.menu.topicActions")}
              sheet={isMobile}
            >
              {(() => {
                const id = menu.id;
                // Bulk menu: when the right-clicked node is part of a multi-selection, operate on the
                // whole set (the natural mouse path for batch work — was previously impossible because
                // right-click collapsed the selection). Reuses the existing bulk ops.
                const selSet = selectedIdsRef.current;
                if (selSet.size > 1 && selSet.has(id)) {
                  return (
                    <BulkNodeMenu
                      ids={[...selSet]}
                      getDoc={() => docRef.current}
                      apply={apply}
                      onDelete={() => deleteSelectionWithUndo()}
                    />
                  );
                }
                const items: [string, () => void, boolean?][] = [
                  [t("canvas.menu.addChild"), () => apply(addChild(docRef.current, id), true)],
                  [t("canvas.menu.addSibling"), () => apply(newSibling(id), true)],
                  [t("common.rename"), () => startEdit(id)],
                  [t("canvas.menu.addNote"), () => editingApi.openNote(id)],
                  [t("canvas.menu.linkTo"), () => setLinkingFrom(id)],
                  [t("canvas.menu.addCallout"), () => apply(addCallout(docRef.current, id))],
                  [t("canvas.menu.groupInBoundary"), () => apply(groupBranch(docRef.current, id))],
                  [t("canvas.menu.summarizeBranch"), () => apply(groupSummary(docRef.current, id))],
                  [
                    t("canvas.menu.copyBranch"),
                    () => {
                      const n = findAnyNode(docRef.current, id);
                      if (n) setBranches([structuredClone(n)]);
                    },
                  ],
                ];
                // Export this branch (B4): scoped export of the subtree, only for a non-leaf node
                // (a lone topic has nothing to scope — the whole-map export already covers it).
                if ((findAnyNode(docRef.current, id)?.children.length ?? 0) > 0)
                  items.push([
                    t("canvas.menu.exportBranch"),
                    () => onExportBranchRef.current?.(id),
                  ]);
                // Cross-map paste: show only when the branch clipboard has something (it persists in
                // localStorage, so branches copied in another map show up here too).
                const clips = getBranches();
                if (clips.length)
                  items.push([
                    t("canvas.menu.pasteBranches", { n: clips.length }),
                    () => apply(placePasted(addSubtree(docRef.current, id, clips), id, clips)),
                  ]);
                // Drilled into, a branch is always shown open.
                if (id !== drilledRoot())
                  items.push([
                    t("canvas.menu.collapseExpand"),
                    () => apply(toggleCollapse(docRef.current, id)),
                  ]);
                items.push([
                  findAnyNode(docRef.current, id)?.locked
                    ? t("canvas.menu.unlockPosition")
                    : t("canvas.menu.lockPosition"),
                  () => apply(toggleLocked(docRef.current, id)),
                ]);
                // Detach a central-tree branch out to a floating topic; re-attach a floating one to
                // the centre. (Either way you can also just drag it.)
                const isFloatingTop = (docRef.current.floatingTopics ?? []).some(
                  (f) => f.id === id,
                );
                if (isFloatingTop)
                  items.push([
                    t("canvas.menu.reattach"),
                    () => apply(reparent(docRef.current, id, docRef.current.root.id)),
                  ]);
                else if (id !== docRef.current.root.id)
                  items.push([t("canvas.menu.detach"), () => applyInView(detach(id))]);
                items.push([t("common.delete"), () => deleteNodeWithUndo(id), true]);
                // Live marker/priority state so the quick-setters reflect the node (and toggle off).
                const node = findAnyNode(docRef.current, id);
                const activeMarkers = node?.icons ?? [];
                const curPriority = node ? nodePriority(node) : undefined;
                return (
                  <>
                    {items.map(([label, fn, danger]) => (
                      <MenuItem
                        key={label}
                        label={label}
                        danger={danger}
                        shortcut={MENU_SHORTCUT[label]}
                        onSelect={fn}
                      />
                    ))}
                    <MenuSeparator />
                    {/* Inline marker quick-setter (the "Set marker" submenu): toggle several without
                      closing, mirroring the inspector's MarkerBar but reachable in one right-click. */}
                    <MenuLabel>{t("common.markers")}</MenuLabel>
                    <div className="mm-menu-row">
                      {MARKER_PALETTE.map((m) => {
                        const on = activeMarkers.includes(m);
                        return (
                          <button
                            key={m}
                            type="button"
                            className="mm-menu-chip"
                            aria-pressed={on}
                            aria-label={
                              on
                                ? t("canvas.removeMarkerNamed", { marker: m })
                                : t("canvas.addMarkerNamed", { marker: m })
                            }
                            data-on={on || undefined}
                            onClick={() => apply(toggleIcon(docRef.current, id, m))}
                          >
                            {markerImage(m) ? (
                              <img src={markerImage(m) as string} alt={m} width={16} height={16} />
                            ) : (
                              m
                            )}
                          </button>
                        );
                      })}
                    </div>
                    {/* Inline priority quick-setter (the "Set priority" submenu). */}
                    <MenuLabel>{t("common.priority")}</MenuLabel>
                    <div className="mm-menu-row">
                      {PRIORITY_LEVELS.map((p) => (
                        <button
                          key={p}
                          type="button"
                          className="mm-menu-chip"
                          aria-pressed={curPriority === p}
                          data-on={curPriority === p || undefined}
                          onClick={() =>
                            apply(
                              setPriority(docRef.current, id, curPriority === p ? undefined : p),
                            )
                          }
                        >
                          {priorityLabel(p)}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="mm-menu-chip"
                        aria-pressed={!curPriority}
                        data-on={!curPriority || undefined}
                        onClick={() => apply(setPriority(docRef.current, id, undefined))}
                      >
                        {t("common.none")}
                      </button>
                    </div>
                    {/* "Move project" (item 14): shift every task date in THIS branch by a preset,
                        preserving relative offsets. Shown only when the branch actually has dated
                        tasks. The shiftDates op is a no-op when nothing's dated, so this stays honest. */}
                    {(() => {
                      let hasDated = false;
                      const scope = findAnyNode(docRef.current, id);
                      if (scope)
                        walkNodeTree(scope, (n) => {
                          if (n.task?.start || n.task?.due) hasDated = true;
                        });
                      if (!hasDated) return null;
                      return (
                        <>
                          <MenuLabel>{t("canvas.menu.shiftDates")}</MenuLabel>
                          <div className="mm-menu-row">
                            {(
                              [
                                [t("canvas.menu.shiftMinus1w"), -7],
                                [t("canvas.menu.shiftMinus1d"), -1],
                                [t("canvas.menu.shift1d"), 1],
                                [t("canvas.menu.shift1w"), 7],
                                [t("canvas.menu.shift1mo"), 30],
                              ] as const
                            ).map(([label, days]) => (
                              <button
                                key={label}
                                type="button"
                                className="mm-menu-chip"
                                aria-label={t("canvas.menu.shiftDatesBy", { n: days })}
                                onClick={() => apply(shiftDates(docRef.current, days, id))}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </>
                      );
                    })()}
                    <MenuSeparator />
                    {/* Not for the topic at the top, which the map's own layout is for. */}
                    {menu.id !== renderDoc.root.id ? (
                      <label
                        className="mm-menu-label"
                        style={{ display: "block", textTransform: "none", letterSpacing: 0 }}
                      >
                        {t("canvas.menu.branchLayout")}
                        <select
                          className="mm-select"
                          defaultValue={findAnyNode(docRef.current, menu.id)?.layout ?? ""}
                          onChange={(e) => {
                            apply(
                              setNodeLayout(docRef.current, menu.id, e.target.value || undefined),
                            );
                            setMenu(null);
                          }}
                          style={{ width: "100%", marginTop: 4 }}
                        >
                          <option value="">{t("canvas.branchLayout.default")}</option>
                          <option value="org-down">{t("toolbar.orgChart")}</option>
                          <option value="org-up">{t("toolbar.orgChart2")}</option>
                          <option value="right">{t("cmd.layout.right")}</option>
                          <option value="left">{t("cmd.layout.left")}</option>
                          <option value="radial">{t("canvas.branchLayout.radial")}</option>
                          <option value="timeline">{t("cmd.layout.timeline")}</option>
                          <option value="fishbone">{t("cmd.layout.fishbone")}</option>
                          <option value="grid">{t("common.grid")}</option>
                          <option value="brace">{t("canvas.branchLayout.brace")}</option>
                        </select>
                      </label>
                    ) : null}
                    {/* Map side — pin a main branch to a half of the two-sided map (else auto-balance).
                      Only meaningful for a root child in the "side" layout. */}
                    {direction === "side" &&
                    !renderDoc.meta?.freeform &&
                    renderDoc.root.children.some((c) => c.id === menu.id) ? (
                      <label
                        className="mm-menu-label"
                        style={{ display: "block", textTransform: "none", letterSpacing: 0 }}
                      >
                        {t("canvas.menu.mapSide")}
                        <select
                          className="mm-select"
                          defaultValue={findAnyNode(docRef.current, menu.id)?.side ?? ""}
                          onChange={(e) => {
                            const v = e.target.value;
                            applySide(menu.id, v === "left" || v === "right" ? v : undefined);
                            setMenu(null);
                          }}
                          style={{ width: "100%", marginTop: 4 }}
                        >
                          <option value="">{t("canvas.branchSide.auto")}</option>
                          <option value="left">{t("canvas.branchSide.left")}</option>
                          <option value="right">{t("canvas.branchSide.right")}</option>
                        </select>
                      </label>
                    ) : null}
                    <MenuLabel>{t("common.branchColour")}</MenuLabel>
                    <div className="mm-menu-row">
                      {["#c2701a", "#3f6fb0", "#1b8a5e", "#b23b6a", "#8a6d2f", "#6a5acd"].map(
                        (c) => {
                          const on = findAnyNode(docRef.current, id)?.branchColor === c;
                          return (
                            <button
                              key={c}
                              type="button"
                              className="mm-menu-chip"
                              aria-label={t("canvas.menu.branchColourNamed", { colour: c })}
                              aria-pressed={on}
                              data-on={on || undefined}
                              onClick={() => apply(setBranchColor(docRef.current, id, on ? "" : c))}
                              style={{
                                background: c,
                                forcedColorAdjust: "none",
                                width: 18,
                                height: 18,
                                padding: 0,
                              }}
                            />
                          );
                        },
                      )}
                      <button
                        type="button"
                        className="mm-menu-chip"
                        onClick={() => apply(setBranchColor(docRef.current, id, ""))}
                      >
                        {t("panel.default")}
                      </button>
                    </div>
                    <MenuLabel>{t("canvas.menu.branchLine")}</MenuLabel>
                    <div className="mm-menu-row">
                      {(["solid", "dashed", "dotted"] as const).map((d) => {
                        const on = (findAnyNode(docRef.current, id)?.lineDash ?? "solid") === d;
                        return (
                          <button
                            key={d}
                            type="button"
                            className="mm-menu-chip"
                            aria-pressed={on}
                            data-on={on || undefined}
                            onClick={() => apply(setLineDash(docRef.current, id, d))}
                          >
                            {d}
                          </button>
                        );
                      })}
                    </div>
                    {/* Roll-up (mirror another map) — bind this topic to a source map so its children
                        mirror that map; shown only when the library has other maps (I11). */}
                    {libraryMaps.length > 0 ? (
                      <>
                        <MenuLabel>{t("toolbar.rollUpMirrorAnotherMap")}</MenuLabel>
                        <div style={{ padding: "2px 6px" }}>
                          <select
                            className="mm-select"
                            style={{ width: "100%" }}
                            value={findAnyNode(docRef.current, id)?.rollup ?? ""}
                            onChange={(e) => {
                              apply(setRollup(docRef.current, id, e.target.value || undefined));
                              setMenu(null);
                            }}
                            aria-label={t("toolbar.bindRollUpSource")}
                          >
                            {findAnyNode(docRef.current, id)?.rollup ? (
                              <option value="">{t("toolbar.unbind")}</option>
                            ) : (
                              <option value="">{t("toolbar.bindSourceMap")}</option>
                            )}
                            {libraryMaps
                              .filter((mm) => mm.id !== docRef.current.id)
                              .map((mm) => (
                                <option key={mm.id} value={mm.id}>
                                  {mm.title || t("common.untitled")}
                                </option>
                              ))}
                          </select>
                        </div>
                      </>
                    ) : null}
                  </>
                );
              })()}
            </ContextMenu>
          ) : null}
          {/* Empty-pane right-click menu — the one canvas surface that did nothing on right-click. */}
          {paneMenu && !readOnly ? (
            <ContextMenu
              x={paneMenu.x}
              y={paneMenu.y}
              onClose={() => setPaneMenu(null)}
              menuAriaLabel={t("canvas.menu.canvasActions")}
              sheet={isMobile}
            >
              <MenuItem
                label={t("canvas.pane.addTopic")}
                onSelect={() => {
                  const at = screenToFlowPosition({ x: paneMenu.x, y: paneMenu.y });
                  apply(newFreeTopic("", undefined, at), true);
                }}
              />
              {getBranches().length ? (
                <MenuItem
                  label={t("canvas.menu.pasteBranches", { n: getBranches().length })}
                  onSelect={() => {
                    const clips = getBranches();
                    if (clips.length === 0) return;
                    // Drop each copied branch in as a floating topic (drilled in: under the branch's top
                    // topic), folded into one undo step.
                    const parent = drilledRoot();
                    const at = screenToFlowPosition({ x: paneMenu.x, y: paneMenu.y });
                    if (
                      !apply(
                        placePasted(
                          pasteBranches(docRef.current, parent, clips),
                          parent,
                          clips,
                          at,
                        ),
                      )
                    )
                      return;
                    const now = docRef.current;
                    const added = parent ? findAnyNode(now, parent)?.children : now.floatingTopics;
                    if (added?.length) tellIfHidden(added[added.length - 1].id);
                  }}
                />
              ) : null}
              <MenuSeparator />
              <MenuItem label={t("canvas.pane.fitToView")} onSelect={() => fitMap()} />
              <MenuItem
                label={t("canvas.pane.resetZoom")}
                onSelect={() =>
                  zoomTo(1, { duration: reducedMotionRef.current ? 0 : motion.dur.viewport })
                }
              />
            </ContextMenu>
          ) : null}
          {/* Right-click menu for a boundary / summary / callout overlay (recolour · shape · delete).
              The overlay was selected on open, so the selection-based ops target it. */}
          {overlayMenu && !readOnly ? (
            <ContextMenu
              x={overlayMenu.x}
              y={overlayMenu.y}
              onClose={() => setOverlayMenu(null)}
              menuAriaLabel={t("canvas.menu.overlayActions")}
              sheet={isMobile}
            >
              {(() => {
                const ov = overlayMenu.overlay;
                const recolour = (c: string) => {
                  withSelectedOverlay((s) => OVERLAY_OPS[s.kind].color(docRef.current, s, c));
                  fireSelectOverlay(ov);
                  setOverlayMenu(null);
                };
                const SHAPES = [
                  ["roundRect", "Rounded"],
                  ["rect", "Square"],
                  ["ellipse", "Ellipse"],
                  ["cloud", "Cloud"],
                  ["polygon", "Polygon"],
                ] as const;
                return (
                  <>
                    <MenuLabel>{t("canvas.shape.recolour")}</MenuLabel>
                    <div className="mm-menu-row">
                      {colors.strokeSwatches.map((c) => (
                        <button
                          key={c}
                          type="button"
                          className="mm-menu-chip"
                          aria-label={t("common.colourNamed", { colour: c })}
                          style={{ background: c, forcedColorAdjust: "none" }}
                          onClick={() => recolour(c)}
                        />
                      ))}
                      <button type="button" className="mm-menu-chip" onClick={() => recolour("")}>
                        {t("panel.default")}
                      </button>
                    </div>
                    {ov.kind === "boundary" ? (
                      <>
                        <MenuLabel>{t("panel.shape")}</MenuLabel>
                        <div className="mm-menu-row">
                          {SHAPES.map(([sh, lbl]) => (
                            <button
                              key={sh}
                              type="button"
                              className="mm-menu-chip"
                              onClick={() => {
                                withSelectedOverlay((s) =>
                                  setBoundaryShape(docRef.current, s.id, sh),
                                );
                                fireSelectOverlay(ov);
                                setOverlayMenu(null);
                              }}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                        <MenuLabel>{t("panel.outline")}</MenuLabel>
                        <div className="mm-menu-row">
                          {(["solid", "dashed", "dotted"] as const).map((d) => (
                            <button
                              key={d}
                              type="button"
                              className="mm-menu-chip"
                              onClick={() => {
                                withSelectedOverlay((s) =>
                                  setBoundaryDash(docRef.current, s.id, d),
                                );
                                fireSelectOverlay(ov);
                                setOverlayMenu(null);
                              }}
                            >
                              {d}
                            </button>
                          ))}
                        </div>
                      </>
                    ) : null}
                    <MenuSeparator />
                    <MenuItem
                      label={t("common.delete")}
                      danger
                      onSelect={() => {
                        deleteSelectedOverlay();
                        setOverlayMenu(null);
                      }}
                    />
                  </>
                );
              })()}
            </ContextMenu>
          ) : null}
          {linkingFrom ? (
            <div
              style={{
                position: "absolute",
                top: 8,
                left: "50%",
                transform: "translateX(-50%)",
                zIndex: 20,
                padding: "5px 12px",
                background: `var(--mm-root-bg, ${colors.menu.linkBg})`,
                color: `var(--mm-root-color, ${colors.menu.linkColor})`,
                borderRadius: 8,
                font: "13px system-ui, sans-serif",
                boxShadow: "0 2px 10px #0004",
                pointerEvents: "none",
              }}
            >
              {t("canvas.hint.clickTargetToLink")}
            </div>
          ) : null}
        </section>
      </LinkEditContext.Provider>
    </EditingContext.Provider>
  );
}

export function FlowMindMap(props: MindMapProps) {
  return (
    <ReactFlowProvider>
      <FlowInner key={props.doc.id} {...props} />
    </ReactFlowProvider>
  );
}
