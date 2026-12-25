import { isDangerousUrl } from "../io/urlSafety";
import type {
  ConditionalRule,
  CrossLink,
  FilterCriteria,
  MapAttachment,
  MapNode,
  MindMapDoc,
} from "./types";

// Defensive normalisation for docs entering the app from an UNTRUSTED store — IndexedDB (which can
// hold a partially-written or schema-drifted map) or a hand-edited .json file. The model is a tree the
// projector walks with `node.children.reduce(...)` / `for (… of node.children)`, so a node whose
// `children` is missing or not an array throws and white-screens the whole app — and on the boot path
// that means an unrecoverable blank screen. normalizeDoc coerces every node to a structurally-safe
// shape (string id, string topic, real children array) so a corrupt map renders (salvaged, possibly
// empty) instead of crashing. A well-formed doc passes through value-identical.

function newId(): string {
  const c = globalThis.crypto;
  return c?.randomUUID
    ? c.randomUUID()
    : `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

const isObject = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);

/** Keep only a list's usable entries: not an array → undefined, a clean list → the same array, so a
 *  well-formed doc stays value-identical. */
function cleanList<T>(list: T[] | undefined, ok: (x: Record<string, unknown>) => boolean) {
  if (!Array.isArray(list)) return undefined;
  const usable = (x: unknown) => isObject(x) && ok(x);
  return list.every(usable) ? list : list.filter(usable);
}

/** A list without the entries that don't have a string label (or whichever `key`) or none at all. */
function stringOrNone<T extends object>(list: T[] | undefined, key: string): T[] | undefined {
  const bad = (x: T) => {
    const v = (x as Record<string, unknown>)[key];
    return v !== undefined && typeof v !== "string";
  };
  return list?.some(bad) ? list.map((x) => (bad(x) ? { ...x, [key]: undefined } : x)) : list;
}

const strings = (x: unknown): string[] =>
  Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];

/** A saved filter's criteria with the parts that every reader relies on. */
export function cleanCriteria(c: FilterCriteria): FilterCriteria {
  const text = typeof c.text === "string" ? c.text : "";
  return { ...c, text, markers: strings(c.markers), tags: strings(c.tags) };
}

/** A rule's condition with its value as text: a number is a likely thing to write by hand. */
function cleanCondition<C extends { value?: string }>(c: C): C {
  const value: unknown = c.value;
  if (value === undefined || typeof value === "string") return c;
  return { ...c, value: typeof value === "number" ? String(value) : undefined };
}

function cleanRule(raw: ConditionalRule): ConditionalRule {
  const rule = { ...cleanCondition(raw), style: plainPaints(raw.style) };
  if (raw.also !== undefined)
    rule.also = cleanList(raw.also, (c) => typeof c.kind === "string")?.map(cleanCondition);
  if (raw.icons !== undefined) rule.icons = strings(raw.icons);
  return rule;
}

const PAINTS = ["color", "background", "border", "branchColor", "accentColor", "fontFamily"];

/** Drop the colours, borders and fonts that aren't plain CSS values. They are drawn as they stand, on
 *  screen and in exported files, where a `url(…)` would call a server (and a backslash can hide one). */
function plainPaints<T extends object>(o: T): T {
  const rec = o as Record<string, unknown>;
  const bad = PAINTS.filter(
    (k) =>
      rec[k] != null && (typeof rec[k] !== "string" || /\\|(?:url|image-set)\s*\(/i.test(rec[k])),
  );
  return bad.length ? { ...o, ...Object.fromEntries(bad.map((k) => [k, undefined])) } : o;
}

/** The same for each entry of a list; a clean list stays the same array. */
function plainList<T extends object>(list: T[] | undefined): T[] | undefined {
  return list?.some((x) => plainPaints(x) !== x) ? list.map(plainPaints) : list;
}

/** A moment that a date can be made of, or none: showing any other would throw. */
function cleanTime(at: unknown): number | undefined {
  const ms = new Date(at as number).getTime();
  return Number.isNaN(ms) ? undefined : typeof at === "number" ? at : ms;
}

/** Wrong-typed nested fields: everything downstream reads through these without re-checking. */
function normalizeNested(node: MapNode): void {
  if (node.topicRich !== undefined && typeof node.topicRich !== "string")
    node.topicRich = undefined;
  if (node.style !== undefined)
    node.style = isObject(node.style) ? plainPaints(node.style) : undefined;
  if (node.branchColor !== undefined) node.branchColor = plainPaints(node).branchColor;
  if (node.image !== undefined && !(isObject(node.image) && typeof node.image.url === "string"))
    node.image = undefined;
  if (node.image && [node.image.width, node.image.height].some((n) => n != null && !(n > 0)))
    node.image = { ...node.image, width: undefined, height: undefined };
  if (node.callouts !== undefined)
    node.callouts = withIds(
      plainList(cleanList(node.callouts, (c) => typeof c.text === "string"))?.map((c) =>
        // Written into the exported SVG as coordinates.
        Number.isFinite(c.dx) && Number.isFinite(c.dy) ? c : { ...c, dx: 0, dy: 0 },
      ),
      "callout",
    );
  for (const key of ["createdAt", "modifiedAt"] as const)
    if (node[key] !== undefined) node[key] = cleanTime(node[key]);
  if (node.pos !== undefined && !(isObject(node.pos) && isPoint(node.pos))) node.pos = undefined;
  if (node.task !== undefined) {
    if (!isObject(node.task)) node.task = undefined;
    else {
      const t = { ...node.task };
      let changed = false;
      for (const key of ["start", "due"] as const)
        if (t[key] !== undefined && typeof t[key] !== "string") {
          t[key] = undefined;
          changed = true;
        }
      for (const key of ["priority", "progress", "durationDays"] as const)
        if (t[key] !== undefined && !Number.isFinite(t[key])) {
          t[key] = undefined;
          changed = true;
        }
      const names = t.resources as unknown;
      if (
        names !== undefined &&
        !(Array.isArray(names) && names.every((r) => typeof r === "string"))
      ) {
        t.resources = Array.isArray(names) ? names.filter((r) => typeof r === "string") : undefined;
        changed = true;
      }
      if (changed) node.task = t;
    }
  }
}

/** A place on the canvas. Far beyond any map, numbers get too coarse to put things side by side. */
const isPoint = (p: Record<string, unknown>): boolean =>
  [p.x, p.y].every((v) => typeof v === "number" && Math.abs(v) <= 1e7);

/** Coerce any value into a structurally-valid MapNode (recursively). Non-object children are dropped,
 *  and an id already in `seen` is replaced: ids key the canvas, so a duplicate would hide a topic and
 *  make edits hit the wrong one. References keep resolving to the first holder. */
function normalizeNode(value: unknown, seen: Set<string>): MapNode {
  const o = (value && typeof value === "object" ? value : {}) as Partial<MapNode> &
    Record<string, unknown>;
  let id = typeof o.id === "string" ? o.id : "";
  // The same new id each time, or opening a file would look like an edit to it.
  if (!id || seen.has(id)) id = `topic-${seen.size + 1}`;
  while (seen.has(id)) id += "x";
  seen.add(id);
  const children = Array.isArray(o.children)
    ? o.children.filter((c) => c && typeof c === "object").map((c) => normalizeNode(c, seen))
    : [];
  const node = {
    ...o,
    id,
    topic: typeof o.topic === "string" ? o.topic : "",
    children,
  } as MapNode;
  // A stored/hand-edited doc is untrusted (only touched when actually unsafe, so a clean doc passes
  // through value-identical): strip a script-bearing hyperlink, and keep only attachments that are
  // genuine inline `data:` URLs — a `javascript:` "attachment" would execute when its <a> is clicked
  // (the download attribute is ignored for javascript: URLs).
  // Wrong-typed scalars/lists from a hand-edited file would throw in the exporters (`.trim()` on a
  // number, `.map` on a string), so drop them rather than carry them.
  if (node.note !== undefined && typeof node.note !== "string") node.note = undefined;
  if (node.hyperlink !== undefined && typeof node.hyperlink !== "string")
    node.hyperlink = undefined;
  for (const key of ["hyperlinks", "icons", "tags", "attachments"] as const) {
    if (node[key] !== undefined && !Array.isArray(node[key])) node[key] = undefined;
  }
  if (Array.isArray(node.icons) && node.icons.some((x) => typeof x !== "string"))
    node.icons = (node.icons as unknown[]).filter((x): x is string => typeof x === "string");
  if (Array.isArray(node.tags) && node.tags.some((x) => typeof x !== "string"))
    node.tags = (node.tags as unknown[]).filter((x): x is string => typeof x === "string");
  if (typeof node.hyperlink === "string" && isDangerousUrl(node.hyperlink))
    node.hyperlink = undefined;
  // Additional hyperlinks: keep only non-empty strings with a safe scheme; drop the array entirely
  // when nothing survives, so a clean node stays lossless (no stray empty `hyperlinks: []`).
  if (Array.isArray(node.hyperlinks)) {
    const safe = (node.hyperlinks as unknown[]).filter(
      (u): u is string => typeof u === "string" && u.trim() !== "" && !isDangerousUrl(u),
    );
    if (safe.length !== node.hyperlinks.length)
      node.hyperlinks = safe.length > 0 ? safe : undefined;
  }
  if (Array.isArray(node.attachments)) {
    const safe = (node.attachments as MapAttachment[]).filter(
      (a) =>
        a &&
        typeof a === "object" &&
        typeof a.name === "string" &&
        typeof a.dataUrl === "string" &&
        a.dataUrl.startsWith("data:"),
    );
    // Drop the array entirely when nothing safe remains, so a sanitised node stays lossless (no stray
    // empty `attachments: []` that a clean node wouldn't carry).
    if (safe.length !== node.attachments.length)
      node.attachments = safe.length > 0 ? safe : undefined;
  }
  normalizeNested(node);
  return node;
}

/** A list whose entries each have an id of their own, which they are looked up and drawn by. A missing or
 *  repeated one is made from the entry's place: the same each time, or opening a file would look like an
 *  edit to it. */
function withIds<T extends { id: string }>(list: T[] | undefined, kind: string): T[] | undefined {
  if (!list) return list;
  const taken = new Set(list.map((x) => x.id));
  const seen = new Set<string>();
  const out = list.map((x, i) => {
    if (typeof x.id === "string" && x.id && !seen.has(x.id)) {
      seen.add(x.id);
      return x;
    }
    let id = `${kind}-${i + 1}`;
    while (taken.has(id)) id += "x";
    taken.add(id);
    return { ...x, id };
  });
  return out.some((x, i) => x !== list[i]) ? out : list;
}

const labelled = <T extends { id: string }>(list: T[] | undefined, kind: string): T[] | undefined =>
  withIds(stringOrNone(plainList(list), "label"), kind);

/** A link's bend and width are numbers, or the exported SVG would have NaN in it. */
const cleanLink = (link: CrossLink): CrossLink =>
  [link.curve, link.width].every((n) => n === undefined || Number.isFinite(n))
    ? link
    : { ...link, curve: undefined, width: undefined };

const hasNodeIds = (x: Record<string, unknown>): boolean =>
  Array.isArray(x.nodeIds) && x.nodeIds.every((id) => typeof id === "string");

function normalizeMeta(raw: MindMapDoc["meta"]): MindMapDoc["meta"] {
  if (!isObject(raw)) return undefined;
  let meta = plainPaints(raw);
  for (const key of ["updatedAt", "trashedAt"] as const)
    if (meta[key] !== undefined && cleanTime(meta[key]) !== meta[key])
      meta = { ...meta, [key]: cleanTime(meta[key]) };
  const { savedViews, slides } = meta;
  const views = cleanList(savedViews, (v) => isObject(v.viewport) && isPoint(v.viewport))?.map(
    (v) =>
      isObject(v.criteria)
        ? { ...v, criteria: cleanCriteria(v.criteria) }
        : { ...v, criteria: null },
  );
  const named = withIds(views, "view");
  const refs = stringOrNone(
    cleanList(slides, (s) => typeof s.nodeId === "string"),
    "note",
  );
  return named === savedViews && refs === slides
    ? meta
    : { ...meta, savedViews: named, slides: refs };
}

/** Make a loaded/parsed doc safe to project: guarantees `root` and every node carry a real children
 *  array (and a string id/topic). A well-formed doc is unchanged in value. Pure (returns a new graph). */
export function normalizeDoc(doc: MindMapDoc): MindMapDoc {
  const seen = new Set<string>();
  return {
    ...doc,
    id: typeof doc.id === "string" && doc.id ? doc.id : newId(),
    title: typeof doc.title === "string" ? doc.title : "",
    links: labelled(
      stringOrNone(
        cleanList(doc.links, (l) => typeof l.from === "string" && typeof l.to === "string"),
        "type",
      )?.map(cleanLink),
      "link",
    ),
    boundaries: labelled(cleanList(doc.boundaries, hasNodeIds), "boundary"),
    summaries: labelled(cleanList(doc.summaries, hasNodeIds), "summary"),
    rules: withIds(
      plainList(cleanList(doc.rules, (r) => isObject(r.style)))?.map(cleanRule),
      "rule",
    ),
    shapes: labelled(
      cleanList(
        doc.shapes,
        (s) =>
          isObject(s.pos) &&
          isPoint(s.pos) &&
          isObject(s.size) &&
          Number.isFinite(s.size.w) &&
          Number.isFinite(s.size.h),
      ),
      "shape",
    ),
    backdrop: isObject(doc.backdrop) ? plainPaints(doc.backdrop) : undefined,
    meta: normalizeMeta(doc.meta),
    root: normalizeNode(doc.root, seen),
    floatingTopics: Array.isArray(doc.floatingTopics)
      ? doc.floatingTopics
          .filter((f) => f && typeof f === "object")
          .map((f) => normalizeNode(f, seen))
      : undefined,
  };
}
