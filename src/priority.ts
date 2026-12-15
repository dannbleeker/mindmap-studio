import { t } from "./i18n";
import { MARKER_GROUPS } from "./icons";
import type { MapNode } from "./model/types";
// Task priority — a small, sortable/filterable level stored on TaskInfo.priority, the full 1..9 range
// MindManager uses (1 = highest .. 9 = lowest). Distinct from the emoji priority markers in that it's a
// structured value the Power Filter can match. Pure constants shared by the node badge, the Info panel,
// the exporter, and the filter.

export const PRIORITY_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

// Only 1–3 carry a named label (High/Med/Low, this app's own convention) — MindManager itself just
// numbers priority 1–9, so 4–9 read as their number (priorityLabel's fallback), matching that norm.
// Resolved through `priorityLabel()` rather than held in a module-scope Record — the Record was
// built once at import, so a t() inside it would have frozen. The KEYS (1/2/3) are the identity and
// stay numbers; only the display name is a message.
const PRIORITY_LABEL_KEYS: Record<
  number,
  "common.priorityHigh" | "common.priorityMed" | "common.priorityLow"
> = { 1: "common.priorityHigh", 2: "common.priorityMed", 3: "common.priorityLow" };

// A red→grey urgency gradient across all 9 levels. 1–3 are the original High/Med/Low colours
// (unchanged, so existing maps don't visually shift); 4–9 continue the gradient down to the neutral
// grey this app used for imported-only 4–9 values before the picker covered the full range.
export const PRIORITY_COLOR: Record<number, string> = {
  1: "#e23b3b",
  2: "#d98a17",
  3: "#3b8bd4",
  4: "#4f9bd4",
  5: "#3fa796",
  6: "#4caf7d",
  7: "#7cb342",
  8: "#9e9e42",
  9: "#6b7280",
};

/** Whether this level has a NAME (1-3) rather than reading as its bare number. Exported so callers can
 *  pick the right message instead of testing the rendered string, which would break once translated. */
export function priorityHasName(p: number): boolean {
  return p in PRIORITY_LABEL_KEYS;
}

export function priorityLabel(p: number): string {
  const key = PRIORITY_LABEL_KEYS[p];
  return key ? t(key) : String(p);
}

export function priorityColor(p: number): string {
  return PRIORITY_COLOR[p] ?? "#6b7280";
}

// A topic can carry priority two ways: the structured `task.priority` (set in the app, imported from
// MindManager) and a 1️⃣–9️⃣ marker (imported from XMind, and the only form the XMind exporter writes).
// Index i of the marker group's members is level i + 1. Derived from MARKER_GROUPS, not re-listed.
const PRIORITY_ICONS: readonly string[] =
  MARKER_GROUPS.find((g) => g.id === "priority")?.members ?? [];

/** A topic's effective priority: `task.priority` when set (it's what the canvas chip shows, so it wins
 *  a conflict), else the level of its first 1️⃣–9️⃣ marker, else undefined. Pure. */
export function nodePriority(node: Pick<MapNode, "task" | "icons">): number | undefined {
  if (node.task?.priority !== undefined) return node.task.priority;
  for (const icon of node.icons ?? []) {
    const i = PRIORITY_ICONS.indexOf(icon);
    if (i >= 0) return i + 1;
  }
  return undefined;
}

/** Keep a topic's priority marker in step with a new level: an existing 1️⃣–9️⃣ marker is swapped for
 *  the new level's (or removed when clearing), and a topic without one is left unchanged — the marker
 *  is never invented, only kept honest so an XMind export doesn't carry the old level. Pure. */
export function withPriorityIcon(icons: readonly string[], level: number | undefined): string[] {
  const next = level === undefined ? undefined : PRIORITY_ICONS[level - 1];
  const out: string[] = [];
  let replaced = false;
  for (const m of icons) {
    if (!PRIORITY_ICONS.includes(m)) out.push(m);
    else if (!replaced) {
      // The first priority marker keeps its slot; any extra (conflicting) ones are dropped.
      replaced = true;
      if (next) out.push(next);
    }
  }
  return out;
}

/** The next priority when clicking the on-canvas chip: cycle through the full 1–9 range then clear —
 *  undefined → 1 → 2 → … → 9 → undefined. Pure (drives the click-to-cycle priority chip). */
export function cyclePriority(current: number | undefined): number | undefined {
  if (current === undefined) return 1;
  if (current >= 1 && current < 9) return current + 1;
  return undefined;
}
