import { type ReactNode, useState } from "react";
import { t } from "../../i18n/registry";
import "./messages";
import { NodeToolbar, Position, useStore } from "@xyflow/react";
import { CategoryPicker } from "../../components/CategoryPicker";
import { EditorIcon, type EditorIconName } from "../../components/EditorIcons";
import { keepFocus } from "../../design/keepFocus";
import { colors } from "../../design/tokens";
import type { MindMapDoc } from "../../model/types";
import { nodePriority } from "../../priority";
import { popoverAlign, popoverShift } from "./nodeChrome";
import { findAnyNode, selectionFields, selectionMarkers } from "./ops";

const BELOW = 26; // under a topic: clear of its ＋
// Upper bound on the bar's width (touch: 8 buttons × 41px + padding) — only used to decide whether a
// centred bar would overflow the pane, so erring wide just anchors a little earlier.
const BAR_W_MAX = 340;
// The same for its height, closed and with the categories open.
const BAR_H = 52;
const BAR_H_OPEN = 170;

/** The NodeToolbar alignment, shift and side that keep the bar inside the pane (see popoverAlign). A stable string,
 *  so pan/zoom only re-renders the popover when the answer actually flips. */
function useBarPlace(nodeId: string, height: number) {
  return useStore(
    (s): `${"start" | "center" | "end"} ${number} ${Position.Top | Position.Bottom}` => {
      const n = s.nodeLookup.get(nodeId);
      if (!n) return `center 0 ${Position.Top}`;
      const [tx, ty, zoom] = s.transform;
      const left = n.internals.positionAbsolute.x * zoom + tx;
      const right = left + (n.measured?.width ?? 0) * zoom;
      const at = [left, right, s.width, BAR_W_MAX] as const;
      const top = n.internals.positionAbsolute.y * zoom + ty;
      const bottom = top + (n.measured?.height ?? 0) * zoom;
      const under = bottom > 0 && top < height && bottom + height + BELOW < s.height;
      const side = under ? Position.Bottom : Position.Top;
      return `${popoverAlign(...at)} ${popoverShift(...at)} ${side}`;
    },
  );
}

/** One button in the inline node popover (the on-selection quick-action toolbar). Renders an
 *  EditorIcon, or a text `glyph` (emoji) for actions with no icon in the set (e.g. priority ⚑). */
function PopBtn({
  icon,
  glyph,
  label,
  active,
  expanded,
  danger,
  touchOnly,
  onClick,
}: {
  icon?: EditorIconName;
  glyph?: string;
  label: string;
  active?: boolean;
  /** For a button that opens a panel: its open state (aria-expanded). */
  expanded?: boolean;
  danger?: boolean;
  /** Shown only on a coarse pointer (CSS) — for actions a mouse already has on the node itself. */
  touchOnly?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`mm-pop-btn${touchOnly ? " mm-pop-touch" : ""} nodrag nopan`}
      title={label}
      aria-label={label}
      aria-pressed={expanded === undefined ? active : undefined}
      aria-expanded={expanded}
      onClick={onClick}
      style={{
        width: 30,
        height: 30,
        borderRadius: 7,
        border: "none",
        background: active ? colors.accentTint : "transparent",
        cursor: "pointer",
        color: danger ? colors.danger : active ? colors.accentInk : colors.muted,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: glyph ? 15 : undefined,
        lineHeight: 1,
      }}
    >
      {glyph ?? (icon ? <EditorIcon name={icon} size={16} /> : null)}
    </button>
  );
}

/** Inline contextual popover — quick actions above the selected node: Collapse / expand (when the node
 *  has children) and "More…", which opens the full right-click menu at the node so Rename / Delete / Add
 *  callout / roll-up etc. are all one click away without right-clicking (C6 — friendlier on trackpad +
 *  touch). Node-tracked via React Flow's NodeToolbar so it stays put through pan/zoom; hidden while the
 *  node is being inline-edited. Canvas-only (never exported). */
export function NodePopover({
  selectedId,
  selectedIds,
  editingId,
  doc,
  onToggleCollapse,
  canCollapse,
  onOpenNote,
  onSetPriority,
  onSetGroupMarker,
  onStartLink,
  onMore,
  onAddChild,
  onAddSibling,
  onOpenInfo,
}: {
  selectedId: string | null;
  /** All selected topics, when there are several: the ⚑ rows show and set the values of them all. */
  selectedIds?: ReadonlySet<string>;
  editingId: string | null;
  doc: MindMapDoc;
  onAddChild: (id: string) => void;
  onAddSibling: (id: string) => void;
  /** Open the inspector for the selection (it no longer opens on every click). */
  onOpenInfo: () => void;
  onToggleCollapse: (id: string) => void;
  /** False for the top topic of a drilled-in branch, which is always shown open. */
  canCollapse: boolean;
  onOpenNote: (id: string) => void;
  /** The ⚑ categories panel: set / clear the priority of every selected topic (keeping a 1️⃣–9️⃣ marker
   *  in step)… */
  onSetPriority: (priority: number | undefined) => void;
  /** …and their Status / Mood / Vote marker. */
  onSetGroupMarker: (group: string, marker: string | undefined) => void;
  onStartLink: (id: string) => void;
  onMore: (id: string) => void;
}) {
  // ⚑ opens the category rows under the bar (#196). Remembered per topic, so selecting another topic
  // closes it again.
  const [categoriesFor, setCategoriesFor] = useState<string | null>(null);
  if (!selectedId || editingId === selectedId) return null;
  const sid = selectedId;
  const sel = findAnyNode(doc, sid);
  const hasKids = (sel?.children?.length ?? 0) > 0;
  const hasNote = !!sel?.note?.trim();
  const priority = sel ? nodePriority(sel) : undefined;
  const categoriesOpen = categoriesFor === sid;
  const isRoot = sid === doc.root.id;
  const several = categoriesOpen && selectedIds && selectedIds.size > 1 ? selectedIds : null;
  const markers = several ? selectionMarkers(doc, several) : null;
  return (
    <AlignedToolbar nodeId={sid} height={categoriesOpen ? BAR_H_OPEN : BAR_H}>
      {/* The transient contextual action bar (UI-3): the high-value per-node edits surface here on
          selection — note / priority / link — replacing the hover pill that used to pop in over the
          node. Add child/sibling are the on-node ＋ affordances for a mouse; on touch those would cover
          the label, so the bar carries them instead (touch-only, CSS-gated). Rename / Delete / markers
          etc. live behind "More…". Node-tracked via NodeToolbar so it stays put through pan/zoom. */}
      <div
        className="nodrag nopan"
        onKeyDownCapture={keepFocus}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !categoriesOpen) return;
          e.stopPropagation();
          setCategoriesFor(null);
          e.currentTarget.querySelector<HTMLElement>("[aria-expanded]")?.focus();
        }}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 4,
          background: colors.white,
          border: `1px solid ${colors.border}`,
          borderRadius: 11,
          padding: 4,
          // Themed elevation so the action bar's shadow follows light/dark (was a fixed light shadow).
          boxShadow: "var(--ed-shadow-pop, 0 10px 30px rgba(40,30,16,0.18))",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 1 }}>
          <PopBtn
            icon="plus"
            label={t("canvas.menu.addChild")}
            touchOnly
            onClick={() => onAddChild(sid)}
          />
          {isRoot ? null : (
            <PopBtn
              glyph="↵"
              label={t("canvas.menu.addSibling")}
              touchOnly
              onClick={() => onAddSibling(sid)}
            />
          )}
          <PopBtn
            icon="note"
            label={hasNote ? t("canvas.openNote") : t("canvas.menu.addNote")}
            active={hasNote}
            onClick={() => onOpenNote(sid)}
          />
          <PopBtn
            glyph="⚑"
            label={t("canvas.categories")}
            active={categoriesOpen}
            expanded={categoriesOpen}
            onClick={() => setCategoriesFor(categoriesOpen ? null : sid)}
          />
          <PopBtn icon="link" label={t("canvas.menu.linkTo")} onClick={() => onStartLink(sid)} />
          {hasKids && canCollapse ? (
            <PopBtn
              icon="minus"
              label={t("canvas.menu.collapseExpand")}
              onClick={() => onToggleCollapse(sid)}
            />
          ) : null}
          <PopBtn glyph="ⓘ" label={t("panel.topicInfo")} onClick={onOpenInfo} />
          <PopBtn icon="dots" label={t("canvas.moreActions")} onClick={() => onMore(sid)} />
        </div>
        {categoriesOpen ? (
          <div style={{ borderTop: `1px solid ${colors.border}`, padding: "6px 4px 2px" }}>
            <CategoryPicker
              compact
              priority={priority}
              onPriority={onSetPriority}
              priorityMixed={!!several && selectionFields(doc, several).mixed.priority}
              active={markers ? markers.all : sel?.icons}
              partial={markers?.some}
              onMarker={onSetGroupMarker}
            />
          </div>
        ) : null}
      </div>
    </AlignedToolbar>
  );
}

function AlignedToolbar({
  nodeId,
  height,
  children,
}: { nodeId: string; height: number; children: ReactNode }) {
  const [align, shift, side] = useBarPlace(nodeId, height).split(" ") as [
    "start" | "center" | "end",
    string,
    Position,
  ];
  return (
    <NodeToolbar
      nodeId={nodeId}
      isVisible
      position={side}
      offset={side === Position.Top ? 10 : BELOW}
      align={align}
      style={{ translate: `${shift}px` }}
    >
      {children}
    </NodeToolbar>
  );
}
