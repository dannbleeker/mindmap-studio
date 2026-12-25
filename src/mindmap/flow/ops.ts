import { findPattern } from "../../findPattern";
import { compareText } from "../../i18n/registry";
import { markerGroupOf, toggleMarkerInList } from "../../icons";
import { isDangerousUrl, withScheme } from "../../io/urlSafety";
import { relinkTopics } from "../../model/topicLinks";
import type {
  BackdropKind,
  Boundary,
  BranchGrowth,
  Callout,
  CanvasShape,
  CanvasShapeKind,
  ConditionalRule,
  CrossLink,
  FontScale,
  MapAttachment,
  MapImage,
  MapNode,
  MindMapDoc,
  NodeStyle,
  NumberStyle,
  SlideRef,
  TaskInfo,
} from "../../model/types";
import { nodePriority, withPriorityIcon } from "../../priority";
import { nodeProgress } from "../../progress";
import { dropTagColor, renameTagInRules } from "../../tagColors";
import { addDaysISO } from "../../taskDate";
import type { SelectionFields } from "../contract";
import { isBoldTopic, resolveLevelBox } from "./levelBox";
import { walkTree } from "./nodeWalk";
import { isGeometric } from "./shapes";

// Pure tree-edit transforms on the canonical MindMapDoc. Each returns a NEW doc (the input
// is never mutated) plus, where relevant, the id to select next. This is the model-first
// heart of the React Flow editor: keyboard/drag/handle edits all run through these, then the
// canvas re-projects + re-lays-out from the result — so the model is always the source of
// truth (which also makes snapshot undo trivially correct). Fully unit-tested.

export interface OpResult {
  doc: MindMapDoc;
  /** The node to select/edit after the op (when the op implies one). */
  selectId?: string;
}

function makeId(): string {
  const c = globalThis.crypto;
  return c?.randomUUID
    ? c.randomUUID()
    : `n-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

// The ONE clock the ops use to stamp node timestamps (createdAt/modifiedAt). Hidden behind a seam —
// like makeId hides crypto — so tests can freeze it (`__setOpsClock`) and stay deterministic.
let opsClock = () => Date.now();
/** Test-only: inject a fixed clock so timestamp-stamping ops are deterministic. */
export function __setOpsClock(fn: () => number): void {
  opsClock = fn;
}
/** Test-only: restore the real clock. */
export function __resetOpsClock(): void {
  opsClock = () => Date.now();
}

/** Stamp a freshly-born node: createdAt = modifiedAt = t. */
function birth(n: MapNode, t: number): void {
  n.createdAt = t;
  n.modifiedAt = t;
}
/** Mark a node content-edited at t (backfilling createdAt for pre-timestamp nodes). */
function touch(n: MapNode, t: number): void {
  if (n.createdAt === undefined) n.createdAt = t;
  n.modifiedAt = t;
}

/** Whether two values of a map say the same, apart from when a topic was last touched. */
export function sameContent(a: unknown, b: unknown): boolean {
  // A switch that is off reads the same as one that was never set.
  if (Object.is(a === false ? undefined : a, b === false ? undefined : b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every(
    (key) => key === "createdAt" || key === "modifiedAt" || sameContent(x[key], y[key]),
  );
}

interface Located {
  node: MapNode;
  parent: MapNode | null;
  index: number;
}

/** Find a node (and its parent + sibling index) in a tree. */
function locate(root: MapNode, id: string): Located | null {
  if (root.id === id) return { node: root, parent: null, index: -1 };
  const walk = (parent: MapNode): Located | null => {
    for (let i = 0; i < parent.children.length; i++) {
      const child = parent.children[i];
      if (child.id === id) return { node: child, parent, index: i };
      const found = walk(child);
      if (found) return found;
    }
    return null;
  };
  return walk(root);
}

function isDescendant(node: MapNode, id: string): boolean {
  return node.children.some((c) => c.id === id || isDescendant(c, id));
}

/** Find a node by id (read-only convenience). */
export function findNode(doc: MindMapDoc, id: string): MapNode | null {
  return locate(doc.root, id)?.node ?? null;
}

/** A read-only "view" of the map re-rooted at `drillId` (drill-in / focus-on-topic): the drilled node
 *  becomes the root (expanded), and the map-level overlays are dropped while drilled (they reference
 *  the wider map). Returns the doc UNCHANGED when there's no/invalid drill or it targets the real root,
 *  so callers can use it unconditionally. Pure — edits still run against the full doc, so drilling is a
 *  pure view transform (no model split, no merge-back). */
export function viewDoc(doc: MindMapDoc, drillId: string | null | undefined): MindMapDoc {
  if (!drillId || drillId === doc.root.id) return doc;
  const node = findAnyNode(doc, drillId);
  if (!node) return doc;
  return {
    ...doc,
    root: { ...node, collapsed: false },
    links: [],
    boundaries: [],
    summaries: [],
    floatingTopics: [],
    shapes: [],
    backdrop: undefined,
  };
}

/** The ancestor chain (root → parent, excluding the node itself) and depth of a node in the central
 *  tree; depth 0 = the root. Returns null if the id isn't in the central tree (e.g. a floating
 *  topic). Pure — feeds the inspector's breadcrumb + facts line. */
export function nodePath(
  doc: MindMapDoc,
  id: string,
): { ancestors: MapNode[]; depth: number } | null {
  const path: MapNode[] = [];
  const walk = (node: MapNode): boolean => {
    if (node.id === id) return true;
    for (const child of node.children) {
      path.push(node);
      if (walk(child)) return true;
      path.pop();
    }
    return false;
  };
  if (!walk(doc.root)) return null;
  return { ancestors: path, depth: path.length };
}

/** Find a node by id anywhere in the doc — the central tree OR inside a floating topic's subtree. */
export function findAnyNode(doc: MindMapDoc, id: string): MapNode | null {
  const inTree = locate(doc.root, id)?.node;
  if (inTree) return inTree;
  for (const f of doc.floatingTopics ?? []) {
    const found = locate(f, id)?.node;
    if (found) return found;
  }
  return null;
}

/** The parent node of `id` (the node whose children include it), or null when `id` is the central
 *  root, a floating top-level node, or not found — used to duplicate a branch as a sibling. */
export function findParent(doc: MindMapDoc, id: string): MapNode | null {
  const inTree = locate(doc.root, id);
  if (inTree) return inTree.parent;
  for (const f of doc.floatingTopics ?? []) {
    const found = locate(f, id);
    if (found) return found.parent;
  }
  return null;
}

/** Logical tree direction for arrow-key selection movement. */
export type SelectDir = "up" | "down" | "left" | "right";

/** The id selection should move to from `id` in a logical tree direction (arrow-key nav): left =
 *  parent, right = first child (unless collapsed), up = previous sibling, down = next sibling. Null
 *  when there's no target (root has no parent, a leaf / collapsed node no child, the ends of a sibling
 *  row). Topics that `shown` turns down (the filter hides them) are stepped over. Pure. */
export function nextSelectionId(
  doc: MindMapDoc,
  id: string,
  dir: SelectDir,
  shown: (id: string) => boolean = () => true,
): string | null {
  const loc = locateSib(doc, id);
  if (!loc) return null;
  const { node, parent, index } = loc;
  const first = (nodes: MapNode[]) => nodes.find((n) => shown(n.id))?.id ?? null;
  switch (dir) {
    case "left":
      return parent ? parent.id : null;
    case "right":
      return node.collapsed ? null : first(node.children);
    case "up":
      return parent ? first(parent.children.slice(0, index).reverse()) : null;
    case "down":
      return parent ? first(parent.children.slice(index + 1)) : null;
    default:
      return null;
  }
}

/** Summarise the task fields across a multi-node selection: a field is "mixed" when the selected
 *  nodes hold more than one distinct value for it. Lets the inspector blank-out + label a field as
 *  "Mixed" in bulk mode instead of showing (and silently overwriting from) the anchor's value. Pure;
 *  `count` reflects only ids that resolve to a node. `ruleStyle` gives what the map's rules style a
 *  topic with, below its own style. */
export function selectionFields(
  doc: MindMapDoc,
  ids: Iterable<string>,
  ruleStyle?: (id: string) => NodeStyle | undefined,
): SelectionFields {
  const progress = new Set<number | undefined>();
  const priority = new Set<number | undefined>();
  const start = new Set<string | undefined>();
  const due = new Set<string | undefined>();
  let count = 0;
  let bold = true;
  let boldByDefault = false;
  const mains = new Set([...doc.root.children, ...(doc.floatingTopics ?? [])].map((n) => n.id));
  for (const id of ids) {
    const node = findAnyNode(doc, id);
    if (!node) continue;
    count++;
    const style = { ...ruleStyle?.(id), ...node.style };
    const isRoot = id === doc.root.id;
    const geom = isGeometric(style.shape);
    const byDefault =
      isRoot || (mains.has(id) && resolveLevelBox({ isRoot, geom, depth: 1, style }).filledMain);
    if (byDefault) boldByDefault = true;
    if (!isBoldTopic(style.fontWeight, byDefault)) bold = false;
    progress.add(node.task?.progress);
    priority.add(nodePriority(node));
    start.add(node.task?.start);
    due.add(node.task?.due);
  }
  return {
    count,
    mixed: {
      progress: progress.size > 1,
      priority: priority.size > 1,
      start: start.size > 1,
      due: due.size > 1,
    },
    bold: bold && count > 0,
    boldByDefault,
  };
}

/** The central topic of the copy that a running `batch` works on: its edits all go into that one copy. */
let batchRoot: MapNode | null = null;

/** The copy of `doc` for an edit to change and return. */
const copyOf = (doc: MindMapDoc): MindMapDoc =>
  batchRoot && doc.root === batchRoot ? { ...doc } : structuredClone(doc);

/** Many edits as one, on one copy of the map: copying a big map for each topic of a big selection takes
 *  seconds. `edits` gets the copy and returns the result of the last edit, or the copy itself for none. */
function batch(doc: MindMapDoc, edits: (copy: MindMapDoc) => MindMapDoc): MindMapDoc {
  const copy = structuredClone(doc);
  batchRoot = copy.root;
  try {
    const next = edits(copy);
    batchRoot = null;
    return next === copy ? doc : regroup(doc, next);
  } finally {
    batchRoot = null;
  }
}

/** Boundaries and summaries follow a branch they hold all of: a topic that comes into it is taken in, one that
 *  leaves it is let go. A hand-picked selection that holds only some of a branch stays as it was picked.
 *  `after` is the map `before` became; a running `batch` does this once, at its end. */
function regroup(before: MindMapDoc, after: MindMapDoc): MindMapDoc {
  if (batchRoot || !(before.boundaries?.length || before.summaries?.length)) return after;
  const parentWas = new Map<string, string>();
  const note = (n: MapNode) => {
    for (const c of n.children) {
      parentWas.set(c.id, n.id);
      note(c);
    }
  };
  const tops = (doc: MindMapDoc) => [doc.root, ...(doc.floatingTopics ?? [])];
  for (const top of tops(before)) note(top);

  const follow = <T extends { id: string; nodeIds: string[] }>(
    were: T[] | undefined,
    are: T[] | undefined,
  ): T[] | undefined =>
    are?.map((group) => {
      const held = new Set(were?.find((g) => g.id === group.id)?.nodeIds);
      if (held.size === 0) return group; // new
      const whole = new Set<string>(); // the topics it held with everything under them
      const check = (n: MapNode): boolean => {
        const all = n.children.map(check).every(Boolean) && held.has(n.id);
        if (all) whole.add(n.id);
        return all;
      };
      for (const top of tops(before)) check(top);
      const now = new Set<string>();
      const walk = (n: MapNode, parent: { in: boolean; whole: boolean }) => {
        const partOfBranch = whole.has(parentWas.get(n.id) ?? "");
        const isIn = parent.whole || (held.has(n.id) && (parent.in || !partOfBranch));
        if (isIn) now.add(n.id);
        for (const c of n.children)
          walk(c, { in: isIn, whole: parent.whole || (isIn && whole.has(n.id)) });
      };
      for (const top of tops(after)) walk(top, { in: false, whole: false });
      const kept = group.nodeIds.filter((id) => now.has(id));
      return kept.length === group.nodeIds.length && now.size === kept.length
        ? group
        : { ...group, nodeIds: [...new Set([...kept, ...now])] };
    });
  after.boundaries = follow(before.boundaries, after.boundaries);
  after.summaries = follow(before.summaries, after.summaries);
  return after;
}

/** Every topic by its id, the first holder of one. */
function topicsById(doc: MindMapDoc): Map<string, MapNode> {
  const byId = new Map<string, MapNode>();
  const walk = (n: MapNode) => {
    if (!byId.has(n.id)) byId.set(n.id, n);
    n.children.forEach(walk);
  };
  walk(doc.root);
  doc.floatingTopics?.forEach(walk);
  return byId;
}

/** Partition a string-set field (icons/tags) across a selection into the values present on EVERY
 *  resolved node (`all`) vs only SOME (`some`, excluding `all`). Drives the inspector's tri-state
 *  bulk markers/tags. Pure + deterministic (sorted); ids that don't resolve are skipped. */
function selectionSets(
  doc: MindMapDoc,
  ids: Iterable<string>,
  pick: (n: MapNode) => string[] | undefined,
): { all: string[]; some: string[] } {
  let resolved = 0;
  const byId = topicsById(doc);
  const count = new Map<string, number>();
  for (const id of ids) {
    const node = byId.get(id);
    if (!node) continue;
    resolved++;
    for (const v of new Set(pick(node) ?? [])) count.set(v, (count.get(v) ?? 0) + 1);
  }
  const all: string[] = [];
  const some: string[] = [];
  for (const [k, c] of count) (resolved > 0 && c === resolved ? all : some).push(k);
  all.sort(compareText);
  some.sort(compareText);
  return { all, some };
}

/** Markers (icons) on ALL vs SOME of the selection — the inspector's tri-state bulk markers. */
export function selectionMarkers(
  doc: MindMapDoc,
  ids: Iterable<string>,
): {
  all: string[];
  some: string[];
} {
  return selectionSets(doc, ids, (n) => n.icons);
}

/** Tags on ALL vs SOME of the selection — the inspector's tri-state bulk tags. */
export function selectionTags(
  doc: MindMapDoc,
  ids: Iterable<string>,
): {
  all: string[];
  some: string[];
} {
  return selectionSets(doc, ids, (n) => n.tags);
}

/** Tri-state bulk marker toggle: if EVERY resolved selected node already carries `icon`, remove it
 *  from all; otherwise add it to every node that lacks it. Folds the single-node toggleIcon (so the
 *  cleared-to-undefined + timestamp invariants hold) into ONE new doc — a single undo step. */
export function bulkToggleIcon(doc: MindMapDoc, ids: Iterable<string>, icon: string): OpResult {
  const byId = topicsById(doc);
  const idList = [...new Set(ids)].filter((id) => byId.has(id));
  const has = (id: string) => (byId.get(id)?.icons ?? []).includes(icon);
  const allHave = idList.every(has);
  // remove-from-all → toggle the nodes that have it; add-to-all → toggle the nodes that lack it.
  const change = allHave ? idList : idList.filter((id) => !has(id));
  return applyAcrossIds(doc, change, (d, id) => toggleIcon(d, id, icon));
}

/** Tri-state bulk tag toggle (same semantics as bulkToggleIcon), folding setTags per node. Adding it takes the
 *  place of the same tag in other capitals. */
export function bulkToggleTag(doc: MindMapDoc, ids: Iterable<string>, tag: string): OpResult {
  const byId = topicsById(doc);
  const idList = [...new Set(ids)].filter((id) => byId.has(id));
  const tagsOf = (id: string) => byId.get(id)?.tags ?? [];
  const allHave = idList.every((id) => tagsOf(id).includes(tag));
  const change = allHave ? idList : idList.filter((id) => !tagsOf(id).includes(tag));
  return applyAcrossIds(doc, change, (d, id) =>
    setTags(
      d,
      id,
      allHave
        ? tagsOf(id).filter((t) => t !== tag)
        : [...tagsOf(id).filter((t) => t.toLowerCase() !== tag.toLowerCase()), tag],
    ),
  );
}

// --- structural edits ------------------------------------------------------

/** A node plus the array it lives in — the central tree's `parent.children`, or `doc.floatingTopics`
 *  for a top-level floating topic. `parent` is the MapNode parent (null for a top-level floating topic
 *  or the root); `container` is null only for the root (which lives in no array). Lets the structural
 *  ops treat floating topics — and the nodes nested inside them — as first-class. */
interface SibLoc {
  node: MapNode;
  parent: MapNode | null;
  container: MapNode[] | null;
  index: number;
}
function locateSib(doc: MindMapDoc, id: string): SibLoc | null {
  const t = locate(doc.root, id);
  if (t)
    return {
      node: t.node,
      parent: t.parent,
      container: t.parent ? t.parent.children : null,
      index: t.index,
    };
  const floats = doc.floatingTopics;
  if (floats) {
    for (let i = 0; i < floats.length; i++) {
      if (floats[i].id === id)
        return { node: floats[i], parent: null, container: floats, index: i };
      const sub = locate(floats[i], id);
      if (sub?.parent)
        return {
          node: sub.node,
          parent: sub.parent,
          container: sub.parent.children,
          index: sub.index,
        };
    }
  }
  return null;
}

/** Add an empty sibling after `id` (the root gets a child, having no sibling). Floating-aware: the
 *  sibling of a top-level floating topic is a new floating topic. */
export function addSibling(doc: MindMapDoc, id: string): OpResult {
  const next = copyOf(doc);
  const loc = locateSib(next, id);
  if (!loc) return { doc };
  if (!loc.container) return addChild(doc, id); // the root has no siblings
  const sib: MapNode = { id: makeId(), topic: "", children: [] };
  birth(sib, opsClock());
  loc.container.splice(loc.index + 1, 0, sib);
  return { doc: regroup(doc, next), selectId: sib.id };
}

/** Append an empty child to `id` and expand it (works on a floating topic too). */
export function addChild(doc: MindMapDoc, id: string): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node) return { doc };
  const child: MapNode = { id: makeId(), topic: "", children: [] };
  birth(child, opsClock());
  node.children.push(child);
  node.collapsed = false;
  return { doc: regroup(doc, next), selectId: child.id };
}

/** Move `id` up to be a sibling of its parent. For a direct child of a top-level floating topic this
 *  promotes it to its own top-level floating topic. No-op for the root, a top-level floating topic, or
 *  a direct child of the root (nowhere higher to go). */
export function outdent(doc: MindMapDoc, id: string): OpResult {
  const next = copyOf(doc);
  const loc = locateSib(next, id);
  if (!loc || !loc.parent || !loc.container) return { doc };
  const grand = locateSib(next, loc.parent.id);
  if (!grand || !grand.container) return { doc };
  loc.container.splice(loc.index, 1);
  grand.container.splice(grand.index + 1, 0, loc.node);
  return { doc: regroup(doc, next), selectId: loc.node.id };
}

/** Move `id` under its previous sibling (no-op if it's the first child). Floating-aware: a top-level
 *  floating topic indents under the previous floating topic. */
export function indent(doc: MindMapDoc, id: string): OpResult {
  const next = copyOf(doc);
  const loc = locateSib(next, id);
  if (!loc || !loc.container || loc.index === 0) return { doc };
  const prev = loc.container[loc.index - 1];
  loc.container.splice(loc.index, 1);
  prev.children.push(loc.node);
  prev.collapsed = false;
  return { doc: regroup(doc, next), selectId: loc.node.id };
}

/** The movable part of a multi-selection: maximal branches only (a selected child travels with its
 *  selected ancestor), in document order rather than the order they were clicked. */
export function orderedBranches(doc: MindMapDoc, ids: Iterable<string>): string[] {
  const wanted = new Set(maximalBranchIds(doc, [...ids]));
  const out: string[] = [];
  const walk = (n: MapNode) => {
    if (wanted.has(n.id)) out.push(n.id);
    for (const c of n.children) walk(c);
  };
  walk(doc.root);
  for (const f of doc.floatingTopics ?? []) walk(f);
  return out;
}

/** `indent` over a multi-selection (one undo step). */
export function indentSelection(doc: MindMapDoc, ids: Iterable<string>): OpResult {
  return applyAcrossIds(doc, orderedBranches(doc, ids), indent);
}

/** `outdent` over a multi-selection (one undo step). Each branch lands right after its old parent, so
 *  taking them last-first keeps the siblings in order. */
export function outdentSelection(doc: MindMapDoc, ids: Iterable<string>): OpResult {
  return applyAcrossIds(doc, orderedBranches(doc, ids).reverse(), outdent);
}

/** Swap `id` with its previous/next sibling (reorder among siblings), of those that `counts` lets through.
 *  No-op at an end. Floating-aware. */
export function moveSibling(
  doc: MindMapDoc,
  id: string,
  dir: "up" | "down",
  counts: (sibling: string) => boolean = () => true,
): OpResult {
  const next = copyOf(doc);
  const loc = locateSib(next, id);
  if (!loc || !loc.container) return { doc };
  const sibs = loc.container;
  const step = dir === "up" ? -1 : 1;
  let j = loc.index + step;
  while (sibs[j] && !counts(sibs[j].id)) j += step;
  if (j < 0 || j >= sibs.length) return { doc };
  [sibs[loc.index], sibs[j]] = [sibs[j], sibs[loc.index]];
  return { doc: next, selectId: loc.node.id };
}

export type SortKey = "alpha" | "priority" | "due" | "progress";

/** Reorder a node's direct children by a key (stable on ties): A→Z by topic, priority (1 = highest,
 *  first), due date (earliest first), or progress (least-done first). Unset task fields sort last. */
export function sortChildren(doc: MindMapDoc, id: string, by: SortKey): OpResult {
  const probe = findAnyNode(doc, id);
  if (!probe || probe.children.length < 2) return { doc };
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node) return { doc };
  const rank = (c: MapNode): number | string => {
    if (by === "priority") return nodePriority(c) ?? Number.POSITIVE_INFINITY;
    if (by === "due") return c.task?.due ?? "￿"; // undated → after every ISO date
    return nodeProgress(c)?.progress ?? Number.POSITIVE_INFINITY; // as its badge shows; no task → last
  };
  node.children = node.children
    .map((c, i) => [c, i, by === "alpha" ? "" : rank(c)] as const)
    .sort((a, b) => {
      if (by === "alpha") return compareText(a[0].topic, b[0].topic) || a[1] - b[1];
      if (a[2] < b[2]) return -1;
      if (a[2] > b[2]) return 1;
      return a[1] - b[1]; // stable: preserve original order within equal ranks
    })
    .map(([c]) => c);
  return { doc: next, selectId: id };
}

/** Filter a selection to its "maximal" branch roots: drop the central root, and drop any id nested
 *  inside another selected id (so selecting a branch + one of its descendants copies just the branch).
 *  Order-preserving. Used by the multi-branch clipboard. */
export function maximalBranchIds(doc: MindMapDoc, ids: string[]): string[] {
  // Drop the central root first so it can't swallow every other selection (it contains them all).
  const candidates = new Set(ids.filter((id) => id !== doc.root.id));
  const nested = new Set<string>();
  const walk = (n: MapNode, inside: boolean): void => {
    if (inside) nested.add(n.id);
    for (const c of n.children) walk(c, inside || candidates.has(n.id));
  };
  walk(doc.root, false);
  for (const f of doc.floatingTopics ?? []) walk(f, false);
  return ids.filter((id) => candidates.has(id) && !nested.has(id));
}

/** Remove a node's subtree; prune dangling links/boundaries; select a neighbour. Works on a central-tree
 *  node, a top-level floating topic, or a node nested inside one. No-op for the root. */
export function deleteNode(doc: MindMapDoc, id: string): OpResult {
  const probe = locateSib(doc, id);
  if (!probe || !probe.container) return { doc }; // can't delete the root
  const next = copyOf(doc);
  const loc = locateSib(next, id);
  if (!loc || !loc.container) return { doc };
  const container = loc.container;
  container.splice(loc.index, 1);
  const selectId = container[loc.index]?.id ?? container[loc.index - 1]?.id ?? loc.parent?.id;
  // Drop an emptied floatingTopics array so a cleared map stays lossless.
  if (loc.parent === null && next.floatingTopics && next.floatingTopics.length === 0)
    next.floatingTopics = undefined;

  const removed = new Set<string>();
  const collect = (n: MapNode) => {
    removed.add(n.id);
    for (const c of n.children) collect(c);
  };
  collect(loc.node);
  dropReferences(next, removed);
  return { doc: next, selectId };
}

/** Take the topics in `gone` out of the relationships, boundaries and summaries of `next`, in place. */
function dropReferences(next: MindMapDoc, gone: Set<string>): void {
  if (next.links) next.links = next.links.filter((l) => !gone.has(l.from) && !gone.has(l.to));
  if (next.boundaries) {
    const kept = next.boundaries
      .map((b) => ({ ...b, nodeIds: b.nodeIds.filter((nid) => !gone.has(nid)) }))
      .filter((b) => b.nodeIds.length > 0);
    next.boundaries = kept.length > 0 ? kept : undefined;
  }
  if (next.summaries) {
    const kept = next.summaries
      .map((s) => ({ ...s, nodeIds: s.nodeIds.filter((nid) => !gone.has(nid)) }))
      .filter((s) => s.nodeIds.length > 0);
    next.summaries = kept.length > 0 ? kept : undefined;
  }
}

/** Delete every node in `ids` (and their subtrees) as ONE edit. A node that's a descendant of another
 *  selected node is absorbed — only the maximal selected subtrees are removed — so deleting a parent
 *  together with one of its children counts (and re-selects) once. The root is never deleted. Returns
 *  the new doc, a surviving node to select, and how many top-level topics were removed. */
export function deleteNodes(doc: MindMapDoc, ids: string[]): OpResult & { removed: number } {
  // Only ids whose subtree isn't already covered by another selected id. The central root can't be
  // deleted, so it doesn't absorb its (every) descendant: root + a child still deletes the child.
  let removed = 0;
  let selectId: string | undefined;
  const next = batch(doc, (copy) => {
    let d = copy;
    for (const id of maximalBranchIds(doc, ids)) {
      const r = deleteNode(d, id);
      if (r.doc === d) continue;
      d = r.doc;
      removed += 1;
      selectId = r.selectId;
    }
    return d;
  });
  // A neighbour we picked may itself have been removed by a later id — fall back to the root.
  if (selectId && !findAnyNode(next, selectId)) selectId = next.root.id;
  return { doc: next, selectId, removed };
}

/** Locate a node ANYWHERE it can be reparented from — the central tree, a top-level floating topic,
 *  or a node nested inside a floating topic's subtree — and return a `remove()` that detaches it from
 *  whichever container holds it. Null for the root (no parent to detach from) or an unknown id. */
function locateRemovable(
  doc: MindMapDoc,
  id: string,
): { node: MapNode; remove: () => void } | null {
  const inTree = locate(doc.root, id);
  if (inTree?.parent) {
    const { parent, index } = inTree;
    return { node: inTree.node, remove: () => parent.children.splice(index, 1) };
  }
  if (inTree) return null; // the root itself — not reparentable
  const floats = doc.floatingTopics ?? [];
  const fi = floats.findIndex((f) => f.id === id);
  if (fi >= 0) return { node: floats[fi], remove: () => floats.splice(fi, 1) };
  for (const f of floats) {
    const sub = locate(f, id);
    if (sub?.parent) {
      const { parent, index } = sub;
      return { node: sub.node, remove: () => parent.children.splice(index, 1) };
    }
  }
  return null;
}

/** Move a subtree under a new parent (guards against cycles). Works across the tree/floating boundary:
 *  a floating topic can be dragged INTO the tree (or under another floating topic), and a tree node onto
 *  a floating topic — the drag UI already resolves floating nodes as drop targets, so this op must too. */
export function reparent(
  doc: MindMapDoc,
  id: string,
  newParentId: string,
  index?: number,
): OpResult {
  if (id === newParentId) return { doc };
  const next = copyOf(doc);
  const src = locateRemovable(next, id);
  const destParent = findAnyNode(next, newParentId);
  if (!src || !destParent) return { doc };
  if (isDescendant(src.node, newParentId)) return { doc }; // would create a cycle
  src.remove();
  const at = index ?? destParent.children.length;
  destParent.children.splice(at, 0, src.node);
  destParent.collapsed = false;
  // A floating topic moved into the tree empties the array; drop it so the doc stays clean (lossless).
  if (next.floatingTopics && next.floatingTopics.length === 0) next.floatingTopics = undefined;
  return { doc: regroup(doc, next), selectId: id };
}

/** Reorder / restructure from an outline or canvas drag: place `dragId` relative to
 *  `targetId` — `before` it, `after` it, or as its last `child`. Guards self-drops + cycles; a no-op
 *  (same doc) when an id is missing, the root is dragged, or the target is the dragged node's own
 *  descendant. Either id may sit inside a floating topic's subtree; a top-level floating topic is
 *  positioned freely, so before/after one is a no-op too. */
export function moveInTree(
  doc: MindMapDoc,
  dragId: string,
  targetId: string,
  where: "before" | "after" | "child",
): OpResult {
  if (dragId === targetId) return { doc };
  const next = copyOf(doc);
  const src = locateRemovable(next, dragId);
  if (!src) return { doc }; // missing, or the root itself (not reparentable)
  if (isDescendant(src.node, targetId)) return { doc }; // would create a cycle
  if (where === "child") {
    const dest = findAnyNode(next, targetId);
    if (!dest) return { doc };
    src.remove();
    dest.children.push(src.node);
    dest.collapsed = false;
  } else {
    const at = locateSib(next, targetId);
    if (!at || (at.container && !at.parent)) return { doc };
    src.remove();
    // Re-locate the target AFTER removal so the sibling index is correct (it may have shifted).
    const loc = locateSib(next, targetId);
    if (loc?.container) loc.container.splice(loc.index + (where === "after" ? 1 : 0), 0, src.node);
    else next.root.children.push(src.node); // target is the root — can't be a sibling; nest under it
  }
  touch(src.node, opsClock());
  if (next.floatingTopics && next.floatingTopics.length === 0) next.floatingTopics = undefined;
  return { doc: regroup(doc, next), selectId: dragId };
}

/** Group drag in tree mode: move every selected branch to `targetId` (as a child, or before/after the
 *  target) in ONE undo step. Rules that keep it safe:
 *   • the root is never moved;
 *   • a selected node nested under another selected node moves WITH its ancestor (excluded here), so we
 *     don't double-move it;
 *   • moveInTree's own cycle guard rejects moving a node into its own subtree (e.g. dropping onto a
 *     selected member), so those simply no-op.
 *  The moved branches keep their document order; `dragId` (the grabbed node) stays selected. Pure. */
export function moveSelectionInTree(
  doc: MindMapDoc,
  ids: string[],
  dragId: string,
  targetId: string,
  where: "before" | "after" | "child",
): OpResult {
  const next = batch(doc, (copy) => {
    let d = copy;
    let anchor = targetId;
    for (const id of orderedBranches(doc, ids)) {
      const moved = moveInTree(d, id, anchor, where).doc;
      if (moved === d) continue; // refused (e.g. into its own subtree)
      d = moved;
      // Each further branch goes after the previous one, not after the target again (that would reverse
      // them). "before" and "child" already append in order.
      if (where === "after") anchor = id;
    }
    return d;
  });
  return next === doc ? { doc } : { doc: next, selectId: dragId };
}

/** Fold a per-node op across `ids` into ONE OpResult (one undo step) — the value-setting bulk edits
 *  (priority / branch colour) over a multi-selection, and indentSelection / outdentSelection.
 *  Returns the input doc unchanged when nothing changed. Pure. */
export function applyAcrossIds(
  doc: MindMapDoc,
  ids: Iterable<string>,
  op: (d: MindMapDoc, id: string) => OpResult,
): OpResult {
  return {
    doc: batch(doc, (copy) => {
      let next = copy;
      for (const id of ids) next = op(next, id).doc;
      return next;
    }),
  };
}

// --- content edits ---------------------------------------------------------

/** Set a node's topic text (renaming the root also updates the doc title). */
export function setTopic(doc: MindMapDoc, id: string, topic: string): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node) return { doc };
  // The formatted version is what the canvas draws, so a plain rename must drop the old one.
  if (node.topic !== topic) node.topicRich = undefined;
  node.topic = topic;
  if (id === next.root.id) next.title = topic || next.title; // only the real root drives the doc title
  touch(node, opsClock());
  return { doc: next };
}

/**
 * Set a node's rich-text topic. `rich` is already-sanitised inline HTML (or undefined when the
 * text carries no formatting); `plain` is its plain-text form, stored on `topic` as the fallback.
 * Pure — the caller (a browser context) does the DOM sanitising, so this stays node-testable.
 */
export function setTopicRich(
  doc: MindMapDoc,
  id: string,
  rich: string | undefined,
  plain: string,
): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node) return { doc };
  node.topic = plain;
  node.topicRich = rich || undefined;
  if (id === next.root.id) next.title = plain || next.title; // only the real root drives the doc title
  touch(node, opsClock());
  return { doc: next };
}

/** Open every folded topic above `id`, so that it is drawn. Same doc if none is. */
export function unfoldTo(doc: MindMapDoc, id: string): MindMapDoc {
  const next = copyOf(doc);
  let changed = false;
  const walk = (n: MapNode): boolean => {
    if (n.id === id) return true;
    if (!n.children.some(walk)) return false;
    if (n.collapsed) changed = true;
    n.collapsed = false;
    return true;
  };
  [next.root, ...(next.floatingTopics ?? [])].some(walk);
  return changed ? next : doc;
}

/** Toggle a node's collapsed state (no-op for a leaf). */
export function toggleCollapse(doc: MindMapDoc, id: string): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node || node.children.length === 0) return { doc };
  node.collapsed = !node.collapsed;
  return { doc: next };
}

/** Toggle a node's locked (pinned-in-place) flag. Any node can be locked; clears the flag rather than
 *  storing `false`. */
export function toggleLocked(doc: MindMapDoc, id: string): OpResult {
  return mutateAnyNode(doc, id, (n) => {
    n.locked = n.locked ? undefined : true;
  });
}

/** The topic at the top of what is shown: `top`, or the central one. */
const topOf = (doc: MindMapDoc, top?: string | null): MapNode =>
  (top && findAnyNode(doc, top)) || doc.root;

/** Collapse (false) or expand (true) every branch below the root. The root itself ends up open either way,
 *  and floating topics only take part in expanding. With `top`, the topic that is shown alone, only what is
 *  under that one. */
export function setAllExpanded(doc: MindMapDoc, expanded: boolean, top?: string | null): OpResult {
  const next = copyOf(doc);
  walkTree(topOf(next, top), (node, depth) => {
    if (depth > 0 && node.children.length > 0) node.collapsed = !expanded;
  });
  if (top) return { doc: next };
  next.root.collapsed = undefined;
  if (expanded)
    for (const f of next.floatingTopics ?? [])
      walkTree(f, (node) => {
        node.collapsed = undefined;
      });
  return { doc: next };
}

/** Isolate the branch containing `id`: collapse every *other* top-level branch and expand the path
 *  down to `id` so it's revealed — a fast "focus on this line" that stays editable in place (unlike
 *  drill-in, which re-roots the view). No-op when `id` is the root or isn't in the central tree. `top` as above. */
export function isolateBranch(doc: MindMapDoc, id: string, top?: string | null): OpResult {
  const path = nodePath(doc, id);
  if (!path || path.depth === 0) return { doc }; // root or not found
  const from = top ? path.ancestors.findIndex((a) => a.id === top) : 0;
  if (from < 0) return { doc };
  const below = path.ancestors.slice(from + 1);
  // The top branch this node lives under (or the node itself when it IS a top branch).
  const topId = below[0]?.id ?? id;
  // Every ancestor below the root + the node itself must be expanded so `id` is visible.
  const reveal = new Set([...below.map((a) => a.id), id]);
  const next = copyOf(doc);
  if (!top) next.root.collapsed = undefined;
  for (const child of topOf(next, top).children) {
    child.collapsed = child.id === topId ? undefined : true;
  }
  walkTree(next.root, (node) => {
    if (reveal.has(node.id)) node.collapsed = undefined;
  });
  return { doc: next, selectId: id };
}

/** Expand the central tree to `level` and collapse below it: a topic with children is collapsed iff
 *  its depth ≥ level (root = depth 0). Level 1 shows only the top branches (collapsed); higher levels
 *  reveal more tiers — MindManager's "detail level" control. `level` is clamped to ≥ 1. With `top`, the
 *  topic that is shown alone, it counts from there and leaves the rest of the map as it is. */
export function setExpandedToLevel(doc: MindMapDoc, level: number, top?: string | null): OpResult {
  const lvl = Math.max(1, Math.trunc(level));
  const next = copyOf(doc);
  walkTree(topOf(next, top), (node, depth) => {
    if (depth > 0 && node.children.length > 0) node.collapsed = depth >= lvl;
  });
  if (!top) next.root.collapsed = undefined;
  return { doc: next };
}

/** Set the note on a node (empty or whitespace-only clears it). */
export function setNote(doc: MindMapDoc, id: string, note: string): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node) return { doc };
  // A blank or whitespace-only note is "no note" — clear it so the 📝 indicator disappears
  // (matches the Outline panel, which has always judged notes by their trimmed content).
  node.note = note.trim() ? note : undefined;
  touch(node, opsClock());
  return { doc: next };
}

/** Deep-clone subtrees with fresh ids (so grafted/pasted nodes never collide with existing ones). Links
 *  between their topics lead to the copies, for others see `relinkTopics`. */
function reIdAll(
  nodes: MapNode[],
  elsewhere?: (id: string) => string,
  ids = new Map<string, string>(),
): MapNode[] {
  const copies = nodes.map((n) => reId(n, ids));
  relinkTopics(copies, (id) => ids.get(id), elsewhere);
  return copies;
}

/** One subtree of `reIdAll`, which notes each new id in `ids`. Re-id'd nodes are newly born, so each gets
 *  created = modified = now. */
function reId(node: MapNode, ids = new Map<string, string>()): MapNode {
  const cloned: MapNode = {
    ...node,
    id: makeId(),
    children: node.children.map((c) => reId(c, ids)),
    // Callouts carry their own ids and are rendered keyed by id; without fresh ids a pasted branch
    // would share callout ids with the original, tripping React's duplicate-key warning (and letting
    // the two callouts' selection/edits collide).
    ...(node.callouts ? { callouts: node.callouts.map((c) => ({ ...c, id: makeId() })) } : {}),
  };
  ids.set(node.id, cloned.id);
  birth(cloned, opsClock());
  return cloned;
}

/** Move a pasted branch's free-canvas positions clear of the ones it was copied from (and of earlier
 *  pastes), or it would sit exactly on top of the original. */
function shiftClear(doc: MindMapDoc, branch: MapNode): void {
  const taken = new Set<string>();
  const visit = (n: MapNode, f: (n: MapNode) => void) => {
    f(n);
    for (const c of n.children) visit(c, f);
  };
  for (const tree of [doc.root, ...(doc.floatingTopics ?? [])])
    visit(tree, (n) => n.pos && taken.add(`${n.pos.x},${n.pos.y}`));
  let placed: { x: number; y: number } | undefined;
  visit(branch, (n) => {
    placed ??= n.pos;
  });
  if (!placed) return;
  let by = 0;
  while (taken.has(`${placed.x + by},${placed.y + by}`)) by += 24;
  visit(branch, (n) => {
    if (n.pos) n.pos = { x: n.pos.x + by, y: n.pos.y + by };
  });
}

/** Take the free-canvas positions off these branches. */
export function forgetPlaces(doc: MindMapDoc, ids: string[]): MindMapDoc {
  if (ids.length === 0) return doc;
  const next = copyOf(doc);
  for (const id of ids) {
    const top = findAnyNode(next, id);
    if (top) clearPlaces(top);
  }
  return next;
}

const clearPlaces = (top: MapNode): void =>
  walkTree(top, (n) => {
    n.pos = undefined;
  });

export type Box = { x: number; y: number; w: number; h: number };

/** Free-canvas mode: put a branch with its top topic at `at`, or below that until nothing it shows covers one
 *  of the `taken` boxes. What it takes up is added to those. */
export function placeBranch(
  doc: MindMapDoc,
  id: string,
  at: { x: number; y: number },
  taken: Box[],
  sizeOf: (id: string) => { w: number; h: number },
): MindMapDoc {
  const next = copyOf(doc);
  const top = findAnyNode(next, id);
  if (!top) return doc;
  // What lies under a top topic without a place of its own has one from elsewhere: it is laid out anew.
  if (!top.pos) clearPlaces(top);
  const from = top.pos ?? at;
  top.pos = { ...from };
  const boxes: Box[] = [];
  const show = (n: MapNode): void => {
    if (n.pos)
      boxes.push({ x: n.pos.x + at.x - from.x, y: n.pos.y + at.y - from.y, ...sizeOf(n.id) });
    if (!n.collapsed) n.children.forEach(show);
  };
  show(top);
  let down = 0;
  const hit = () => {
    for (const b of boxes)
      for (const t of taken)
        if (
          b.x < t.x + t.w &&
          t.x < b.x + b.w &&
          b.y + down < t.y + t.h + 8 &&
          t.y < b.y + down + b.h + 8
        )
          return t.y + t.h + 16 - b.y;
    return null;
  };
  for (let to = hit(); to !== null; to = hit()) down = to;
  const dx = at.x - from.x;
  const dy = at.y - from.y + down;
  const move = (n: MapNode): void => {
    if (n.pos) n.pos = { x: n.pos.x + dx, y: n.pos.y + dy };
    n.children.forEach(move);
  };
  move(top);
  taken.push(...boxes.map((b) => ({ ...b, y: b.y + down })));
  return next;
}

type Drawn = Pick<MindMapDoc, "links" | "boundaries" | "summaries">;

/** What is drawn on topics, for their copies: `ids` is each topic's id and that of its copy. */
function redrawn({ links, boundaries, summaries }: Drawn, ids: Map<string, string>): Drawn {
  const copies = <T extends { nodeIds: string[] }>(groups?: T[]) =>
    groups?.map((g) => ({
      ...g,
      id: makeId(),
      nodeIds: g.nodeIds.flatMap((id) => ids.get(id) ?? []),
    }));
  return {
    links: links?.flatMap((link) => {
      const [from, to] = [ids.get(link.from), ids.get(link.to)];
      return from && to ? [{ ...link, id: makeId(), from, to }] : [];
    }),
    boundaries: copies(boundaries),
    summaries: copies(summaries),
  };
}

/** Graft a forest of nodes (e.g. parsed from pasted text) as children of a node; expands it.
 *  The nodes are re-id'd, so the same parsed forest can be pasted repeatedly without id clashes. `drawn`: the
 *  relationships, boundaries and summaries that belong to them. */
export function addSubtree(
  doc: MindMapDoc,
  parentId: string,
  nodes: MapNode[],
  drawn: Drawn = {},
): OpResult {
  if (nodes.length === 0) return { doc };
  const next = copyOf(doc);
  const parent = findAnyNode(next, parentId);
  if (!parent) return { doc };
  const ids = new Map<string, string>();
  const grafted = reIdAll(nodes, undefined, ids);
  for (const branch of grafted) shiftClear(next, branch);
  parent.children.push(...grafted);
  parent.collapsed = false;
  const out = regroup(doc, next);
  const { links, boundaries, summaries } = redrawn(drawn, ids);
  if (links?.length) out.links = [...(out.links ?? []), ...links];
  if (boundaries) out.boundaries = [...(out.boundaries ?? []), ...boundaries];
  if (summaries) out.summaries = [...(out.summaries ?? []), ...summaries];
  return { doc: out, selectId: grafted[0]?.id };
}

/** Build a brand-new standalone map document from a node's branch ("New map from topic") — the subtree
 *  re-id'd as the new map's root, so the two maps never share ids. Returns null for the central root or
 *  a missing node. Non-destructive: the source map is untouched (the branch is COPIED). The caller
 *  assigns the library id + persists. What is drawn on topics inside the branch comes along, and so do the
 *  rules; a boundary or summary of the branch itself doesn't, as it would be one of the whole map. */
export function newMapFromBranch(doc: MindMapDoc, id: string): MindMapDoc | null {
  if (id === doc.root.id) return null;
  const branch = subtreeExportDoc(doc, id);
  if (!branch) return null;
  const ids = new Map<string, string>();
  const [root] = reIdAll([branch.root], (other) => `#map=${doc.id}&node=${other}`, ids);
  const inside = <T extends { nodeIds: string[] }>(groups?: T[]) =>
    groups?.filter((g) => !g.nodeIds.includes(id));
  const { links, boundaries, summaries } = branch;
  return {
    schemaVersion: doc.schemaVersion,
    id: makeId(),
    title: root.topic || "Untitled map",
    // What it was as a branch says nothing about a centre: folded, the new map would look empty.
    root: { ...root, collapsed: undefined, locked: undefined, side: undefined },
    ...redrawn({ links, boundaries: inside(boundaries), summaries: inside(summaries) }, ids),
    rules: structuredClone(doc.rules),
  };
}

/** Build a scoped MindMapDoc rooted at a node's subtree for "Export this branch" (B4). Unlike
 *  newMapFromBranch this KEEPS the original node ids (so a renderer-backed export can reuse the live
 *  canvas node rects) and carries the branch-internal relationships / boundaries / summaries + the map
 *  meta (theme / accent / connectors / font) so the exported branch looks like it did on the canvas.
 *  Cross-links / boundaries / summaries with any endpoint outside the subtree are dropped. Returns null
 *  for the central root or a missing node. Pure. */
export function subtreeExportDoc(doc: MindMapDoc, id: string): MindMapDoc | null {
  if (id === doc.root.id) return null;
  const node = findAnyNode(doc, id);
  if (!node) return null;
  const ids = new Set<string>();
  const collect = (n: MapNode) => {
    ids.add(n.id);
    for (const c of n.children) collect(c);
  };
  collect(node);
  const has = (nid: string) => ids.has(nid);
  return {
    schemaVersion: doc.schemaVersion,
    id: doc.id,
    title: node.topic || doc.title || "Branch",
    root: structuredClone(node),
    links: (doc.links ?? []).filter((l) => has(l.from) && has(l.to)),
    boundaries: (doc.boundaries ?? [])
      .map((b) => ({ ...b, nodeIds: b.nodeIds.filter(has) }))
      .filter((b) => b.nodeIds.length > 0),
    summaries: (doc.summaries ?? []).filter((s) => s.nodeIds.every(has)),
    rules: doc.rules,
    meta: doc.meta,
  };
}

/** Paste a copied branch: graft it (re-id'd) under `parentId` when that's a tree node, otherwise
 *  drop it in as a floating topic. Always inserts — the cross-map branch paste. Re-ids so the same
 *  clipboard branch can be pasted repeatedly (and across maps) without id clashes. */
export function pasteBranch(doc: MindMapDoc, parentId: string | null, node: MapNode): OpResult {
  const next = copyOf(doc);
  const [fresh] = reIdAll([node]);
  shiftClear(next, fresh);
  if (parentId) {
    const parent = findAnyNode(next, parentId);
    if (parent) {
      parent.children.push(fresh);
      parent.collapsed = false;
      return { doc: regroup(doc, next), selectId: fresh.id };
    }
  }
  next.floatingTopics = [...(next.floatingTopics ?? []), fresh];
  return { doc: next, selectId: fresh.id };
}

/** pasteBranch for each of `nodes`, as one edit. */
export function pasteBranches(
  doc: MindMapDoc,
  parentId: string | null,
  nodes: MapNode[],
): OpResult {
  return {
    doc: batch(doc, (copy) => nodes.reduce((d, n) => pasteBranch(d, parentId, n).doc, copy)),
  };
}

/** Add a detached floating topic (e.g. a link dropped onto the canvas), optionally with a link. `pos` is
 *  where it was dropped: used in free layout only, as the others place their own topics. */
export function addFloatingTopic(
  doc: MindMapDoc,
  topic: string,
  hyperlink?: string,
  pos?: { x: number; y: number },
): OpResult {
  const next = copyOf(doc);
  const node: MapNode = {
    id: makeId(),
    topic,
    children: [],
    ...(hyperlink ? { hyperlink } : {}),
    ...(pos && doc.meta?.freeform ? { pos } : {}),
  };
  birth(node, opsClock());
  next.floatingTopics = [...(next.floatingTopics ?? []), node];
  return { doc: next, selectId: node.id };
}

/** The sticky-note colour set (name → {fill, border, ink}) — a small palette so notes are visually
 *  sortable, like MindManager's 9 sticky colours. `amber` is the historical default (unchanged look).
 *  A sticky note is just a floating topic carrying one of these as its per-topic style, so it renders +
 *  exports through the normal style path. Insertion order defines the palette order in the UI. */
export const STICKY_NOTE_COLORS = {
  amber: { background: "#fef3c7", border: "1px solid #fcd34d", color: "#713f12" },
  lime: { background: "#ecfccb", border: "1px solid #bef264", color: "#3f6212" },
  sky: { background: "#e0f2fe", border: "1px solid #7dd3fc", color: "#075985" },
  rose: { background: "#ffe4e6", border: "1px solid #fda4af", color: "#9f1239" },
  violet: { background: "#ede9fe", border: "1px solid #c4b5fd", color: "#5b21b6" },
  slate: { background: "#f1f5f9", border: "1px solid #cbd5e1", color: "#334155" },
} as const;
export type StickyNoteColor = keyof typeof STICKY_NOTE_COLORS;

const stickyStyle = (color: StickyNoteColor): NodeStyle => ({
  ...STICKY_NOTE_COLORS[color],
  borderRadius: "2px",
});

/** Add a sticky note: a free-floating topic styled as a coloured note card (default amber), in
 *  free-canvas mode placed `at`, or staggered; auto-layouts place them. */
export function addStickyNote(
  doc: MindMapDoc,
  text = "Note",
  color: StickyNoteColor = "amber",
  at?: { x: number; y: number },
): OpResult {
  const next = copyOf(doc);
  const step = 40 + (next.floatingTopics ?? []).length * 24;
  const node: MapNode = {
    id: makeId(),
    topic: text,
    children: [],
    style: stickyStyle(color),
    ...(doc.meta?.freeform ? { pos: at ?? { x: step, y: step } } : {}),
  };
  birth(node, opsClock());
  next.floatingTopics = [...(next.floatingTopics ?? []), node];
  return { doc: next, selectId: node.id };
}

/** Detach a branch into a free-floating topic: pop the node + its whole subtree out of the central
 *  hierarchy and add it to `floatingTopics` (in free-canvas mode with a `pos`, so it lands somewhere). No-op for the root or a node that's already a top-level floating topic. Re-attach is just
 *  `reparent` (drag it back in, or the "re-attach" menu item). */
export function detachBranch(doc: MindMapDoc, id: string): OpResult {
  if (id === doc.root.id) return { doc };
  if ((doc.floatingTopics ?? []).some((f) => f.id === id)) return { doc }; // already floating
  const next = copyOf(doc);
  const src = locateRemovable(next, id);
  if (!src) return { doc };
  src.remove();
  // Give it a position if it has none, staggered by the existing count, so it doesn't stack on others.
  if (!src.node.pos && doc.meta?.freeform) {
    const n = (next.floatingTopics ?? []).length;
    src.node.pos = { x: 60 + n * 24, y: 60 + n * 24 };
  }
  next.floatingTopics = [...(next.floatingTopics ?? []), src.node];
  return { doc: regroup(doc, next), selectId: id };
}

/** Replace a node's tags (an empty array clears them). */
export function setTags(doc: MindMapDoc, id: string, tags: string[]): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, id); // reach floating topics too (single + bulk tag toggles)
  if (!node) return { doc };
  node.tags = tags.length > 0 ? tags : undefined;
  touch(node, opsClock());
  return { doc: next };
}

/** Replace a node's markers/icons (an empty array clears them) — the board's drag-to-set-marker drop. */
export function setIcons(doc: MindMapDoc, id: string, icons: string[]): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node) return { doc };
  node.icons = icons.length > 0 ? icons : undefined;
  touch(node, opsClock());
  return { doc: next };
}

/** Set a node's marker in one single-select group (Status / Mood / Vote …) to `marker`, or clear the
 *  group with undefined: any other member of the group is dropped, markers outside it are kept. The
 *  category pickers' write: unlike toggleIcon, picking the value a node already has keeps it, so the
 *  same click means the same thing on one topic or many. No-op (same doc) when nothing changes. */
export function setGroupMarker(
  doc: MindMapDoc,
  id: string,
  group: string,
  markerOrEmpty: string | undefined,
): OpResult {
  const node = findAnyNode(doc, id);
  if (!node) return { doc };
  const marker = markerOrEmpty || undefined; // "" clears, like undefined
  if (marker !== undefined && markerGroupOf(marker) !== group) return { doc };
  const own = node.icons ?? [];
  const kept = own.filter((m) => markerGroupOf(m) !== group);
  // Keep the marker's slot when one is swapped for another, so the topic's marker row doesn't shuffle.
  const at = own.findIndex((m) => markerGroupOf(m) === group);
  const placed = !marker
    ? kept
    : at >= 0
      ? [...kept.slice(0, at), marker, ...kept.slice(at)]
      : [...kept, marker];
  if (placed.length === own.length && placed.every((m, i) => m === own[i])) return { doc };
  return setIcons(doc, id, placed);
}

/** Rename a tag everywhere it appears (central tree + floating topics). Renaming to a name a node
 *  ALREADY carries merges the two (deduped) — that's how the tag manager merges tags. Its colour and the
 *  rules that look for it follow. A blank target
 *  or a rename-to-self is a no-op; the same doc is returned when nothing carried the tag. */
export function renameTag(doc: MindMapDoc, from: string, to: string): OpResult {
  const next = to.trim();
  if (!next || next === from) return { doc };
  const copy = copyOf(doc);
  let changed = false;
  const walk = (n: MapNode) => {
    if (n.tags?.includes(from)) {
      const others = n.tags.filter((t) => t !== from);
      n.tags = others.includes(next)
        ? others
        : [...others.filter((t) => t.toLowerCase() !== next.toLowerCase()), next];
      touch(n, opsClock());
      changed = true;
    }
    for (const c of n.children) walk(c);
  };
  walk(copy.root);
  for (const f of copy.floatingTopics ?? []) walk(f);
  if (!changed) return { doc };
  copy.rules = renameTagInRules(copy.rules, from, next);
  for (const v of copy.meta?.savedViews ?? [])
    if (v.criteria?.tags.includes(from))
      v.criteria.tags = [...new Set(v.criteria.tags.map((t) => (t === from ? next : t)))];
  return { doc: copy };
}

/** Remove a tag from every node in the map (central tree + floating topics). Same doc if unused. */
export function deleteTag(doc: MindMapDoc, tag: string): OpResult {
  const copy = copyOf(doc);
  let changed = false;
  const walk = (n: MapNode) => {
    if (n.tags?.includes(tag)) {
      const set = n.tags.filter((t) => t !== tag);
      n.tags = set.length > 0 ? set : undefined;
      touch(n, opsClock());
      changed = true;
    }
    for (const c of n.children) walk(c);
  };
  walk(copy.root);
  for (const f of copy.floatingTopics ?? []) walk(f);
  for (const v of copy.meta?.savedViews ?? [])
    if (v.criteria?.tags.includes(tag)) {
      v.criteria.tags = v.criteria.tags.filter((t) => t !== tag);
      changed = true;
    }
  if (!changed) return { doc };
  copy.rules = dropTagColor(copy.rules, tag);
  return { doc: copy };
}

/** Merge a patch into a node's TaskInfo; a key set to undefined/"" is dropped, and the whole `task`
 *  object falls away once it carries nothing — so clearing the last field stops it being a task. */
function patchTask(doc: MindMapDoc, id: string, patch: Partial<TaskInfo>): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node) return { doc };
  const merged: TaskInfo = {};
  for (const [k, v] of Object.entries({ ...(node.task ?? {}), ...patch }))
    if (v !== undefined && v !== "") (merged as Record<string, unknown>)[k] = v;
  node.task = Object.keys(merged).length > 0 ? merged : undefined;
  touch(node, opsClock());
  return { doc: next };
}

/** Set a node's task completion (0..1), or clear its task status with `undefined`. */
export function setProgress(doc: MindMapDoc, id: string, progress: number | undefined): OpResult {
  return patchTask(doc, id, {
    progress: progress === undefined ? undefined : Math.max(0, Math.min(1, progress)),
  });
}

/** Set a node's due date ("YYYY-MM-DD"), or clear it with "" / undefined. */
export function setDue(doc: MindMapDoc, id: string, due: string | undefined): OpResult {
  return patchTask(doc, id, { due: due || undefined });
}

/** Set a node's start date ("YYYY-MM-DD"), or clear it with "" / undefined. */
export function setStart(doc: MindMapDoc, id: string, start: string | undefined): OpResult {
  return patchTask(doc, id, { start: start || undefined });
}

/** Set / clear a node's task priority (1 = High .. 9 = Low) AND keep its 1️⃣–9️⃣ marker (if it has one)
 *  at the same level, in one op so one Undo reverts both. Every priority write goes through here: a
 *  topic can carry priority either way (`nodePriority` reads both; XMind imports have only the marker),
 *  so writing only `task.priority` would leave a stale marker that still wins when cleared, and the XMind
 *  exporter writes only the marker. */
export function setPriority(doc: MindMapDoc, id: string, priority: number | undefined): OpResult {
  const result = patchTask(doc, id, { priority });
  // Only edit a fresh clone in place: if patchTask ever hands back the caller's doc (today: unknown
  // id), mutating it would break purity.
  if (result.doc === doc) return result;
  const node = findAnyNode(result.doc, id);
  if (!node) return result;
  const icons = withPriorityIcon(node.icons ?? [], priority);
  node.icons = icons.length > 0 ? icons : undefined;
  return result;
}

/** Shift every task start/due date in a scope by `days` (±), preserving relative offsets — the
 *  "Move project" reschedule (MindManager). `scopeId` limits it to that node's subtree (root's own id
 *  = the whole map). Only dated tasks change; nodes without start/due are untouched. One undo step;
 *  a no-op (nothing dated, or `days === 0`) returns the original doc so it doesn't churn history. */
export function shiftDates(doc: MindMapDoc, days: number, scopeId?: string): OpResult {
  if (days === 0) return { doc };
  const scope = scopeId ? findAnyNode(doc, scopeId) : doc.root;
  if (!scope) return { doc };
  const next = copyOf(doc);
  const scopeNode = scopeId ? findAnyNode(next, scopeId) : next.root;
  if (!scopeNode) return { doc };
  let changed = 0;
  const shift = (n: MapNode) => {
    if (n.task && (n.task.start || n.task.due)) {
      // Text that isn't a date, from a hand-made file, stays as it is.
      const moved = (date: string) =>
        /^\d{4}-\d{2}-\d{2}(?!\d)/.test(date)
          ? addDaysISO(date.slice(0, 10), days) + date.slice(10) // a time of day stays
          : date;
      if (n.task.start) n.task.start = moved(n.task.start);
      if (n.task.due) n.task.due = moved(n.task.due);
      touch(n, opsClock());
      changed += 1;
    }
  };
  // The scope's whole subtree; if the scope is the central root, also sweep floating topics (they're
  // part of "the project" too — the whole-map case).
  walkTree(scopeNode, shift);
  if (!scopeId || scopeId === next.root.id)
    for (const f of next.floatingTopics ?? []) walkTree(f, shift);
  return changed > 0 ? { doc: next } : { doc };
}

/** Replace the map's conditional-formatting rules (an empty array clears them). */
export function setRules(doc: MindMapDoc, rules: ConditionalRule[]): OpResult {
  const next = copyOf(doc);
  next.rules = rules.length > 0 ? rules : undefined;
  return { doc: next };
}

/** Replace the custom presentation deck (`meta.slides`); an empty array clears it back to the auto
 *  walk-through. */
export function setSlides(doc: MindMapDoc, slides: SlideRef[]): OpResult {
  const next = copyOf(doc);
  next.meta = { ...next.meta, slides: slides.length > 0 ? slides : undefined };
  return { doc: next };
}

/** Set the per-map canvas background colour ("" clears it back to the theme default). */
export function setBackground(doc: MindMapDoc, color: string): OpResult {
  const next = copyOf(doc);
  next.meta = { ...next.meta, background: color || undefined };
  return { doc: next };
}

/** Set the map-wide accent colour (default stroke for relationships + boundaries); "" clears it. */
export function setAccentColor(doc: MindMapDoc, color: string): OpResult {
  const next = copyOf(doc);
  next.meta = { ...next.meta, accentColor: color || undefined };
  return { doc: next };
}

/** Set the per-map canvas background image (a data: URL); "" clears it. The image draws behind
 *  everything, on top of any background colour. */
export function setBackgroundImage(doc: MindMapDoc, url: string): OpResult {
  const next = copyOf(doc);
  next.meta = { ...next.meta, backgroundImage: url || undefined };
  return { doc: next };
}

/** Toggle line-jumps: draw a hop where two relationship lines cross (false clears the flag). */
export function setLineJumps(doc: MindMapDoc, on: boolean): OpResult {
  const next = copyOf(doc);
  next.meta = { ...next.meta, lineJumps: on || undefined };
  return { doc: next };
}

/** Toggle the map legend (markers / tags / rules overlay + export); false clears the flag. */
export function setLegend(doc: MindMapDoc, on: boolean): OpResult {
  const next = copyOf(doc);
  next.meta = { ...next.meta, legend: on || undefined };
  return { doc: next };
}

/** Toggle the on-canvas relationship type pills (meta.showLinkTypes); false clears the flag. */
export function setShowLinkTypes(doc: MindMapDoc, on: boolean): OpResult {
  const next = copyOf(doc);
  next.meta = { ...next.meta, showLinkTypes: on || undefined };
  return { doc: next };
}

/** Set the map's outline-numbering scheme; "decimal" (the default) clears the override. */
export function setNumberStyle(doc: MindMapDoc, style: NumberStyle): OpResult {
  const next = copyOf(doc);
  next.meta = { ...next.meta, numberStyle: style === "decimal" ? undefined : style };
  return { doc: next };
}

/** Set the map's branch connector style; "organic" (the default) clears the override. */
export function setConnectorStyle(
  doc: MindMapDoc,
  style: "organic" | "curved" | "elbow" | "straight",
): OpResult {
  const next = copyOf(doc);
  next.meta = { ...next.meta, connectorStyle: style === "organic" ? undefined : style };
  return { doc: next };
}

/** Set the map-wide branch growth weight ("regular" clears it back to the historical default widths). */
export function setBranchGrowth(doc: MindMapDoc, growth: BranchGrowth): OpResult {
  const next = copyOf(doc);
  next.meta = { ...next.meta, branchGrowth: growth === "regular" ? undefined : growth };
  return { doc: next };
}

/** Set the map-wide base font family ("" / undefined clears it back to the canvas default). */
export function setFontFamily(doc: MindMapDoc, family: string | undefined): OpResult {
  const next = copyOf(doc);
  next.meta = { ...next.meta, fontFamily: family?.trim() || undefined };
  return { doc: next };
}

/** Set the map-wide font-size scale; "comfortable" (the default) clears the override. */
export function setFontScale(doc: MindMapDoc, scale: FontScale): OpResult {
  const next = copyOf(doc);
  next.meta = { ...next.meta, fontScale: scale === "comfortable" ? undefined : scale };
  return { doc: next };
}

/** Set a node's per-branch connector colour ("" clears it back to the auto-palette). Inherited by the
 *  node's subtree at render time. */
export function setBranchColor(doc: MindMapDoc, id: string, color: string): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node) return { doc };
  node.branchColor = color || undefined;
  touch(node, opsClock());
  return { doc: next };
}

/** Auto-colour the map: give each top-level branch a distinct connector colour, cycling `colors`
 *  (their subtrees inherit it at render time). A one-click "restyle branches" — clears to a clean
 *  per-branch palette. No-op when `colors` is empty. `top` as in setAllExpanded. */
export function assignBranchColors(
  doc: MindMapDoc,
  colors: string[],
  top?: string | null,
): OpResult {
  if (colors.length === 0) return { doc };
  const next = copyOf(doc);
  topOf(next, top).children.forEach((child, i) => {
    child.branchColor = colors[i % colors.length];
  });
  return { doc: next };
}

/** Set the line style of a node's incoming branch connector; "solid" (the default) clears it. */
export function setLineDash(
  doc: MindMapDoc,
  id: string,
  dash: "solid" | "dashed" | "dotted",
): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node) return { doc };
  node.lineDash = dash === "solid" ? undefined : dash;
  touch(node, opsClock());
  return { doc: next };
}

/** Set a node's hyperlink ("" clears it). One that could run a script is refused, and the old one stays. */
export function setHyperlink(doc: MindMapDoc, id: string, url: string): OpResult {
  // At the store boundary (mirrors the import + canvas-sync guards), so a javascript:/data:/vbscript:
  // URL never persists on the node or in the lossless .json export.
  if (isDangerousUrl(url)) return { doc };
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node) return { doc };
  node.hyperlink = url ? withScheme(url) : undefined;
  touch(node, opsClock());
  return { doc: next };
}

/** Append an additional hyperlink to a node's `hyperlinks` (the extras beyond the primary). No-op for
 *  a blank/dangerous URL or an exact duplicate (of the primary or an existing extra). */
export function addHyperlink(doc: MindMapDoc, id: string, url: string): OpResult {
  const trimmed = withScheme(url.trim());
  if (!trimmed || isDangerousUrl(trimmed)) return { doc };
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node) return { doc };
  const existing = node.hyperlinks ?? [];
  if (trimmed === node.hyperlink || existing.includes(trimmed)) return { doc };
  node.hyperlinks = [...existing, trimmed];
  touch(node, opsClock());
  return { doc: next };
}

/** Remove the additional hyperlink at `index` from a node's `hyperlinks` (drops the array when empty).
 *  No-op if the node/index isn't found. */
export function removeHyperlink(doc: MindMapDoc, id: string, index: number): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node?.hyperlinks || index < 0 || index >= node.hyperlinks.length) return { doc };
  const rest = node.hyperlinks.filter((_, i) => i !== index);
  node.hyperlinks = rest.length > 0 ? rest : undefined;
  touch(node, opsClock());
  return { doc: next };
}

/** Append a file attachment to a node. */
export function addAttachment(doc: MindMapDoc, id: string, attachment: MapAttachment): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node) return { doc };
  node.attachments = [...(node.attachments ?? []), attachment];
  touch(node, opsClock());
  return { doc: next };
}

/** Remove the attachment at `index` from a node (clearing the array when it empties). */
export function removeAttachment(doc: MindMapDoc, id: string, index: number): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node?.attachments) return { doc };
  const kept = node.attachments.filter((_, i) => i !== index);
  node.attachments = kept.length > 0 ? kept : undefined;
  touch(node, opsClock());
  return { doc: next };
}

/** Set a node's image, or take it away. */
export function setImage(doc: MindMapDoc, id: string, image: MapImage | undefined): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node || (!image && !node.image)) return { doc };
  node.image = image;
  touch(node, opsClock());
  return { doc: next };
}

/** Toggle a marker icon on a node. */
export function toggleIcon(doc: MindMapDoc, id: string, icon: string): OpResult {
  const next = copyOf(doc);
  // findAnyNode (not locate(next.root)) so a floating topic's marker is toggled too — otherwise a
  // single or bulk toggle on a floating topic silently no-ops (the bulk op decides via findAnyNode).
  const node = findAnyNode(next, id);
  if (!node) return { doc };
  // Group semantics live in toggleMarkerInList: adding a grouped marker drops any sibling in its
  // single-select group (Priority / Status / …), so a topic keeps at most one per group.
  const icons = toggleMarkerInList(node.icons ?? [], icon);
  node.icons = icons.length > 0 ? icons : undefined;
  touch(node, opsClock());
  return { doc: next };
}

// --- callouts (anchored annotation bubbles) --------------------------------

// Callouts attach to ANY node — central-tree or floating topic — and both render (FlowMindMap builds
// the overlay by walking floatingTopics too) and prune via findAnyNode. So these writes resolve the
// host with findAnyNode, not locate(root), or a floating topic's callout edits would silently no-op.

/** Add a callout to a node (offset staggered by existing count so they don't stack). */
export function addCallout(doc: MindMapDoc, nodeId: string): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, nodeId);
  if (!node) return { doc };
  const callouts = node.callouts ?? [];
  const callout: Callout = { id: makeId(), text: "Note", dx: 48, dy: -28 + callouts.length * 46 };
  node.callouts = [...callouts, callout];
  touch(node, opsClock());
  return { doc: next, selectId: nodeId };
}

/** Set a callout's text. */
export function setCalloutText(
  doc: MindMapDoc,
  nodeId: string,
  calloutId: string,
  text: string,
): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, nodeId);
  const callout = node?.callouts?.find((c) => c.id === calloutId);
  if (!node || !callout || callout.text === text) return { doc };
  callout.text = text;
  touch(node, opsClock());
  return { doc: next };
}

/** Set (or clear, with "") a callout's colour override. */
export function setCalloutColor(
  doc: MindMapDoc,
  nodeId: string,
  calloutId: string,
  color: string,
): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, nodeId);
  const callout = node?.callouts?.find((c) => c.id === calloutId);
  if (!node || !callout) return { doc };
  callout.color = color || undefined;
  touch(node, opsClock());
  return { doc: next };
}

/** Remove a callout (clearing the array when it empties). */
export function deleteCallout(doc: MindMapDoc, nodeId: string, calloutId: string): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, nodeId);
  if (!node?.callouts) return { doc };
  const kept = node.callouts.filter((c) => c.id !== calloutId);
  node.callouts = kept.length > 0 ? kept : undefined;
  touch(node, opsClock());
  return { doc: next };
}

// --- cross-links (relationship arrows) -------------------------------------

/** Add a labelled cross-link between two distinct, existing nodes (no exact duplicate). Either end
 *  may be a floating topic — the canvas lets you drag a relationship to/from one, and the crosslink
 *  edge renders for any endpoint, so endpoint validation must look beyond the central tree. */
export function addLink(doc: MindMapDoc, from: string, to: string, label?: string): OpResult {
  if (from === to || !findAnyNode(doc, from) || !findAnyNode(doc, to)) return { doc };
  if ((doc.links ?? []).some((l) => l.from === from && l.to === to)) return { doc };
  const next = copyOf(doc);
  const link: CrossLink = { id: makeId(), from, to, ...(label ? { label } : {}) };
  next.links = [...(next.links ?? []), link];
  return { doc: next };
}

/** Set (or clear, with "") a cross-link's label — preserving its style fields. */
export function setLinkLabel(doc: MindMapDoc, id: string, label: string): OpResult {
  const link = doc.links?.find((l) => l.id === id);
  if (!link || (link.label ?? "") === label) return { doc };
  const next = copyOf(doc);
  next.links = (next.links ?? []).map((l) => {
    if (l.id !== id) return l;
    const { label: _drop, ...rest } = l;
    return label ? { ...rest, label } : rest;
  });
  return { doc: next };
}

/** Set a cross-link's arrowhead placement. "to" is the implicit default (single-headed at the
 *  target, today's look), so it's stored as the absence of the field to keep the .json lean. */
export function setLinkArrow(doc: MindMapDoc, id: string, arrow: CrossLink["arrow"]): OpResult {
  if (!(doc.links ?? []).some((l) => l.id === id)) return { doc };
  const next = copyOf(doc);
  next.links = (next.links ?? []).map((l) => {
    if (l.id !== id) return l;
    const { arrow: _drop, ...rest } = l;
    return arrow && arrow !== "to" ? { ...rest, arrow } : rest;
  });
  return { doc: next };
}

/** Merge a style patch (colour / width / dash / curve / arrow) into a cross-link. A field cleared to a
 *  falsy value — or an implicit default (`dash:"dashed"`, `arrow:"to"`) — is dropped, so a reset link
 *  serialises field-free. `arrow` is accepted here too so one-click presets set the whole look in a
 *  single op (one undo step). */
export function setLinkStyle(
  doc: MindMapDoc,
  id: string,
  patch: {
    color?: string;
    width?: number;
    dash?: CrossLink["dash"];
    curve?: number;
    arrow?: CrossLink["arrow"];
    type?: CrossLink["type"];
  },
): OpResult {
  if (!(doc.links ?? []).some((l) => l.id === id)) return { doc };
  const next = copyOf(doc);
  next.links = (next.links ?? []).map((l) => {
    if (l.id !== id) return l;
    const merged = {
      ...l,
      ...("color" in patch ? { color: patch.color || undefined } : {}),
      ...("width" in patch ? { width: patch.width || undefined } : {}),
      ...("dash" in patch
        ? { dash: patch.dash && patch.dash !== "dashed" ? patch.dash : undefined }
        : {}),
      // Curve bow (perpendicular offset, px). `curve: 0` is an explicit STRAIGHT line; `undefined`
      // resets to the gentle auto-bow (so a default link serialises field-free).
      ...("curve" in patch
        ? { curve: patch.curve == null ? undefined : Math.round(patch.curve) }
        : {}),
      // Arrow: "to" (or falsy) is the implicit default → dropped, like setLinkArrow.
      ...("arrow" in patch
        ? { arrow: patch.arrow && patch.arrow !== "to" ? patch.arrow : undefined }
        : {}),
      // Type: "relates-to" (or falsy) is the implicit default → dropped, so a plain link serialises
      // field-free.
      ...("type" in patch
        ? { type: patch.type && patch.type !== "relates-to" ? patch.type : undefined }
        : {}),
    };
    // Strip keys now undefined so a cleared field doesn't survive in the lossless .json.
    return Object.fromEntries(
      Object.entries(merged).filter(([, v]) => v !== undefined),
    ) as unknown as CrossLink;
  });
  return { doc: next };
}

/** Remove a cross-link by id (clearing the array when it empties). */
export function deleteLink(doc: MindMapDoc, id: string): OpResult {
  if (!(doc.links ?? []).some((l) => l.id === id)) return { doc };
  const next = copyOf(doc);
  const kept = (next.links ?? []).filter((l) => l.id !== id);
  next.links = kept.length > 0 ? kept : undefined;
  return { doc: next };
}

/** Add a filled boundary enclosing exactly `nodeIds` (deduped, keeping only ids in the central tree).
 *  The shared core behind groupBranch (a subtree) and groupNodes (an arbitrary selection). A no-op
 *  (same doc) when no id resolves; `selectId` follows the first enclosed node. */
function addBoundaryForNodes(doc: MindMapDoc, nodeIds: string[]): OpResult {
  const ids = [...new Set(nodeIds)].filter((id) => findAnyNode(doc, id));
  if (ids.length === 0) return { doc };
  const next = copyOf(doc);
  next.boundaries = [...(next.boundaries ?? []), { id: makeId(), nodeIds: ids }];
  return { doc: next, selectId: ids[0] };
}

/** Add a filled boundary around a node and its whole subtree. */
export function groupBranch(doc: MindMapDoc, id: string): OpResult {
  const node = findAnyNode(doc, id);
  if (!node) return { doc };
  const ids: string[] = [];
  const collect = (n: MapNode) => {
    ids.push(n.id);
    for (const c of n.children) collect(c);
  };
  collect(node);
  return { ...addBoundaryForNodes(doc, ids), selectId: id };
}

/** Add a filled boundary around an arbitrary selection of topics (the multi-select "group" gesture). */
export function groupNodes(doc: MindMapDoc, ids: Iterable<string>): OpResult {
  return addBoundaryForNodes(doc, [...ids]);
}

/** Add a labelled summary bracket around a node and its whole subtree. */
export function groupSummary(doc: MindMapDoc, id: string): OpResult {
  const node = findAnyNode(doc, id);
  if (!node) return { doc };
  const ids: string[] = [];
  const collect = (n: MapNode) => {
    ids.push(n.id);
    for (const c of n.children) collect(c);
  };
  collect(node);
  const next = copyOf(doc);
  next.summaries = [...(next.summaries ?? []), { id: makeId(), nodeIds: ids, label: "Summary" }];
  return { doc: next, selectId: id };
}

/** Set (or clear, with "") a summary's label by id. */
export function setSummaryLabel(doc: MindMapDoc, id: string, label: string): OpResult {
  const summary = doc.summaries?.find((s) => s.id === id);
  if (!summary || (summary.label ?? "") === label.trim()) return { doc };
  const next = copyOf(doc);
  next.summaries = (next.summaries ?? []).map((s) =>
    s.id === id ? { ...s, label: label.trim() || undefined } : s,
  );
  return { doc: next };
}

/** Remove a summary by id (clearing the array when it empties). */
export function deleteSummary(doc: MindMapDoc, id: string): OpResult {
  if (!(doc.summaries ?? []).some((s) => s.id === id)) return { doc };
  const next = copyOf(doc);
  const kept = (next.summaries ?? []).filter((s) => s.id !== id);
  next.summaries = kept.length > 0 ? kept : undefined;
  return { doc: next };
}

/** Set (or clear, with "") a boundary's label by id. */
export function setBoundaryLabel(doc: MindMapDoc, id: string, label: string): OpResult {
  const boundary = doc.boundaries?.find((b) => b.id === id);
  if (!boundary || (boundary.label ?? "") === label.trim()) return { doc };
  const next = copyOf(doc);
  next.boundaries = (next.boundaries ?? []).map((b) =>
    b.id === id ? { ...b, label: label.trim() || undefined } : b,
  );
  return { doc: next };
}

/** Remove a boundary by id (clearing the array when it empties). */
export function deleteBoundary(doc: MindMapDoc, id: string): OpResult {
  if (!(doc.boundaries ?? []).some((b) => b.id === id)) return { doc };
  const next = copyOf(doc);
  const kept = (next.boundaries ?? []).filter((b) => b.id !== id);
  next.boundaries = kept.length > 0 ? kept : undefined;
  return { doc: next };
}

/** Set (or clear, with "") a boundary's colour override by id. */
export function setBoundaryColor(doc: MindMapDoc, id: string, color: string): OpResult {
  if (!(doc.boundaries ?? []).some((b) => b.id === id)) return { doc };
  const next = copyOf(doc);
  next.boundaries = (next.boundaries ?? []).map((b) =>
    b.id === id ? { ...b, color: color || undefined } : b,
  );
  return { doc: next };
}

/** Set a boundary's outline shape; "roundRect" (the default) clears the override. */
export function setBoundaryShape(
  doc: MindMapDoc,
  id: string,
  shape: NonNullable<Boundary["shape"]>,
): OpResult {
  if (!(doc.boundaries ?? []).some((b) => b.id === id)) return { doc };
  const next = copyOf(doc);
  next.boundaries = (next.boundaries ?? []).map((b) => {
    if (b.id !== id) return b;
    const { shape: _drop, ...rest } = b;
    return shape === "roundRect" ? rest : { ...rest, shape };
  });
  return { doc: next };
}

/** Set a boundary's outline line style; "solid" (the default) clears the override. */
export function setBoundaryDash(
  doc: MindMapDoc,
  id: string,
  dash: NonNullable<Boundary["dash"]>,
): OpResult {
  if (!(doc.boundaries ?? []).some((b) => b.id === id)) return { doc };
  const next = copyOf(doc);
  next.boundaries = (next.boundaries ?? []).map((b) => {
    if (b.id !== id) return b;
    const { dash: _drop, ...rest } = b;
    return dash === "solid" ? rest : { ...rest, dash };
  });
  return { doc: next };
}

/** Set (or clear, with "") a summary's colour override by id. */
export function setSummaryColor(doc: MindMapDoc, id: string, color: string): OpResult {
  if (!(doc.summaries ?? []).some((s) => s.id === id)) return { doc };
  const next = copyOf(doc);
  next.summaries = (next.summaries ?? []).map((s) =>
    s.id === id ? { ...s, color: color || undefined } : s,
  );
  return { doc: next };
}

/** What `replacement` stands for in one match of a regex, whose `replace` arguments `args` are. */
function expandReplacement(replacement: string, args: unknown[]): string {
  const named = typeof args.at(-1) === "object" ? (args.at(-1) as Record<string, string>) : null;
  const at = args.findIndex((a) => typeof a === "number") as number;
  const groups = args.slice(1, at) as (string | undefined)[];
  const [match, offset, text] = [args[0], args[at], args[at + 1]] as [string, number, string];
  return replacement.replace(/\$(?:([$&`'])|(\d\d?)|<([^>]*)>)/g, (whole, sign, digits, name) => {
    if (sign === "$") return "$";
    if (sign === "&") return match;
    if (sign === "`") return text.slice(0, offset);
    if (sign === "'") return text.slice(offset + match.length);
    if (name !== undefined) return named ? (named[name] ?? "") : whole;
    // "$12" is group 12, or else group 1 followed by a 2.
    if (+digits >= 1 && +digits <= groups.length) return groups[+digits - 1] ?? "";
    const first = +digits[0];
    return digits.length === 2 && first >= 1 && first <= groups.length
      ? (groups[first - 1] ?? "") + digits[1]
      : whole;
  });
}

/** `note` with what `pattern` finds put through `replacement`. Some link targets are held back, each as one
 *  character (from Unicode's private range, in neither text): the data of a picture stored in the note, the
 *  target of a link to a topic, which nobody sees, and an address that would get a space, as it is then none.
 *  A match that takes in that character without the whole picture is left alone: it would drop its data. */
function replaceProse(note: string, pattern: RegExp, replacement: string | (() => string)): string {
  const swap = (...args: Parameters<typeof expandReplacement>[1]) =>
    typeof replacement === "string" ? expandReplacement(replacement, args) : replacement();
  const held = new Map<string, string>();
  const taken = note + (typeof replacement === "string" ? replacement : replacement());
  let code = 0xe000;
  const text = note.replace(/(\]\()([^\s)]+)/g, (whole, open, target: string) => {
    if (!/^(?:data:|#(?:node|map)=)/.test(target) && !/\s/.test(target.replace(pattern, swap)))
      return whole;
    while (code <= 0xf8ff && taken.includes(String.fromCharCode(code))) code++;
    if (code > 0xf8ff) return whole;
    const stand = String.fromCharCode(code++);
    held.set(stand, target);
    return open + stand;
  });
  const hasHeld = (s: string) => /[\ue000-\uf8ff]/.test(s) && [...s].some((c) => held.has(c));
  const edited = text.replace(pattern, (...args) => {
    const match: string = args[0];
    if (hasHeld(match.replace(/!?\[[^[\]]*\]\([\ue000-\uf8ff][^()]*\)/g, ""))) return match;
    return swap(...args);
  });
  return edited.replace(/[\ue000-\uf8ff]/g, (c) => held.get(c) ?? c);
}

/** Replace `query` (case-insensitive) in every topic; returns the doc + count changed. */
export function replaceTopics(
  doc: MindMapDoc,
  query: string,
  replacement: string,
  scope: { topics?: boolean; notes?: boolean; regex?: boolean; matchCase?: boolean } = {},
): { doc: MindMapDoc; count: number } {
  if (!query) return { doc, count: 0 };
  // A malformed pattern → count -1 so the UI can say "invalid regex" instead of silently doing nothing.
  const pattern = findPattern(query, scope);
  if (!pattern) return { doc, count: -1 };
  // Default to topics (back-compat); callers opt into notes.
  const inTopics = scope.topics ?? true;
  const inNotes = scope.notes ?? false;
  // A literal replacement must stay literal: String.replace would read "$&" / "$$" in it.
  const repl: string | (() => string) = scope.regex ? replacement : () => replacement;
  const next = copyOf(doc);
  const now = opsClock();
  let count = 0;
  const walk = (n: MapNode) => {
    const before = count;
    if (inTopics) {
      const replaced = n.topic.replace(pattern, repl as string);
      if (replaced !== n.topic) {
        n.topic = replaced;
        n.topicRich = undefined; // the canvas draws this in preference: it would still show the old text
        count += 1;
      }
    }
    if (inNotes && n.note) {
      const replaced = replaceProse(n.note, pattern, repl);
      if (replaced !== n.note) {
        n.note = replaced;
        count += 1;
      }
    }
    if (count > before) touch(n, now);
    for (const c of n.children) walk(c);
  };
  walk(next.root);
  for (const f of next.floatingTopics ?? []) walk(f); // Find searches floating topics, so Replace must too
  if (next.root.topic !== doc.root.topic) next.title = next.root.topic || next.title;
  return { doc: count > 0 ? next : doc, count };
}

/** Merge a style patch into a node ("" / null clears a key; an empty style is dropped). */
export function mergeStyle(doc: MindMapDoc, id: string, patch: Partial<NodeStyle>): OpResult {
  const next = copyOf(doc);
  const node = findAnyNode(next, id);
  if (!node) return { doc };
  const merged: Record<string, string | boolean> = { ...(node.style ?? {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (v === "" || v == null || v === false) delete merged[k];
    else merged[k] = v;
  }
  node.style = Object.keys(merged).length > 0 ? (merged as NodeStyle) : undefined;
  touch(node, opsClock());
  return { doc: next };
}

// --- free-canvas (whiteboard) mode -----------------------------------------

/** Clone the doc, find a node by id ANYWHERE (central tree OR a floating-topic subtree), apply `fn`
 *  to it and bump its modified timestamp, then return the new doc — or the SAME doc reference untouched
 *  when the id isn't found. The shared scaffold behind setNodePos / setNodeLayout / setRollup. */
function mutateAnyNode(doc: MindMapDoc, id: string, fn: (node: MapNode) => void): OpResult {
  const next = copyOf(doc);
  const walk = (n: MapNode): boolean => {
    if (n.id === id) {
      fn(n);
      touch(n, opsClock());
      return true;
    }
    return n.children.some(walk);
  };
  let hit = walk(next.root);
  if (!hit) {
    for (const f of next.floatingTopics ?? []) {
      if (walk(f)) {
        hit = true;
        break;
      }
    }
  }
  return { doc: hit ? next : doc };
}

/** Set a node's explicit free-canvas position (top-left, flow coords). Searches the tree and
 *  floating topics, so any node can be placed; a no-op (same doc) if the id isn't found. */
export function setNodePos(doc: MindMapDoc, id: string, x: number, y: number): OpResult {
  return mutateAnyNode(doc, id, (n) => {
    n.pos = { x, y };
  });
}

/** Set several free-canvas node positions in one shot (one undo step) — the group-drag path: every
 *  selected node moves together. Locked or missing nodes are skipped; an empty list is a no-op. Pure. */
export function setNodePositions(
  doc: MindMapDoc,
  positions: { id: string; x: number; y: number }[],
): OpResult {
  if (positions.length === 0) return { doc };
  const byId = new Map(positions.map((p) => [p.id, p]));
  const next = copyOf(doc);
  const now = opsClock();
  const visit = (n: MapNode) => {
    const p = byId.get(n.id);
    if (p && !n.locked) {
      n.pos = { x: p.x, y: p.y };
      touch(n, now);
    }
    for (const c of n.children) visit(c);
  };
  visit(next.root);
  for (const f of next.floatingTopics ?? []) visit(f);
  return { doc: next };
}

/** Edge/centre to align free-canvas nodes to. */
export type AlignMode = "left" | "hcenter" | "right" | "top" | "vmiddle" | "bottom";
/** Measured on-canvas size of a node (from the renderer), keyed by id — needed for centre/right
 *  alignment + distribution — and where it is drawn, for a topic that has no position of its own yet. */
export type NodeSizes = Record<string, { w: number; h: number; x?: number; y?: number }>;

interface ArrangeBox {
  node: MapNode;
  x: number;
  y: number;
  w: number;
  h: number;
}
function arrangeBoxes(doc: MindMapDoc, ids: Iterable<string>, sizes: NodeSizes): ArrangeBox[] {
  const out: ArrangeBox[] = [];
  for (const id of ids) {
    const node = findAnyNode(doc, id);
    if (!node || node.locked) continue; // pinned
    const s = sizes[id] ?? { w: 0, h: 0 };
    if (!node.pos && doc.meta?.freeform && s.x !== undefined && s.y !== undefined)
      node.pos = { x: s.x, y: s.y };
    if (!node.pos) continue; // only free-canvas nodes can be arranged
    out.push({ node, x: node.pos.x, y: node.pos.y, w: s.w, h: s.h });
  }
  return out;
}

/** Align free-canvas nodes to a shared edge/centre of the selection's bounding box (freeform only).
 *  No-op for fewer than 2 positioned nodes. Pure. */
export function alignNodes(
  doc: MindMapDoc,
  ids: Iterable<string>,
  mode: AlignMode,
  sizes: NodeSizes,
): OpResult {
  const next = copyOf(doc);
  const boxes = arrangeBoxes(next, ids, sizes);
  if (boxes.length < 2) return { doc };
  const minX = Math.min(...boxes.map((b) => b.x));
  const maxR = Math.max(...boxes.map((b) => b.x + b.w));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxB = Math.max(...boxes.map((b) => b.y + b.h));
  const cx = (minX + maxR) / 2;
  const cy = (minY + maxB) / 2;
  for (const b of boxes) {
    const p = b.node.pos as { x: number; y: number };
    if (mode === "left") p.x = minX;
    else if (mode === "right") p.x = maxR - b.w;
    else if (mode === "hcenter") p.x = cx - b.w / 2;
    else if (mode === "top") p.y = minY;
    else if (mode === "bottom") p.y = maxB - b.h;
    else if (mode === "vmiddle") p.y = cy - b.h / 2;
  }
  return { doc: next };
}

/** Evenly space free-canvas nodes between the two extremes (by centre) along an axis (freeform only).
 *  No-op for fewer than 3 positioned nodes. Pure. */
export function distributeNodes(
  doc: MindMapDoc,
  ids: Iterable<string>,
  axis: "h" | "v",
  sizes: NodeSizes,
): OpResult {
  const next = copyOf(doc);
  const boxes = arrangeBoxes(next, ids, sizes);
  if (boxes.length < 3) return { doc };
  const centre = (b: ArrangeBox) => (axis === "h" ? b.x + b.w / 2 : b.y + b.h / 2);
  boxes.sort((a, b) => centre(a) - centre(b));
  const first = centre(boxes[0]);
  const step = (centre(boxes[boxes.length - 1]) - first) / (boxes.length - 1);
  boxes.forEach((b, i) => {
    const c = first + i * step;
    const p = b.node.pos as { x: number; y: number };
    if (axis === "h") p.x = c - b.w / 2;
    else p.y = c - b.h / 2;
  });
  return { doc: next };
}

// --- dedicated diagram backdrops (onion / funnel / Venn) -------------------

/** Set (or replace) the map's diagram backdrop. */
export function setBackdrop(doc: MindMapDoc, kind: BackdropKind, rings?: number): OpResult {
  const next = copyOf(doc);
  next.backdrop = rings !== undefined ? { kind, rings } : { kind };
  return { doc: next };
}

/** Add/remove a ring or stage on an onion/funnel backdrop (clamped to 2..6); no-op for venn. */
export function setBackdropRings(doc: MindMapDoc, delta: number): OpResult {
  const b = doc.backdrop;
  if (!b || b.kind === "venn2" || b.kind === "venn3") return { doc };
  const next = copyOf(doc);
  if (next.backdrop) next.backdrop.rings = Math.max(2, Math.min(6, (b.rings ?? 3) + delta));
  return { doc: next };
}

/** Remove the diagram backdrop. */
export function clearBackdrop(doc: MindMapDoc): OpResult {
  if (!doc.backdrop) return { doc };
  const next = copyOf(doc);
  next.backdrop = undefined;
  return { doc: next };
}

/** Set (or clear, with "") the diagram backdrop's colour override; no-op if there's no backdrop. */
export function setBackdropColor(doc: MindMapDoc, color: string): OpResult {
  if (!doc.backdrop) return { doc };
  const next = copyOf(doc);
  if (next.backdrop) next.backdrop.color = color || undefined;
  return { doc: next };
}

// --- free background shapes + smart containers (items 23 + 22) --------------

/** Default size (flow units) per shape kind — containers are larger to hold topics. */
const SHAPE_DEFAULTS: Record<CanvasShapeKind, { w: number; h: number }> = {
  rect: { w: 260, h: 170 },
  ellipse: { w: 240, h: 170 },
  blockArrow: { w: 240, h: 120 },
  chevron: { w: 220, h: 120 },
  swimlane: { w: 540, h: 360 },
  matrix: { w: 420, h: 320 },
};

/** Add a free shape / container, centred on `pos` (default: the origin). Selects the new shape. */
export function addShape(
  doc: MindMapDoc,
  kind: CanvasShapeKind,
  pos?: { x: number; y: number },
): OpResult {
  const next = copyOf(doc);
  const size = SHAPE_DEFAULTS[kind];
  const centre = pos ?? { x: 0, y: 0 };
  const shape: CanvasShape = {
    id: makeId(),
    kind,
    pos: { x: centre.x - size.w / 2, y: centre.y - size.h / 2 },
    size: { ...size },
    ...(kind === "swimlane" ? { lanes: 3 } : {}),
    ...(kind === "matrix" ? { lanes: 2, rows: 2 } : {}),
  };
  next.shapes = [...(next.shapes ?? []), shape];
  return { doc: next, selectId: shape.id };
}

/** Mutate one shape by id (a no-op returning the same doc if the id isn't found). */
function mutateShape(doc: MindMapDoc, id: string, fn: (s: CanvasShape) => void): OpResult {
  const idx = (doc.shapes ?? []).findIndex((s) => s.id === id);
  if (idx < 0) return { doc };
  const next = copyOf(doc);
  const s = next.shapes?.[idx];
  if (s) fn(s);
  return { doc: next };
}

/** Move a shape's top-left corner (freeform drag). */
export function setShapePos(doc: MindMapDoc, id: string, x: number, y: number): OpResult {
  return mutateShape(doc, id, (s) => {
    s.pos = { x, y };
  });
}

/** Resize a shape (clamped to a small minimum so it stays grabbable). */
export function setShapeSize(doc: MindMapDoc, id: string, w: number, h: number): OpResult {
  return mutateShape(doc, id, (s) => {
    s.size = { w: Math.max(40, w), h: Math.max(30, h) };
  });
}

/** Set a shape's whole box (pos + size) in one step — the corner-resize commit, where dragging a top/
 *  left grip moves the origin too. Size is min-clamped. */
export function setShapeRect(
  doc: MindMapDoc,
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
): OpResult {
  return mutateShape(doc, id, (s) => {
    s.pos = { x, y };
    s.size = { w: Math.max(40, w), h: Math.max(30, h) };
  });
}

/** Set (or clear, with "") a shape's colour override. */
export function setShapeColor(doc: MindMapDoc, id: string, color: string): OpResult {
  return mutateShape(doc, id, (s) => {
    s.color = color || undefined;
  });
}

/** Change a shape's kind (rect ↔ ellipse ↔ arrow ↔ chevron ↔ container). */
export function setShapeKind(doc: MindMapDoc, id: string, kind: CanvasShapeKind): OpResult {
  return mutateShape(doc, id, (s) => {
    s.kind = kind;
  });
}

/** Set (or clear, with "") a shape's centred label. */
export function setShapeLabel(doc: MindMapDoc, id: string, label: string): OpResult {
  return mutateShape(doc, id, (s) => {
    s.label = label || undefined;
  });
}

/** Remove a shape by id. */
export function deleteShape(doc: MindMapDoc, id: string): OpResult {
  if (!(doc.shapes ?? []).some((s) => s.id === id)) return { doc };
  const next = copyOf(doc);
  next.shapes = (next.shapes ?? []).filter((s) => s.id !== id);
  return { doc: next };
}

/** Per-branch layout: set (or clear, with undefined / "") a node's subtree layout override.
 *  Searches the tree and floating topics; a no-op (same doc) if the id isn't found. */
export function setNodeLayout(doc: MindMapDoc, id: string, kind: string | undefined): OpResult {
  return mutateAnyNode(doc, id, (n) => {
    n.layout = kind || undefined;
  });
}

/** Pin a main branch to the left/right half of the two-sided ("side") map — or `undefined` to let it
 *  auto-balance again. Only the root's direct children honour `side` (project's assignSides); on any
 *  other node it's stored but inert. */
export function setNodeSide(
  doc: MindMapDoc,
  id: string,
  side: "left" | "right" | undefined,
): OpResult {
  return mutateAnyNode(doc, id, (n) => {
    n.side = side;
  });
}

/** Balance the two-sided map: clear every main branch's pinned `side` so the auto-balancer (assignSides)
 *  redistributes them evenly by subtree weight. A no-op (same doc) when nothing is pinned. `top` as in
 *  setAllExpanded. */
export function balanceMap(doc: MindMapDoc, top?: string | null): OpResult {
  const next = copyOf(doc);
  let changed = false;
  for (const child of topOf(next, top).children) {
    if (child.side !== undefined) {
      child.side = undefined;
      changed = true;
    }
  }
  return { doc: changed ? next : doc };
}

// --- automated multi-map roll-ups -----------------------------------------

/** Bind (or unbind, with undefined / "") a node to a roll-up source map id. The node's children then
 *  mirror that map, refreshed by `refreshRollups`. Searches tree + floating; no-op if id not found. */
export function setRollup(doc: MindMapDoc, id: string, mapId: string | undefined): OpResult {
  return mutateAnyNode(doc, id, (n) => {
    n.rollup = mapId || undefined;
  });
}

/** Every distinct roll-up source map id referenced in the doc (tree + floating topics). */
export function collectRollupMapIds(doc: MindMapDoc): string[] {
  const ids = new Set<string>();
  const walk = (n: MapNode) => {
    if (n.rollup) ids.add(n.rollup);
    n.children.forEach(walk);
  };
  walk(doc.root);
  for (const f of doc.floatingTopics ?? []) walk(f);
  return [...ids];
}

/** Replace every roll-up node's children with a fresh copy of its source map's branches. `sources`
 *  maps a source map id → that map's root children. Pure; re-ids so pulled nodes never clash, and a
 *  refreshed node isn't recursed into (its subtree is fully managed by the pull). A source missing
 *  from `sources` leaves that node untouched. Returns the doc + the number of roll-ups refreshed. */
export function applyRollups(
  doc: MindMapDoc,
  sources: Map<string, MapNode[]>,
): { doc: MindMapDoc; count: number } {
  const before = topicsById(doc);
  const next = copyOf(doc);
  const pulled = (n: MapNode) => !!n.rollup && sources.has(n.rollup);
  // The topics outside the roll-ups, one dragged out of a roll-up among them: their ids are taken.
  const taken = new Set<string>();
  const own = (n: MapNode) => {
    taken.add(n.id);
    if (!pulled(n)) n.children.forEach(own);
  };
  own(next.root);
  next.floatingTopics?.forEach(own);
  // The same topic gets the same id at each refresh, so what is drawn to it or around it stays.
  const mirror = (n: MapNode, under: string, ids: Map<string, string>): MapNode => {
    const copy = reId({ ...n, children: [] }, ids);
    const id = `${under}~${n.id}`;
    if (!taken.has(id)) copy.id = id;
    taken.add(copy.id);
    copy.pos = before.get(copy.id)?.pos; // where it is on this canvas, not on that of its own map
    copy.children = n.children.map((c) => mirror(c, under, ids));
    ids.set(n.id, copy.id);
    return copy;
  };
  let count = 0;
  const walk = (n: MapNode) => {
    if (pulled(n)) {
      const ids = new Map<string, string>();
      n.children = (sources.get(n.rollup as string) ?? []).map((c) => mirror(c, n.id, ids));
      relinkTopics(
        n.children,
        (id) => ids.get(id),
        (id) => `#map=${n.rollup}&node=${id}`,
      );
      n.collapsed = false;
      count += 1;
      return; // the pulled subtree is owned by the roll-up — don't recurse into it
    }
    n.children.forEach(walk);
  };
  walk(next.root);
  for (const f of next.floatingTopics ?? []) walk(f);
  const gone = [...topicsById(doc).keys()].filter((id) => !taken.has(id));
  if (gone.length > 0) dropReferences(next, new Set(gone));
  return { doc: count > 0 ? regroup(doc, next) : doc, count };
}

/** Whether a topic that shows (not folded away) has no position of its own. */
export function hasUnplaced(doc: MindMapDoc): boolean {
  const check = (n: MapNode): boolean => !n.pos || (!n.collapsed && n.children.some(check));
  return [doc.root, ...(doc.floatingTopics ?? [])].some(check);
}

/** Free-canvas mode: every topic without a position gets the one it is `drawn` at. */
export function pinDrawn(
  doc: MindMapDoc,
  drawn: Map<string, { x: number; y: number }>,
): MindMapDoc {
  const next = copyOf(doc);
  let changed = false;
  const walk = (n: MapNode): void => {
    const at = drawn.get(n.id);
    if (!n.pos && at) {
      n.pos = { x: at.x, y: at.y };
      changed = true;
    }
    n.children.forEach(walk);
  };
  walk(next.root);
  next.floatingTopics?.forEach(walk);
  return changed ? next : doc;
}

/** Toggle free-canvas mode. When enabling with a positions map, seed each node's `pos` from it so
 *  the switch is seamless; disabling clears the flag but keeps positions (for re-enabling). */
export function setFreeform(
  doc: MindMapDoc,
  on: boolean,
  positions?: Map<string, { x: number; y: number }>,
): OpResult {
  const next = copyOf(doc);
  next.meta = { ...next.meta, freeform: on || undefined };
  if (on && positions) {
    const seed = (n: MapNode): void => {
      const p = positions.get(n.id);
      if (p) n.pos = { x: p.x, y: p.y };
      n.children.forEach(seed);
    };
    seed(next.root);
    for (const f of next.floatingTopics ?? []) seed(f);
  }
  return { doc: next };
}

/** Free-canvas mode once more: topics go back to their positions from the last time. One added since goes
 *  where it is drawn beside its parent, below what is there. `sizes` are the drawn sizes. */
export function resumeFreeform(
  doc: MindMapDoc,
  drawn: Map<string, { x: number; y: number }>,
  sizes: NodeSizes,
): OpResult {
  const next = setFreeform(doc, true).doc;
  const trees = [next.root, ...(next.floatingTopics ?? [])];
  const boxOf = (n: MapNode, at: { x: number; y: number }) => ({
    ...at,
    w: sizes[n.id]?.w || 120, // not measured yet: about what a topic takes
    h: sizes[n.id]?.h || 36,
  });
  const taken: ReturnType<typeof boxOf>[] = [];
  const collect = (n: MapNode): void => {
    if (n.pos) taken.push(boxOf(n, n.pos));
    n.children.forEach(collect);
  };
  trees.forEach(collect);
  const place = (n: MapNode, parent?: MapNode): void => {
    const from = parent && drawn.get(parent.id);
    const base =
      from && parent.pos ? { x: parent.pos.x - from.x, y: parent.pos.y - from.y } : { x: 0, y: 0 };
    let at = drawn.get(n.id);
    if (at) at = { x: at.x + base.x, y: at.y + base.y };
    else if (parent?.pos) {
      // Folded away, it isn't drawn: beside its parent then.
      const beside = boxOf(parent, parent.pos);
      at = { x: beside.x + beside.w + 48, y: beside.y };
    }
    if (!n.pos && at) {
      const box = boxOf(n, at);
      const inTheWay = (b: typeof box) =>
        b.x < box.x + box.w &&
        b.x + b.w > box.x &&
        b.y < box.y + box.h + 8 &&
        b.y + b.h + 8 > box.y;
      for (let hit = taken.find(inTheWay); hit; hit = taken.find(inTheWay))
        box.y = hit.y + hit.h + 8;
      taken.push(box);
      n.pos = { x: box.x, y: box.y };
    }
    for (const c of n.children) place(c, n);
  };
  for (const tree of trees) place(tree);
  return { doc: next };
}
