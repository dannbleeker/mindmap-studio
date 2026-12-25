import { markerImage } from "../../icons";
import { dropIllegalXml } from "../../io/xml";
import { buildLegend } from "../../legend";
import type { MapNode, MindMapDoc } from "../../model/types";
import { priorityColor, priorityLabel } from "../../priority";
import { checkPath, piePath } from "../../progress";
import { formatDateShort, isOverdue, taskInfoLine } from "../../taskDate";
import type { LayoutKind } from "../contract";
import { arrowHeadPath } from "./arrowhead";
import { backdropGeometry } from "./backdrop";
import { type BoundaryBox, boundaryBoxes } from "./boundaryGeometry";
import { type BraceGroup, braceGeometry, bracePath } from "./brace";
import { canvasShapeGeometry } from "./canvasShapes";
import {
  type AttachSide,
  type Box,
  attachSideFor,
  axisForLayoutKind,
  bowToClear,
  bowedBranchBox,
  branchRender,
  computeAxisByParent,
  crosslinkBezier,
  floatingPoints,
  isTaperBranch,
  linkLabelWidth,
  linkPillWidth,
  outlineOf,
  pillSpot,
} from "./floating";
import {
  type Rect,
  borderWidth,
  boundaryPath,
  dashArray,
  matchBorderColor,
  r2,
  svgId,
} from "./geometry";
import { INFO_FONT } from "./layout";
import { resolveLevelBox } from "./levelBox";
import { type HopSegment, hopPath } from "./lineJumps";
import { MARKER_ROW, markerRows } from "./markerRows";
import { project } from "./project";
import { isGeometric, shapeInset, shapeOverlayPath, shapePath } from "./shapes";
import {
  BRACE_STROKE,
  PICTURE_TEXT_SVG_DEF,
  TOPIC_SHADOW_SVG_DEF,
  fillInk,
  levelFontSize,
  pageInk,
  readableTextOn,
  resolveBoundaryStyle,
  resolveCalloutStyle,
  resolveLinkStyle,
  resolveSummaryStyle,
  resolveTopicFill,
  summaryLabel,
} from "./style";
import { placeSummaries } from "./summaryGeometry";
import { estimateLabelWidth, estimateTextWidth, labelUnits, widthUnits, wrapText } from "./text";
import type { FlowEdge, TopicNode } from "./types";

// Author a clean, standalone SVG of the map directly from the canonical model + the live
// node rects — emitting native <text> from the start (no foreignObject), so it renders
// everywhere and flows through useMapExports.cleanSvg() (sanitizeSvg stays the XSS guard,
// inlineSvgText becomes a harmless pass-through). It reuses the canvas's own tapered-ribbon
// and floating-edge geometry — and the boundary/cross-link colours from ./style — so the
// export matches the screen, and it carries arrow + boundary *labels* (which a foreignObject-
// based export drops).

/** A node's on-screen box, the lines its label and task info were drawn in and the widths of its tags and task chips, the export's input. */
export type NodeRect = Rect & {
  labelLines?: string[];
  tagWidths?: number[];
  /** The lines of each tag: one too long for a narrow topic wraps within its chip. */
  tagLines?: (string[] | undefined)[];
  chipWidths?: number[];
  markerWidths?: number[];
  /** The width that the rows of these have there. */
  rowWidth?: number;
  infoLines?: string[];
};

// Exporter-specific spacing: text/image insets inside a node box, and the viewBox margin.
const PAD = 12;
/** The height one line of a topic's task info takes. */
const INFO_LINE = 15;
const ROOT_PAD = 18;
/** The height of one line in a tag chip, and the gap between their rows. */
const TAG_LINE = 15;
const TAG_GAP = 4;
const CHIP_ROW = 22;
const LEGEND_INSET = 12;
const LEGEND_ROW = 17;
/** Padding around the map bounds in the export viewBox; shared with the on-canvas background-image
 *  layer (BackgroundImage.tsx) so the screen and the export cover the same region — canvas == export. */
export const EXPORT_MARGIN = 40;

/** Only pictures embedded in the map go into an export: a remote URL (from a hand-made or hostile map
 *  file) would make whoever opens the exported file call out to that server. */
function inlineImage(url: unknown): string | undefined {
  return typeof url === "string" && /^data:image\//i.test(url) ? url : undefined;
}

function esc(s: unknown): string {
  return dropIllegalXml(String(s)) // a map file can hold a number, such as fontWeight: 700
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A topic's corner radius in pixels: its own, 0 included, or the default. */
function cornerRadius(own: string | undefined): number {
  const px = Number.parseFloat(own ?? "");
  return Number.isFinite(px) ? px : 11;
}

/** A task-completion pie as an SVG string (mirrors the on-canvas ProgressPie via piePath). */
function pieSvg(cx: number, cy: number, r: number, fraction: number): string {
  const f = Math.max(0, Math.min(1, fraction));
  const fill = f >= 1 ? "#27852f" : "#3b8bd4";
  const base = `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r2(r)}" fill="#fff" stroke="rgba(0,0,0,0.35)" stroke-width="1"/>`;
  if (f >= 1) {
    const tick = `<path d="${checkPath(cx, cy, r)}" fill="none" stroke="#fff" stroke-width="${r2(Math.max(1.2, r * 0.3))}" stroke-linecap="round" stroke-linejoin="round"/>`;
    return `${base}<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r2(r)}" fill="${fill}"/>${tick}`;
  }
  if (f <= 0) return base;
  return `${base}<path d="${piePath(cx, cy, r, f)}" fill="${fill}"/>`;
}

function boxOf(rect: NodeRect): Box {
  return { cx: rect.x + rect.w / 2, cy: rect.y + rect.h / 2, w: rect.w, h: rect.h };
}

/** Parse a CSS border shorthand ("2px solid #e23") into width + colour. */
function parseBorder(border: string | undefined): { width: number; color: string } | null {
  if (!border) return null;
  const width = borderWidth(border);
  const color = matchBorderColor(border);
  return color ? { width, color } : null;
}

const weightAttr = (weight?: string) =>
  weight && weight !== "400" && weight !== "normal" ? ` font-weight="${esc(weight)}"` : "";

/** Whether a text runs from right to left: its first letter is Hebrew, Arabic or the like. */
const isRtl = (text: string) =>
  /^\P{L}*(?=[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc])\p{L}/u.test(text);

const RTL = ' direction="rtl" unicode-bidi="isolate"';
/** The words of a one-line label, from right to left where that is how they run. */
const labelText = (text: string) => (isRtl(text) ? `<tspan${RTL}>${esc(text)}</tspan>` : esc(text));

/** For each drawn line of a title whether it runs from right to left. Every line that was typed has a direction
 *  of its own, and the drawn lines it wraps to share that. */
function rtlLines(lines: string[], title: string): boolean[] {
  const size = (s: string) => s.replace(/\s/g, "").length;
  const typed = title.split("\n");
  let at = 0;
  let taken = 0;
  return lines.map((line) => {
    if (line.trim()) while (at < typed.length - 1 && !typed[at].trim()) at++;
    const rtl = isRtl(typed[at] ?? "");
    taken += size(line);
    if (at < typed.length - 1 && taken >= size(typed[at])) {
      at++;
      taken = 0;
    }
    return rtl;
  });
}

/** A multi-line <text> centred vertically between top..bottom; left-aligned at x, or centred on x
 *  when `anchor` is "middle" (used for the root topic, whose label is horizontally centred). */
function textBlock(
  lines: string[],
  x: number,
  top: number,
  bottom: number,
  fontSize: number,
  color: string,
  weight?: string,
  fontFamily?: string,
  anchor: "start" | "middle" = "start",
  dimPrefix?: string,
  decoration?: string,
  tail = "",
  rtl: boolean[] = [],
): string {
  if (lines.length === 0) return "";
  // As on the canvas, but closer where the export needed a line more than the box was made for.
  const room = (bottom - top) / lines.length;
  const lineHeight = Math.max(fontSize * 1.2, Math.min(fontSize * 1.35, room));
  const centre = (top + bottom) / 2 + fontSize * 0.34;
  const firstBaseline = centre - ((lines.length - 1) * lineHeight) / 2;
  const anchorAttr = anchor === "middle" ? ` text-anchor="middle"` : "";
  const attrs = `x="${r2(x)}"${anchorAttr} font-family="${esc(fontFamily || "sans-serif")}" font-size="${fontSize}" fill="${esc(color)}"${weightAttr(weight)}`;
  // A leading outline number is de-emphasised (matches the canvas span at opacity 0.55).
  const lead = dimPrefix ? `<tspan opacity="0.55">${esc(dimPrefix)} </tspan>` : "";
  // A line under or through the title leaves out that number, and the icons after the title (`tail`).
  const drawn = (line: string, i: number) => {
    const icons = i < lines.length - 1 ? "" : line === tail.trim() ? line : tail;
    const own = line.slice(0, line.length - icons.length);
    const look = (decoration ? ` text-decoration="${esc(decoration)}"` : "") + (rtl[i] ? RTL : "");
    const title = look && own ? `<tspan${look}>${esc(own)}</tspan>` : esc(own);
    return `${i === 0 ? lead : ""}${title}${icons}`;
  };
  if (lines.length === 1) {
    return `<text ${attrs} y="${r2(firstBaseline)}">${drawn(lines[0], 0)}</text>`;
  }
  let down = 0; // since the last line that was drawn: an empty tspan's dy isn't kept everywhere
  let tspans = "";
  lines.forEach((line, i) => {
    if (i > 0) down += lineHeight;
    if (!line) return;
    tspans += `<tspan x="${r2(x)}"${i > 0 ? ` dy="${r2(down)}"` : ""}>${drawn(line, i)}</tspan>`;
    down = 0;
  });
  return `<text ${attrs} y="${r2(firstBaseline)}">${tspans}</text>`;
}

interface CalloutBox {
  ax: number; // node anchor (right-centre)
  ay: number;
  x: number; // bubble rect
  y: number;
  w: number;
  h: number;
  text: string;
  /** Wrapped text lines (the canvas bubble wraps at max-width 180; the export mirrors it). */
  lines: string[];
  /** Per-callout colour override (resolved at emit time so canvas == export). */
  color?: string;
}

/** Walk the model for callouts and resolve each to a bubble box anchored to its node's rect. */
function collectCallouts(doc: MindMapDoc, rects: Map<string, NodeRect>): CalloutBox[] {
  const out: CalloutBox[] = [];
  const walk = (n: MapNode): void => {
    const r = rects.get(n.id);
    if (r) {
      for (const c of n.callouts ?? []) {
        const text = c.text || "…";
        // Wrap like the canvas bubble (max-width 180, padding 8, font 12) and grow the bubble height
        // to the wrapped line count — so a multi-line callout isn't clipped to one strip in the export.
        const lines = wrapText(text, (164 * widthUnits(text)) / labelUnits(text), 12);
        const longest = Math.max(1, ...lines.map(labelUnits));
        out.push({
          ax: r.x + r.w,
          ay: r.y + r.h / 2,
          x: r.x + r.w + c.dx,
          y: r.y + r.h / 2 + c.dy,
          w: Math.max(36, Math.min(180, longest * 6.6 + 16)),
          h: lines.length * 16 + 8,
          text,
          lines,
          color: c.color,
        });
      }
    }
    for (const child of n.children) walk(child);
  };
  walk(doc.root);
  for (const f of doc.floatingTopics ?? []) walk(f);
  return out;
}

/** SVG for every boundary enclosure (shape path + soft gradient), sized to its members'
 *  rects — the same geometry + resolver the canvas overlay uses (canvas == export). */
function emitBoundaries(doc: MindMapDoc, boxes: BoundaryBox[]): string[] {
  const out: string[] = [];
  for (const { boundary: b, x, y, w, h } of boxes) {
    const bs = resolveBoundaryStyle(b.color, doc.meta?.accentColor);
    const gid = svgId("bgrad", b.id);
    const da = dashArray(b.dash);
    const dashAttr = da ? ` stroke-dasharray="${da}"` : "";
    out.push(
      `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${esc(bs.fillTop)}"/><stop offset="1" stop-color="${esc(bs.fillBottom)}"/></linearGradient></defs>`,
      `<path d="${boundaryPath(b.shape, x, y, w, h)}" fill="url(#${gid})" stroke="${esc(bs.stroke)}" stroke-width="1.5"${dashAttr}/>`,
    );
  }
  return out;
}

/** The boundaries' title-tabs, which lie in front of the topics as on the canvas. */
function emitBoundaryLabels(doc: MindMapDoc, boxes: BoundaryBox[]): string[] {
  return boxes.flatMap(({ boundary, label, tab }) => {
    if (!tab) return [];
    const { stroke } = resolveBoundaryStyle(boundary.color, doc.meta?.accentColor);
    return [
      `<rect x="${r2(tab.x)}" y="${r2(tab.y)}" width="${r2(tab.w)}" height="${tab.h}" rx="6" fill="${esc(stroke)}"/>`,
      `<text x="${r2(tab.x + 6)}" y="${r2(tab.y + 13.5)}" font-family="sans-serif" font-size="11.5" font-weight="600" fill="${readableTextOn(stroke)}">${labelText(label)}</text>`,
    ];
  });
}

/** Where each summary's bracket and label go: the place the canvas has them. */
function summaryBoxes(doc: MindMapDoc, rects: ReadonlyMap<string, Rect>, kind: LayoutKind) {
  const summaries = doc.summaries ?? [];
  return placeSummaries(summaries, rects, doc.root.id, kind, doc.boundaries).flatMap((place, i) =>
    place
      ? [
          {
            ...place,
            id: summaries[i].id,
            text: summaryLabel(summaries[i].label),
            color: summaries[i].color,
          },
        ]
      : [],
  );
}

/** SVG for every summary bracket (a "[" / "]" spine + label beside a node subtree), sized to its
 *  members' rects — the same resolver the canvas uses (canvas == export). */
function emitSummaries(summaries: ReturnType<typeof summaryBoxes>): string[] {
  const out: string[] = [];
  for (const { color, text, side, bracket, label } of summaries) {
    const { x, y, w, h } = bracket;
    // The three sides of the bracket's box that aren't towards the topics.
    const corners = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ];
    const first = { right: 0, bottom: 1, left: 2, top: 3 }[side];
    const d = [0, 1, 2, 3].map((i) => corners[(first + i) % 4].map(r2).join(" ")).join(" L ");
    const ss = resolveSummaryStyle(color);
    out.push(`<path d="M ${d}" fill="none" stroke="${esc(ss.stroke)}" stroke-width="2"/>`);
    out.push(
      `<rect x="${r2(label.x)}" y="${r2(label.y + 1)}" width="${r2(label.w)}" height="20" rx="8" fill="${esc(ss.labelBg)}" stroke="${esc(ss.labelBorder)}"/>`,
      `<text x="${r2(label.x + 6)}" y="${r2(label.y + 15)}" font-family="sans-serif" font-size="12" font-weight="600" fill="${esc(ss.labelColor)}">${labelText(text)}</text>`,
    );
  }
  return out;
}

/** SVG for the diagram backdrop frame (onion / funnel / Venn), behind everything. */
function emitBackdrop(bd: ReturnType<typeof backdropGeometry>): string[] {
  return bd.shapes.map((s) =>
    s.type === "circle"
      ? `<circle cx="${r2(s.cx ?? 0)}" cy="${r2(s.cy ?? 0)}" r="${r2(s.r ?? 0)}" fill="${esc(s.fill)}" stroke="${esc(s.stroke)}" stroke-width="2"/>`
      : `<path d="${s.d ?? ""}" fill="${esc(s.fill)}" stroke="${esc(s.stroke)}" stroke-width="2"/>`,
  );
}

/** SVG for the free background shapes + smart containers (items 23 + 22), behind the topics. Shares the
 *  canvasShapes geometry the on-canvas overlay uses, so the export matches the screen (canvas == export). */
function emitShapes(doc: MindMapDoc): string[] {
  const out: string[] = [];
  for (const shape of doc.shapes ?? []) {
    for (const p of canvasShapeGeometry(shape).prims) {
      if (p.t === "rect")
        out.push(
          `<rect x="${r2(p.x)}" y="${r2(p.y)}" width="${r2(p.w)}" height="${r2(p.h)}" rx="${p.rx}" fill="${esc(p.fill)}" stroke="${esc(p.stroke)}" stroke-width="2"/>`,
        );
      else if (p.t === "ellipse")
        out.push(
          `<ellipse cx="${r2(p.cx)}" cy="${r2(p.cy)}" rx="${r2(p.rx)}" ry="${r2(p.ry)}" fill="${esc(p.fill)}" stroke="${esc(p.stroke)}" stroke-width="2"/>`,
        );
      else if (p.t === "path")
        out.push(
          `<path d="${p.d}" fill="${esc(p.fill)}" stroke="${esc(p.stroke)}" stroke-width="2"/>`,
        );
      else if (p.t === "line")
        out.push(
          `<line x1="${r2(p.x1)}" y1="${r2(p.y1)}" x2="${r2(p.x2)}" y2="${r2(p.y2)}" stroke="${esc(p.stroke)}" stroke-width="1.5"/>`,
        );
      else
        out.push(
          `<text x="${r2(p.x)}" y="${r2(p.y)}" font-family="sans-serif" font-size="14" font-weight="600" fill="${esc(p.fill)}" text-anchor="${p.anchor}">${esc(p.s)}</text>`,
        );
    }
  }
  return out;
}

/** SVG for the anchored callout bubbles (dashed connector + sticky-note bubble + wrapped text),
 *  drawn on top — the same per-callout resolver the canvas uses (canvas == export). */
function emitCallouts(callouts: CalloutBox[]): string[] {
  const out: string[] = [];
  for (const c of callouts) {
    const cs = resolveCalloutStyle(c.color);
    const rtl = rtlLines(c.lines, c.text);
    const words = (l: string, i: number) => (rtl[i] ? `<tspan${RTL}>${esc(l)}</tspan>` : esc(l));
    const tspans = c.lines
      .map(
        (l, i) => `<tspan x="${r2(c.x + 8)}" y="${r2(c.y + 15 + i * 16)}">${words(l, i)}</tspan>`,
      )
      .join("");
    out.push(
      `<line x1="${r2(c.ax)}" y1="${r2(c.ay)}" x2="${r2(c.x)}" y2="${r2(c.y + 10)}" stroke="${esc(cs.connector)}" stroke-width="1.5" stroke-dasharray="3 3"/>`,
      `<rect x="${r2(c.x)}" y="${r2(c.y)}" width="${r2(c.w)}" height="${r2(c.h)}" rx="8" fill="${esc(cs.bg)}" stroke="${esc(cs.stroke)}"/>`,
      `<text font-family="sans-serif" font-size="12" fill="${esc(cs.text)}">${tspans}</text>`,
    );
  }
  return out;
}

/** The box of every topic that is drawn, by id. */
export function drawnRects(
  nodes: readonly {
    id: string;
    position: { x: number; y: number };
    hidden?: boolean;
    measured?: { width?: number; height?: number };
  }[],
): Map<string, NodeRect> {
  const rects = new Map<string, NodeRect>();
  for (const n of nodes)
    if (!n.hidden && n.measured?.width)
      rects.set(n.id, { ...n.position, w: n.measured.width, h: n.measured.height ?? 0 });
  return rects;
}

/** The box around everything drawn for the map: topics, boundaries, callouts, summaries, relationships,
 *  backdrop and shapes. Without the margin. */
export function mapBounds(
  doc: MindMapDoc,
  rects: Map<string, NodeRect>,
  edges: FlowEdge[],
  kind: LayoutKind,
  summaries = summaryBoxes(doc, rects, kind),
): { x: number; y: number; w: number; h: number } {
  const bd = doc.backdrop ? backdropGeometry(doc.backdrop) : null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const r of rects.values()) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  for (const b of boundaryBoxes(doc.boundaries ?? [], rects)) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.tab?.y ?? b.y, b.y);
    maxX = Math.max(maxX, b.x + b.w, b.tab ? b.tab.x + b.tab.w : b.x);
    maxY = Math.max(maxY, b.y + b.h);
  }
  for (const c of collectCallouts(doc, rects)) {
    minX = Math.min(minX, c.x);
    minY = Math.min(minY, c.y);
    maxX = Math.max(maxX, c.x + c.w);
    maxY = Math.max(maxY, c.y + c.h);
  }
  for (const { bracket: b, label: l } of summaries) {
    minX = Math.min(minX, b.x, l.x);
    minY = Math.min(minY, b.y, l.y);
    maxX = Math.max(maxX, b.x + b.w, l.x + l.w);
    maxY = Math.max(maxY, b.y + b.h, l.y + l.h);
  }
  // A relationship can bow well clear of the topics: its label sits at the furthest point.
  for (const e of edges) {
    const sr = rects.get(e.source);
    const tr = rects.get(e.target);
    if (!e.data || !sr || !tr) continue;
    if (!e.data.crosslink) {
      // So can a branch that goes around a topic in its way.
      const { attachSide, attachBow } = e.data;
      if (!attachSide || !attachBow) continue;
      const b = bowedBranchBox(boxOf(sr), boxOf(tr), attachSide, attachBow);
      minX = Math.min(minX, b.x0);
      minY = Math.min(minY, b.y0);
      maxX = Math.max(maxX, b.x1);
      maxY = Math.max(maxY, b.y1);
      continue;
    }
    const { sx, sy, tx, ty } = floatingPoints(boxOf(sr), boxOf(tr));
    const { labelX, labelY } = crosslinkBezier(
      sx,
      sy,
      tx,
      ty,
      doc.meta?.lineJumps ? 0 : e.data.curve,
    );
    const half = typeof e.label === "string" ? linkLabelWidth(e.label) / 2 : 0;
    minX = Math.min(minX, labelX - half);
    minY = Math.min(minY, labelY);
    maxX = Math.max(maxX, labelX + half);
    maxY = Math.max(maxY, labelY);
  }
  if (bd && bd.shapes.length > 0) {
    minX = Math.min(minX, bd.bbox.x);
    minY = Math.min(minY, bd.bbox.y);
    maxX = Math.max(maxX, bd.bbox.x + bd.bbox.w);
    maxY = Math.max(maxY, bd.bbox.y + bd.bbox.h);
  }
  for (const shape of doc.shapes ?? []) {
    minX = Math.min(minX, shape.pos.x);
    minY = Math.min(minY, shape.pos.y);
    maxX = Math.max(maxX, shape.pos.x + shape.size.w);
    maxY = Math.max(maxY, shape.pos.y + shape.size.h);
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 100;
    maxY = 100;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function buildFlowSvg(
  doc: MindMapDoc,
  rects: Map<string, NodeRect>,
  palette: string[],
  cssVar: Record<string, string>,
  numbered = false,
  today = "",
  braces?: BraceGroup[],
  kind: LayoutKind = "side",
  transparent = false,
  // The map `doc` is a part of, when only a branch is exported. Colours, numbers and level styling depend
  // on a topic's place in the whole map; what isn't in `rects` isn't drawn.
  whole: MindMapDoc = doc,
  // The map that `whole` is itself a branch of, when that is shown alone on the canvas.
  map: MindMapDoc = whole,
  // The boxes of all that `whole` shows: beside them each summary found its place on the canvas.
  around: ReadonlyMap<string, Rect> = rects,
): string {
  const { nodes, edges: projected } = project(whole, palette, numbered, kind, undefined, map);
  const boundaries = boundaryBoxes(doc.boundaries ?? [], rects);
  const callouts = collectCallouts(doc, rects);
  const own = new Set(doc.summaries?.map((s) => s.id));
  // A branch shown alone goes without the map's summaries and boundaries, an export of one inside it doesn't.
  const { boundaries: allBoundaries, summaries: allSummaries } = map;
  const summaries = summaryBoxes(
    { ...whole, boundaries: allBoundaries, summaries: allSummaries },
    around,
    kind,
  ).filter((s) => own.has(s.id));
  const bd = doc.backdrop ? backdropGeometry(doc.backdrop) : null;
  const nodeBg = cssVar["--bgcolor"] ?? "#ffffff";
  const color = cssVar["--color"] ?? "#2c2c2a";
  const rootBg = cssVar["--root-bgcolor"] ?? "#1b8a5e"; // match TopicNode's var(--mm-root-bg, …) fallback
  const rootColor = cssVar["--root-color"] ?? "#ffffff";
  const pageBg = doc.meta?.background || cssVar["--main-bgcolor"] || "#ffffff";

  // Branch attach-side per parent — one shared origin per side so sibling branches fan without
  // crossing. The SAME computation the canvas uses in sync() (canvas == export).
  const axisByParent = computeAxisByParent(
    projected,
    (id) => {
      const r = rects.get(id);
      return r ? boxOf(r) : undefined;
    },
    axisForLayoutKind(kind),
  );
  // All node boxes — obstacle-aware routing bows a branch around any box in its straight path
  // (the SAME computation FlowMindMap.sync() stashes on data.attachBow → canvas == export).
  const allBranchBoxes = [...rects.entries()].map(([id, r]) => ({ id, box: boxOf(r) }));

  const outlines = new Map(nodes.map((n) => [n.id, outlineOf(n.data)]));
  const boxes = new Map(
    [...rects].map(([id, r]) => [id, { ...boxOf(r), outline: outlines.get(id) }] as const),
  );
  const forked = new Set(braces?.map((b) => b.parentId));
  const edges = projected.map((e): FlowEdge => {
    const parent = boxes.get(e.source);
    const child = boxes.get(e.target);
    // Brace map replaces the tapered ribbons with "{" forks, so they need no way around anything.
    if (!e.data || e.data.crosslink || !parent || !child || forked.has(e.source)) return e;
    const attachSide = attachSideFor(parent, child, axisByParent.get(e.source) ?? "h");
    // Only the tapered ribbon honours the bow, so skip it for the other styles (as sync does).
    const attachBow = isTaperBranch(e.data)
      ? bowToClear(parent, child, attachSide, allBranchBoxes, e.source, e.target)
      : 0;
    return { ...e, data: { ...e.data, attachSide, attachBow } };
  });

  const bounds = mapBounds(doc, rects, edges, kind, summaries);
  let minX = bounds.x;
  const minY = bounds.y;
  const maxX = bounds.x + bounds.w;
  const maxY = bounds.y + bounds.h;
  // The legend sits in the top-left corner: all of it must fit, and none of it may cover the map.
  const legendRows = doc.meta?.legend ? buildLegend(doc) : [];
  const legendBox = legendSize(legendRows);
  const legendRight = minX - EXPORT_MARGIN + LEGEND_INSET + legendBox.w;
  const legendBottom = minY - EXPORT_MARGIN + LEGEND_INSET + legendBox.h;
  const drawn = [
    ...rects.values(),
    ...boundaries.flatMap((b) => (b.tab ? [b, b.tab] : [b])),
    ...summaries.flatMap((s) => [s.bracket, s.label]),
    ...callouts,
    ...(doc.shapes ?? []).map((s) => s.pos),
  ];
  if (drawn.some((r) => r.x < legendRight && r.y < legendBottom) && legendRows.length)
    minX = Math.min(minX, minX - (legendBox.w + 2 * LEGEND_INSET - EXPORT_MARGIN));
  const vbX = minX - EXPORT_MARGIN;
  const vbY = minY - EXPORT_MARGIN;
  const vbW = Math.max(maxX - minX + 2 * EXPORT_MARGIN, legendBox.w + 2 * LEGEND_INSET);
  const vbH = Math.max(maxY - minY + 2 * EXPORT_MARGIN, legendBox.h + 2 * LEGEND_INSET);

  const parts: string[] = [];

  // Dedicated diagram backdrop (onion / funnel / Venn frame), behind everything else.
  if (bd) parts.push(...emitBackdrop(bd));

  // Free background shapes + smart containers, above the backdrop but behind boundaries + topics.
  parts.push(...emitShapes(doc));

  // Brace-map fork connectors (one per parent), behind boundaries and lines, from the shared geometry — canvas == export.
  if (braces) {
    for (const b of braces) {
      const rectOf = (id: string) => {
        const rect = rects.get(id);
        return rect && { ...rect, outline: outlines.get(id) };
      };
      const parent = rectOf(b.parentId);
      const kids = b.childIds.map(rectOf).filter((rr) => rr !== undefined);
      if (!parent || kids.length === 0) continue;
      parts.push(
        `<path d="${bracePath(braceGeometry(parent, kids))}" fill="none" stroke="${BRACE_STROKE}" stroke-width="2"/>`,
      );
    }
  }

  // Boundaries (behind everything) — an extracted emitter; the same geometry + resolvers the canvas
  // overlays use, so the bytes are identical (canvas == export).
  parts.push(...emitBoundaries(doc, boundaries));

  // Line-jumps: when on, every relationship line is drawn as its chord with semicircular hops cut
  // in at crossings — from the shared helper the canvas edge also uses (canvas == export). Build all
  // relationship chords up front, in the same crosslink order the canvas sees (doc.links order, the
  // order project() emits them), so the deterministic hopper choice matches the screen.
  const lineJumps = Boolean(doc.meta?.lineJumps);
  const hopSegments: HopSegment[] = [];
  if (lineJumps) {
    let order = 0;
    for (const e of edges) {
      if (!e.data?.crosslink) continue;
      const sb = boxes.get(e.source);
      const tb = boxes.get(e.target);
      if (!sb || !tb) continue;
      const { sx, sy, tx, ty } = floatingPoints(sb, tb);
      hopSegments.push({
        id: e.id,
        order: order++,
        sx,
        sy,
        tx,
        ty,
        fromId: e.source,
        toId: e.target,
      });
    }
  }

  // Edges. The relationships' pills and labels are HTML over every line on the canvas, so they go last here.
  const overLines: string[] = [];
  for (const e of edges) {
    const sr = rects.get(e.source);
    const tr = rects.get(e.target);
    if (!sr || !tr) continue;
    const parent = boxes.get(e.source) ?? boxOf(sr);
    const child = boxes.get(e.target) ?? boxOf(tr);
    if (e.data?.crosslink) {
      const { sx, sy, tx, ty } = floatingPoints(parent, child);
      // Resolve colour / width / dash + arrow placement from the SAME helper the canvas edge uses,
      // so a styled relationship exports byte-for-byte identically (canvas == export).
      const {
        color: clColor,
        width: clWidth,
        dasharray,
        arrowAtTarget,
        arrowAtSource,
      } = resolveLinkStyle(e.data, doc.meta?.accentColor);
      // Hopped chord when line-jumps is on; otherwise the gentle S-bezier from the SAME helper the
      // canvas edge uses, so the relationship bows identically on screen and here (canvas == export).
      const self = lineJumps ? hopSegments.find((seg) => seg.id === e.id) : undefined;
      const {
        path: bezier,
        labelX,
        labelY,
        c1x,
        c1y,
        c2x,
        c2y,
        ...pill
      } = crosslinkBezier(sx, sy, tx, ty, lineJumps ? 0 : e.data?.curve);
      const linePath = self ? hopPath(self, hopSegments) : bezier;
      const dashAttr = dasharray ? ` stroke-dasharray="${dasharray}"` : "";
      parts.push(
        `<path d="${linePath}" fill="none" stroke="${esc(clColor)}" stroke-width="${clWidth}"${dashAttr}/>`,
      );
      // Directional arrowhead(s) — same builder the canvas uses, at whichever end(s) carry one.
      // Arrowhead scales with the line weight (a thick relationship gets a proportionally larger head).
      const headSize = 6 + clWidth * 2;
      if (arrowAtTarget)
        parts.push(
          `<path d="${arrowHeadPath(tx, ty, c2x, c2y, headSize)}" fill="${esc(clColor)}"/>`,
        );
      if (arrowAtSource)
        parts.push(
          `<path d="${arrowHeadPath(sx, sy, c1x, c1y, headSize)}" fill="${esc(clColor)}"/>`,
        );
      const { linkType, showLinkTypes } = e.data;
      const label = typeof e.label === "string" ? e.label : "";
      if (showLinkTypes && linkType && linkType !== "relates-to") {
        // The type pill, where the canvas has it: further along the curve, clear of the label.
        const { pillX, pillY } = pillSpot({ labelX, labelY, ...pill }, label, linkType);
        const w = linkPillWidth(linkType);
        overLines.push(
          `<rect x="${r2(pillX - w / 2)}" y="${r2(pillY - 7.5)}" width="${r2(w)}" height="15" rx="7.5" fill="${esc(clColor)}"/>`,
          `<text x="${r2(pillX)}" y="${r2(pillY + 3.5)}" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="600" fill="${readableTextOn(clColor)}">${esc(linkType)}</text>`,
        );
      }
      if (label) {
        // Centred on the curve, on the same backing as the canvas edge's label.
        const w = linkLabelWidth(label);
        overLines.push(
          `<rect x="${r2(labelX - w / 2)}" y="${r2(labelY - 9)}" width="${r2(w)}" height="18" rx="4" fill="${esc(nodeBg)}"/>`,
          `<text x="${r2(labelX)}" y="${r2(labelY + 4)}" text-anchor="middle" font-family="sans-serif" font-size="12" fill="${esc(clColor)}">${labelText(label)}</text>`,
        );
      }
    } else if (!forked.has(e.source)) {
      // Brace map replaces the tapered ribbons with "{" forks (drawn below), so skip them here.
      const side: AttachSide = e.data?.attachSide ?? "right";
      // A filled ribbon for the organic taper; a uniform stroke for elbow/curved/straight/dashed.
      const br = branchRender(parent, child, side, e.data ?? {}, e.data?.attachBow);
      if (br.fill) {
        parts.push(`<path d="${br.d}" fill="${esc(br.fill)}"/>`);
      } else {
        const dashAttr = br.dash ? ` stroke-dasharray="${br.dash}"` : "";
        parts.push(
          `<path d="${br.d}" fill="none" stroke="${esc(br.stroke ?? "")}" stroke-width="${br.width}" stroke-linejoin="round"${dashAttr}/>`,
        );
      }
    }
  }

  parts.push(...overLines);

  // Each node's SVG, emitted into `parts`: the level-styled box / fill / underline, an image, the
  // marker row, the wrapped title, the task chips + info line, and the collapsed-count glyph. Pulled
  // into one named local (capturing the resolved theme colours computed above) so the main flow below
  // reads as a tight loop. Mirrors the canvas TopicNode (canvas == export).
  const emitNode = (n: TopicNode, r: NodeRect): void => {
    const d = n.data;
    // Conditional-formatting style sits under the node's own style (manual wins) — matches the canvas.
    const st = d.condStyle ? { ...d.condStyle, ...d.style } : d.style;
    const pad = d.isRoot ? ROOT_PAD : PAD;
    // Geometric shapes (diamond/ellipse/…) paint an SVG path — the same builder the canvas
    // uses — so the export matches the screen; the rest stay rounded rects. Insets keep text
    // inside a narrowing outline.
    const shape = st?.shape;
    const geom = isGeometric(shape);
    // Level-based styling — mirrors the canvas TopicNode (canvas == export): depth-1 mains are FILLED
    // with the branch colour; depth-3+ leaves drop the box for a branch-colour underline. Manual style
    // (a set background / border) wins and reverts the node to a normal bordered card.
    const { filledMain, underlineLeaf } = resolveLevelBox({
      isRoot: d.isRoot,
      geom,
      depth: d.depth,
      style: st,
    });
    // Branch-derived fill (tint/gradient); a gradient emits a per-node <linearGradient> def, the
    // canvas paints the same stops via a CSS linear-gradient (canvas == export).
    const tf = resolveTopicFill({
      mode: st?.fill,
      background: st?.background,
      branchColor: d.isRoot ? rootBg : d.branchColor,
    });
    // A geometric outline is filled with the plain colour, as on the canvas.
    const gradId = tf?.gradient && !geom ? svgId("nfill", n.id) : null;
    if (tf?.gradient && gradId) {
      parts.push(
        `<defs><linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${esc(tf.gradient.top)}"/><stop offset="1" stop-color="${esc(tf.gradient.bottom)}"/></linearGradient></defs>`,
      );
    }
    const fill = tf
      ? gradId
        ? `url(#${gradId})`
        : tf.solid
      : filledMain
        ? d.branchColor
        : underlineLeaf
          ? "none"
          : (st?.background ?? (d.isRoot ? rootBg : nodeBg));
    // Image fill: a picture covers the whole card, cut to its outline.
    const imageFill = underlineLeaf ? undefined : inlineImage(st?.fillImage);
    const textColor = imageFill
      ? (st?.color ?? "#ffffff")
      : (st?.color ??
        // On the theme's own colour the central topic keeps the theme's text, shaded or not.
        (d.isRoot && !st?.background && st?.fill !== "tint" ? rootColor : tf?.text) ??
        (filledMain
          ? readableTextOn(d.branchColor)
          : underlineLeaf
            ? pageInk(color, pageBg)
            : (fillInk(st?.background) ?? (d.isRoot ? rootColor : color))));
    // Never past a half circle, as CSS has it: SVG would turn a pill into an ellipse.
    const radius = Math.min(
      underlineLeaf ? 0 : d.isRoot && !st?.borderRadius ? 16 : cornerRadius(st?.borderRadius),
      r.w / 2,
      r.h / 2,
    );
    const border = st?.border
      ? (parseBorder(st.border) ??
        (geom ? { width: borderWidth(st.border), color: d.branchColor } : null))
      : (d.isRoot && !geom) || filledMain || underlineLeaf
        ? null
        : { width: 1.5, color: d.branchColor };
    if (geom && border) border.width = st?.border ? border.width : 2; // an outline is drawn heavier
    const strokeAttr = border
      ? ` stroke="${esc(border.color)}" stroke-width="${border.width}"`
      : "";
    const ins = isGeometric(shape) ? shapeInset(shape) : { left: 0, right: 0, top: 0, bottom: 0 };
    // Raised topic (#4): reference the shared drop-shadow filter on the card fill (canvas == export).
    const shadowAttr = st?.shadow ? ' filter="url(#mm-topic-shadow)"' : "";
    const overPicture = (svg: string): string =>
      imageFill ? `<g filter="url(#mm-picture-text)">${svg}</g>` : svg;
    const picture = (outline: string): string => {
      const clip = svgId("nclip", n.id);
      return `<defs><clipPath id="${clip}">${outline}</clipPath></defs><image x="${r2(r.x)}" y="${r2(r.y)}" width="${r2(r.w)}" height="${r2(r.h)}" href="${esc(imageFill ?? "")}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clip})"/>`;
    };
    if (isGeometric(shape)) {
      const outline = `<path d="${shapePath(shape, r.x, r.y, r.w, r.h)}"`;
      if (imageFill) {
        const cut = `${picture(`${outline}/>`)}${outline} fill="none"${strokeAttr}/>`;
        parts.push(shadowAttr ? `<g${shadowAttr}>${cut}</g>` : cut);
      } else parts.push(`${outline} fill="${esc(fill)}"${strokeAttr}${shadowAttr}/>`);
      const ov = shapeOverlayPath(shape, r.x, r.y, r.w, r.h);
      if (ov) parts.push(`<path d="${ov}" fill="none"${strokeAttr}/>`);
    } else if (underlineLeaf) {
      // No box — a short branch-colour underline under the text (matches the canvas border-bottom).
      parts.push(
        `<line x1="${r2(r.x + 2)}" y1="${r2(r.y + r.h - 1)}" x2="${r2(r.x + r.w - 2)}" y2="${r2(r.y + r.h - 1)}" stroke="${esc(d.branchColor)}" stroke-width="2"/>`,
      );
    } else if (imageFill) {
      // Backing card + a rounded-clipped cover image, then the border on top so it isn't hidden by it.
      const rect = `x="${r2(r.x)}" y="${r2(r.y)}" width="${r2(r.w)}" height="${r2(r.h)}" rx="${radius}"`;
      parts.push(
        `<rect ${rect} fill="${esc(nodeBg)}"${shadowAttr}/>`,
        picture(`<rect ${rect}/>`),
        `<rect ${rect} fill="none"${strokeAttr || (d.isRoot ? "" : ` stroke="${esc(d.branchColor)}" stroke-width="1.5"`)}/>`,
      );
    } else {
      parts.push(
        `<rect x="${r2(r.x)}" y="${r2(r.y)}" width="${r2(r.w)}" height="${r2(r.h)}" rx="${radius}" fill="${esc(fill)}"${strokeAttr}${shadowAttr}/>`,
      );
    }

    // The canvas box's padding, above and below.
    const [padTop, padBottom] = d.isRoot ? [9, 9] : underlineLeaf ? [3, 4] : [6, 6];
    let textTop = r.y + ins.top + padTop;
    const imageUrl = inlineImage(d.image?.url);
    if (d.image && imageUrl) {
      // Clamp to the same caps the canvas uses (max 200×140, and never wider than the box) so the
      // image renders at the same size on screen and in the export (canvas == export).
      const full = Math.min(d.image.width ?? 120, 200);
      const side = underlineLeaf ? 8 : pad;
      const top = textTop;
      const iw = Math.min(full, r.w - 2 * side - ins.left - ins.right);
      const ih = (Math.min(d.image.height ?? 120, 140) * iw) / full;
      parts.push(
        `<image x="${r2(r.x + side + ins.left)}" y="${r2(top)}" width="${r2(iw)}" height="${r2(ih)}" href="${esc(imageUrl)}" preserveAspectRatio="xMidYMid meet"/>`,
      );
      textTop = top + ih + 4;
    }

    const hpad = underlineLeaf ? 8 : pad;
    const contentW = Math.max(16, r.w - 2 * hpad - ins.left - ins.right);
    const weight = st?.fontWeight ?? (d.isRoot ? "700" : filledMain ? "600" : undefined);
    const family = st?.fontFamily ?? d.fontFamily;
    // The tags, dates and task info are in the topic's font there, as its title is.
    const familyAttr = `font-family="${esc(family || "sans-serif")}"`;
    const font = `${familyAttr}${weightAttr(weight)}`;
    // What the canvas puts side by side has to fit within the border too. A guessed width is on the wide
    // side, so there a row may reach into the padding rather than start one that the box has no room for.
    const rowW = r.rowWidth ?? contentW - (geom ? 0 : 2 * (border?.width ?? 0));
    const fits = (x: number, w: number, measured: boolean) =>
      x + w <= rowW + (!measured ? hpad : r.rowWidth ? 0.1 : 1);
    // Markers as fixed-size tiles in centred rows above the title (matches the canvas marker row →
    // canvas == export): vector markers draw as <image>, an emoji / unknown marker draws as its glyph
    // in the SAME row (it used to fall into the title text — a placement + sizing mismatch).
    const markers = markerRows(d.icons ?? [], rowW, r.markerWidths);
    if (markers.length) {
      const top = textTop;
      for (const { icon: ic, row, x, w } of markers) {
        const mx = r.x + r.w / 2 + x;
        const my = top + row * MARKER_ROW;
        const url = markerImage(ic);
        if (url) {
          parts.push(
            `<image x="${r2(mx)}" y="${r2(my)}" width="14" height="14" href="${esc(url)}"/>`,
          );
        } else {
          parts.push(
            overPicture(
              `<text x="${r2(mx + w / 2)}" y="${r2(my + 12)}" ${font} font-size="13" text-anchor="middle" fill="${esc(textColor)}">${esc(w < rowW - 4 ? ic : fitLabel(ic, w, 13, estimateLabelWidth))}</text>`,
            ),
          );
        }
      }
      textTop += (markers[markers.length - 1].row + 1) * MARKER_ROW + 2;
    }

    // Under the title, as on the canvas: a strip with the priority/progress/due chips, then the inline
    // task-info line (start ▸ duration ▸ resources). Both reserved so the title doesn't overlap.
    const taskInfo = taskInfoLine({
      start: d.start,
      durationDays: d.durationDays,
      resources: d.resources,
    });

    const fontSize =
      Number.parseFloat(st?.fontSize ?? "") || levelFontSize(d.depth) * (d.fontScale ?? 1);
    // Wrap to the box's content width — the SAME wrap the canvas gets from CSS max-width — so a long
    // label stays inside its box in the export instead of overflowing (canvas == export).
    // Underline leaves use a tighter 8px horizontal padding on the canvas (vs PAD=12), as `hpad` does, so
    // the wrap width is the same and a leaf label doesn't break a line earlier in the export.
    // The tag chips wrap along the bottom edge, under everything else.
    const tagLeft = r.x + hpad + ins.left;
    const tags: { lines: string[]; x: number; w: number; row: number }[] = [];
    const tagRows: number[] = []; // the height of each
    let tagX = 0;
    const guessed = (d.tags ?? []).map((tag) => widthUnits(tag) * 5.5 + 12);
    const drawnTags = r.tagWidths?.length === guessed.length ? r.tagWidths : null;
    for (const [i, tag] of (d.tags ?? []).entries()) {
      const w = Math.min(contentW, (drawnTags ?? guessed)[i]);
      if (tagX > 0 && !fits(tagX, w, !!drawnTags)) tagX = 0;
      if (tagX === 0) tagRows.push(0);
      const lines = r.tagLines?.[i] ?? (w >= contentW - 1 ? wrapText(tag, w - 12, 11) : [tag]);
      const row = tagRows.length - 1;
      tagRows[row] = Math.max(tagRows[row], lines.length * TAG_LINE);
      tags.push({ lines, x: tagLeft + tagX, w, row });
      tagX += w + 4;
    }
    // So do the task chips, on rows of their own above the tags.
    const chips: { x: number; row: number; draw: (x: number, y: number) => string[] }[] = [];
    let chipX = 0;
    let chipRows = 0;
    const chipCount = [d.priority, d.progress, d.due, d.attachmentCount].filter(Boolean).length;
    const drawnChips = r.chipWidths?.length === chipCount ? r.chipWidths : null;
    const addChip = (guess: number, draw: (x: number, y: number, w: number) => string[]) => {
      const w = drawnChips?.[chips.length] ?? guess;
      if (chipX > 0 && !fits(chipX, w, !!drawnChips)) chipX = 0;
      if (chipX === 0) chipRows += 1;
      chips.push({ x: chipX, row: chipRows - 1, draw: (x, y) => draw(x, y, w) });
      chipX += w + 6;
    };
    const chipSvg = (
      guess: number,
      bg: string,
      ink: string,
      label: string,
      { inset = 5, look = font, shadow = overPicture } = {},
    ) =>
      addChip(guess, (x, y, w) => [
        `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="16" rx="5" fill="${bg}"/>`,
        shadow(
          `<text x="${r2(x + inset)}" y="${r2(y + 12)}" ${look} font-size="10.5" fill="${ink}">${esc(label)}</text>`,
        ),
      ]);
    if (d.priority) {
      const label = priorityLabel(d.priority);
      const w = widthUnits(label) * 6.4 + 8;
      // A button there, which has neither the topic's font nor a shadow.
      const look = `font-family="sans-serif"${weightAttr("600")}`;
      const shadow = (svg: string) => svg;
      chipSvg(w, priorityColor(d.priority), "#ffffff", label, { inset: 4, look, shadow });
    }
    const { progress } = d;
    if (progress) addChip(16, (x, y) => [pieSvg(x + 8, y + 8, 8, progress.progress)]);
    if (d.due) {
      const over = isOverdue(d.due, d.progress?.progress ?? 0, today);
      const label = `📅 ${formatDateShort(d.due)}`; // match the canvas DateChip (Badge.tsx) — keep the glyph
      const w = widthUnits(label) * 5.6 + 10;
      const look = `${familyAttr}${weightAttr(over ? "600" : "400")}`; // whatever the topic's weight
      if (over) chipSvg(w, "#fde2e2", "#b42318", label, { look });
      else chipSvg(w, "rgba(0,0,0,0.06)", esc(textColor), label, { look });
    }
    if (d.attachmentCount) {
      const label = `📎 ${d.attachmentCount}`;
      chipSvg(widthUnits(label) * 5.2 + 8, "rgba(0,0,0,0.06)", esc(textColor), label);
    }
    // From the bottom up, each with the canvas's gap above it: tags, task info, chips. Then the title.
    const floor = r.y + r.h - ins.bottom - padBottom;
    const tagTop = floor - tagRows.reduce((sum, h) => sum + h + TAG_GAP, -TAG_GAP);
    const infoLines = taskInfo ? (r.infoLines ?? wrapText(taskInfo, contentW, INFO_FONT)) : [];
    const infoTop = (tags.length ? tagTop - 4 : floor) - infoLines.length * INFO_LINE;
    const chipBottom = infoLines.length ? infoTop - 3 : infoTop;
    const chipTop = chipBottom - chipRows * CHIP_ROW + 6;
    const bottom = chipRows ? chipTop - 4 : chipBottom;
    for (const { lines, x, w, row } of tags) {
      const y = tagTop + tagRows.slice(0, row).reduce((sum, h) => sum + h + TAG_GAP, 0);
      const [at, anchor] = lines.length > 1 ? [x + w / 2, ' text-anchor="middle"'] : [x + 6, ""];
      parts.push(
        `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${tagRows[row]}" rx="6" fill="rgba(0,0,0,0.06)"/>`,
        ...lines.map((line, i) =>
          overPicture(
            `<text x="${r2(at)}" y="${r2(y + 11 + i * TAG_LINE)}"${anchor} ${font} font-size="11" fill="${esc(textColor)}">${esc(line)}</text>`,
          ),
        ),
      );
    }
    // The outline number prefixes the title, drawn de-emphasised via textBlock (markers — incl. emoji
    // — now all draw in the marker row above, so they no longer prefix the title text).
    const numberPrefix = d.number ? String(d.number) : "";
    // A label breaks where the canvas broke it (#187), even when the glyph estimate says a line is a hair
    // too wide, as long as the estimate still fits inside the box (padding included), so a rasterizer's
    // wider fallback font can't push it past the box edge. When it doesn't, the label is wrapped anew, unless
    // that takes more lines than the box has room for, or gives one of capitals that is wider than the box.
    const drawn = r.labelLines;
    const wrapped = wrapText(d.topic, contentW, fontSize);
    const asDrawn =
      drawn &&
      drawn.join("").replace(/\s+/g, "") === d.topic.replace(/\s+/g, "") &&
      (wrapped.length * fontSize * 1.2 > bottom - textTop ||
        wrapped.some((line) => estimateLabelWidth(line, fontSize) > contentW + 2 * hpad) ||
        drawn.every((line, i) => {
          const text = numberPrefix && i === 0 ? `${numberPrefix} ${line}` : line;
          return estimateTextWidth(text, fontSize) <= contentW + 2 * hpad;
        }));
    const lines = asDrawn ? drawn : wrapped;
    // Blank lines around the text don't count, the ones within it do.
    const label = lines.join("\n").trim();
    const text = label ? label.split("\n") : [];
    // Note / hyperlink indicators inline after the title (mirrors the canvas), so the export keeps the
    // "has a note / link" cue it used to drop.
    const ind = `${d.hyperlink ? " 🔗" : ""}${d.note?.trim() ? " 📝" : ""}`;
    if (ind) {
      // As on the canvas, on a line of their own where the last one is full.
      const last = text.length > 0 ? text[text.length - 1] : null;
      const room = (text.length + 1) * fontSize * 1.35 <= bottom - textTop + 2; // the canvas's line height
      if (last === null || (room && estimateTextWidth(last + ind, fontSize) > contentW))
        text.push(ind.trim());
      else text[text.length - 1] += ind;
    }
    if (numberPrefix && text.length === 0) text.push("");
    if (text.length > 0) {
      parts.push(
        overPicture(
          textBlock(
            text,
            r.x + r.w / 2,
            textTop,
            bottom,
            fontSize,
            textColor,
            weight,
            family,
            "middle",
            numberPrefix,
            st?.textDecoration,
            ind,
            rtlLines(text, d.topic),
          ),
        ),
      );
    }
    for (const { x, row, draw } of chips)
      parts.push(...draw(r.x + hpad + ins.left + x, chipTop + row * CHIP_ROW));
    // Inline task info (start ▸ duration ▸ resources), just below the chip strip — mirrors the
    // canvas TopicNode line (canvas == export).
    for (const [i, line] of infoLines.entries()) {
      const y = infoTop + 11 + i * INFO_LINE;
      parts.push(
        overPicture(
          `<text x="${r2(r.x + r.w / 2)}" y="${r2(y)}" text-anchor="middle" ${font} font-size="${INFO_FONT}" fill="${esc(textColor)}" opacity="0.65">${esc(line)}</text>`,
        ),
      );
    }
    // Collapsed-branch indicator: a small circle showing the hidden-subtopic count at the box's
    // bottom corner, on the side the branch grows to — matches the canvas affordance, so an export shows
    // that content is folded away (a collapsed branch no longer looks like a leaf).
    if (d.collapsed && d.hasChildren) {
      const cx = d.tipLeft ? r.x : r.x + r.w;
      const cy = r.y + r.h;
      const label = d.hiddenCount ? String(d.hiddenCount) : "+";
      const ink = d.isRoot ? color : d.branchColor;
      parts.push(
        `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="9" fill="${esc(nodeBg)}" stroke="${esc(ink)}" stroke-width="1"/>`,
        `<text x="${r2(cx)}" y="${r2(cy + 3.5)}" text-anchor="middle" font-family="sans-serif" font-size="11" fill="${esc(ink)}">${esc(label)}</text>`,
      );
    }
  };
  for (const n of nodes) {
    const r = rects.get(n.id);
    if (r) emitNode(n, r);
  }
  // Over the topics and lines, as on the canvas, so that their labels can be read.
  parts.push(...emitSummaries(summaries));
  parts.push(...emitBoundaryLabels(doc, boundaries));

  // Callouts (anchored bubbles, drawn on top) — extracted emitter (canvas == export).
  parts.push(...emitCallouts(callouts));

  // Per-map background image (a data: URL): an <image> covering the whole viewBox, on top of the
  // page-background rect but beneath every node/edge/boundary — mirrors the on-canvas layer so
  // png/svg/html/pdf all carry it. preserveAspectRatio "slice" = CSS object-fit:cover (canvas == export).
  const bgUrl = inlineImage(doc.meta?.backgroundImage);
  const bgImage = bgUrl
    ? `<image x="${r2(vbX)}" y="${r2(vbY)}" width="${r2(vbW)}" height="${r2(vbH)}" href="${esc(bgUrl)}" preserveAspectRatio="xMidYMid slice"/>`
    : "";

  // Map legend (top-left), drawn on top of everything when meta.legend is on — the same rows the
  // on-canvas LegendPanel shows (shared buildLegend), so the legend reads the same on screen + export.
  const legend = emitLegend(legendRows, vbX, vbY, nodeBg, color);

  // Inject the drop-shadow filter def once, only when a topic actually uses it (#4) — keeps the export
  // byte-stable + minimal for maps with no raised topics.
  const shadowDef = parts.some((p) => p.includes("url(#mm-topic-shadow)"))
    ? TOPIC_SHADOW_SVG_DEF
    : "";
  const textDef = parts.some((p) => p.includes("url(#mm-picture-text)"))
    ? PICTURE_TEXT_SVG_DEF
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r2(vbX)} ${r2(vbY)} ${r2(vbW)} ${r2(vbH)}" width="${r2(vbW)}" height="${r2(vbH)}"><rect x="${r2(vbX)}" y="${r2(vbY)}" width="${r2(vbW)}" height="${r2(vbH)}" fill="${transparent ? "none" : esc(pageBg)}"/>${shadowDef}${textDef}${transparent ? "" : bgImage}${parts.join("")}${legend}</svg>`;
}

type LegendRows = ReturnType<typeof buildLegend>;

function legendSize(entries: LegendRows): { w: number; h: number } {
  if (entries.length === 0) return { w: 0, h: 0 };
  const longest = Math.max(37, ...entries.map((e) => estimateTextWidth(e.label, 11)));
  return { w: Math.min(240, 36 + longest), h: 24 + entries.length * LEGEND_ROW };
}

/** The label, cut short with an ellipsis when it is wider than the legend has room for. */
function fitLabel(label: string, room: number, fontSize = 11, widthOf = estimateTextWidth): string {
  if (widthOf(label, fontSize) <= room) return label;
  let out = "";
  for (const ch of label) {
    if (widthOf(`${out}${ch}…`, fontSize) > room) break;
    out += ch;
  }
  return `${out.trimEnd()}…`;
}

/** SVG for the map legend box anchored at the viewBox's top-left — one row per marker / tag / rule
 *  (the shared buildLegend rows). Markers draw their vector tile; tags/rules a coloured swatch. */
function emitLegend(
  entries: LegendRows,
  vbX: number,
  vbY: number,
  back: string,
  ink: string,
): string {
  if (entries.length === 0) return "";
  const x = vbX + LEGEND_INSET;
  const y = vbY + LEGEND_INSET;
  const { w, h } = legendSize(entries);
  const out: string[] = [
    `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" rx="6" fill="${esc(back)}" stroke="rgba(0,0,0,0.18)" stroke-width="1"/>`,
    `<text x="${r2(x + 9)}" y="${r2(y + 15)}" font-family="sans-serif" font-size="11" font-weight="600" fill="${esc(ink)}" opacity="0.7">Legend</text>`,
  ];
  entries.forEach((e, i) => {
    const ry = y + 24 + i * LEGEND_ROW;
    const img = e.icon ? markerImage(e.icon) : null;
    if (e.kind === "marker" && img) {
      out.push(`<image x="${r2(x + 9)}" y="${r2(ry)}" width="12" height="12" href="${esc(img)}"/>`);
    } else if (e.kind === "marker" && e.icon) {
      out.push(
        `<text x="${r2(x + 9)}" y="${r2(ry + 10)}" font-family="sans-serif" font-size="11">${esc(e.icon)}</text>`,
      );
    } else if (e.kind !== "marker") {
      const fill = e.color ?? "#1b8a5e";
      const rx = e.kind === "tag" ? 5 : 2;
      out.push(
        `<rect x="${r2(x + 9)}" y="${r2(ry)}" width="11" height="11" rx="${rx}" fill="${esc(fill)}"/>`,
      );
    }
    out.push(
      `<text x="${r2(x + 25)}" y="${r2(ry + 10)}" font-family="sans-serif" font-size="11" fill="${esc(ink)}">${esc(fitLabel(e.label, w - 34))}</text>`,
    );
  });
  return out.join("");
}
