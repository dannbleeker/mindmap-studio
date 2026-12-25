// Export fidelity (#187): read, from the live canvas DOM, the lines the browser actually laid each topic
// label out in. exportSvg can't measure text itself (it estimates glyph widths), so without this an
// estimate a hair too wide wraps a label's last letter onto a line of its own in the PNG/SVG export.

/** The marker on the element that holds a topic's text alone (TopicNode), without number and marks. */
export const EXPORT_TOPIC_ATTR = "data-export-topic";

/** The marker on each tag chip of a topic (TopicNode). */
export const EXPORT_TAG_ATTR = "data-export-tag";

/** The marker on the rows of a topic's tag chips (TopicNode). */
export const EXPORT_TAGS_ATTR = "data-export-tags";

/** The marker on the row of a topic's task chips (TopicNode): priority, progress, date, attachments. */
export const EXPORT_CHIPS_ATTR = "data-export-chips";

/** The marker on a topic's line of start, duration and people (TopicNode). */
export const EXPORT_INFO_ATTR = "data-export-info";

/** The marker on the rows of a topic's markers (TopicNode). */
export const EXPORT_MARKERS_ATTR = "data-export-markers";

/** The widths of a topic's markers as drawn: one can be a word. */
export const markerWidths = (node: Element) => widthsOf(node, `[${EXPORT_MARKERS_ATTR}] > *`);

/** The widths of a topic's tag chips as drawn, or undefined when they aren't laid out. */
export const tagWidths = (node: Element) => widthsOf(node, `[${EXPORT_TAG_ATTR}]`);

/** The same for its task chips. */
export const chipWidths = (node: Element) => widthsOf(node, `[${EXPORT_CHIPS_ATTR}] > *`);

/** The room its rows of markers, chips and tags have. */
export const rowWidth = (node: Element) =>
  widthsOf(node, `[${EXPORT_MARKERS_ATTR}], [${EXPORT_CHIPS_ATTR}], [${EXPORT_TAGS_ATTR}]`)?.[0];

function widthsOf(node: Element, chips: string): number[] | undefined {
  // To a fraction of a pixel, or it isn't known which of them share a row. The zoom scales the client rects.
  const shown = node.getBoundingClientRect().width;
  const zoom = shown / (node as HTMLElement).offsetWidth;
  const widths = Array.from(node.querySelectorAll<HTMLElement>(chips), (chip) =>
    shown ? chip.getBoundingClientRect().width / zoom : chip.offsetWidth,
  );
  return widths.every((w) => w > 0) ? widths : undefined;
}

/** The lines of a topic label as the browser drew them, or undefined when it isn't laid out. The outline
 *  number (its own span) is left out. `range` is reused across calls (one Range per export). Lines are
 *  told apart by their top: fragments on one line can differ by a pixel or two (an emoji's fallback font),
 *  but a new line is a whole line lower. */
export function labelLines(label: Element, range: Range): string[] | undefined {
  const tops = () => Array.from(range.getClientRects?.() ?? []).filter((box) => box.height > 0);
  range.selectNodeContents(label);
  const all = tops();
  if (all.length === 0) return undefined;
  const tolerance = Math.max(0.5, all[0].height / 2);
  const own = (label.textContent ?? "").split("\n");
  if (all.every((box) => Math.abs(box.top - all[0].top) < tolerance) && own.length === 1)
    return own;

  const lines = [""];
  let top: number | undefined;
  const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    let at = 0;
    for (const ch of node.data) {
      range.setStart(node, at);
      at += ch.length;
      if (ch === "\n") {
        lines.push("");
        top = undefined;
        continue;
      }
      range.setEnd(node, at);
      const box = ch.trim() ? tops().pop() : undefined; // a space never starts a line
      if (box && top !== undefined && box.top - top >= tolerance) {
        lines.push("");
        top = box.top;
      }
      if (box) top ??= box.top;
      lines[lines.length - 1] += ch;
    }
  }
  return lines.map((line) => line.trim());
}
