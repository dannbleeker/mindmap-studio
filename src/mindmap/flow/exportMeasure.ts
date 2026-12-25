// Export fidelity (#187): read, from the live canvas DOM, which topic labels the browser actually laid
// out without wrapping. exportSvg can't measure text itself (it estimates glyph widths), so without this an
// estimate a hair too wide wraps a label's last letter onto a second line in the PNG/SVG export.

/** The marker on a topic label's element (TopicNode) and on its outline-number span inside it. */
export const EXPORT_TOPIC_ATTR = "data-export-topic";
export const EXPORT_NUMBER_ATTR = "data-export-number";

/** A topic label's text when the browser broke it only where the text does, else undefined. The outline
 *  number (its own span) is left out, so the result compares equal to the topic's title. `range` is
 *  reused across calls (one Range per export). Lines are told apart by their top: fragments on one
 *  line can differ by a pixel or two (an emoji's fallback font), but a new line is a whole line lower. */
export function unwrappedLabel(label: Element, range: Range): string | undefined {
  range.selectNodeContents(label);
  const fragments = Array.from(range.getClientRects?.() ?? []);
  const first = fragments[0];
  if (!first) return undefined;
  const tolerance = Math.max(0.5, first.height / 2);
  const text = label.textContent ?? "";
  let lines = 1;
  let top = first.top;
  for (const box of fragments)
    if (Math.abs(box.top - top) >= tolerance) {
      lines += 1;
      top = box.top;
    }
  if (lines !== text.split("\n").length) return undefined;
  const number = label.querySelector(`[${EXPORT_NUMBER_ATTR}]`)?.textContent ?? "";
  return number && text.startsWith(number) ? text.slice(number.length) : text;
}
