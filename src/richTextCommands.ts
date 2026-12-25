// Selection-based rich-text commands for the two contentEditable editors (the Notes panel and the
// inline topic editor), replacing `document.execCommand` — deprecated in every engine, with no
// specified behaviour and no replacement API.
//
// The contract these have to honour is NOT DOM fidelity: both editors serialise their HTML straight
// back to markdown (`noteFormat.htmlToNote`) or to the topic's stored rich text, so what matters is
// that the markup lands in the tag family the serialiser understands (b/i/u/s, a, mark, h1-3, span
// with a colour). That's why these emit semantic tags rather than styled spans — exactly what the old
// `execCommand("styleWithCSS", false, "false")` call was asking the browser for.
//
// Nothing here calls `execCommand` any more, including the list commands. Those looked like a
// rich-text-engine problem at first, and were deferred once on that basis; two facts about *this*
// editor make them tractable, and both are load-bearing enough to state up front. The markdown subset
// is FLAT — `noteFormat.serializeList` reads only the direct `<li>` children of a list, so nesting is
// not representable and not a requirement. And splitting an item on Enter or merging on Backspace is
// native `contentEditable` behaviour, not something `execCommand` supplied. Only the toggle itself
// ever needed replacing.

import { withoutLastBreaks } from "./io/lines";

/** Tags we toggle as inline formatting. Semantic, so the markdown serialiser recognises them. */
export type InlineTag = "b" | "i" | "u" | "s" | "mark";

/** Block-level tags the editor produces. Shared by `formatBlock` and the list commands. */
const BLOCKS = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "pre", "blockquote"]);

const isBlockEl = (n: Node): boolean =>
  n.nodeType === 1 && BLOCKS.has((n as HTMLElement).tagName.toLowerCase());

/** A list, table or rule: a unit of its own that can't be folded into a line. */
const isStructure = (n: Node): boolean =>
  n.nodeType === 1 && /^(ul|ol|table|hr)$/i.test((n as HTMLElement).tagName);

/** The markup each command has to recognise as its own: a rendered note has <strong> where the command
 *  makes <b>. */
const FAMILY: Record<InlineTag, string> = {
  b: "b,strong",
  i: "i,em",
  u: "u",
  s: "s,del,strike",
  mark: "mark",
};

/** A placeholder for a picture on a server: one thing, though it is drawn with text in it. */
const PICTURE = "[data-img]";

const isLineBreak = (n: Node): boolean => n.nodeName === "BR";

/** The live selection range, but only when it sits inside `root` (so a command can't reach out of the
 *  editor and mangle the rest of the page). Null when there's no usable selection. */
export function rangeWithin(root: HTMLElement): Range | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  return root.contains(range.commonAncestorContainer) ? range : null;
}

/** Put the selection around `node`'s contents — keeps the just-formatted text selected, so pressing
 *  bold then italic applies both, the way the native command did. */
function selectContents(node: Node): void {
  selectAcross(node, node);
}

/** The same, from the start of `first` to the end of `last`. */
function selectAcross(first: Node, last: Node): void {
  const sel = window.getSelection();
  if (!sel) return;
  const r = document.createRange();
  r.setStart(first, 0);
  r.setEnd(last, last.nodeType === 3 ? (last as Text).length : last.childNodes.length);
  sel.removeAllRanges();
  sel.addRange(r);
}

/** Where the caret is; null for a selection. */
function caretOf(range: Range): { node: Node; offset: number } | null {
  return range.collapsed ? { node: range.startContainer, offset: range.startOffset } : null;
}

/** After a command on whole lines: the lines selected again, or the caret back in its place in the text (what
 *  is typed next would replace a selected line). Text made anew has no such place: then at its end. */
function reselect(first: Node, last: Node, caret: ReturnType<typeof caretOf>): void {
  if (!caret) {
    selectAcross(first, last);
    return;
  }
  const kept =
    caret.node.nodeType === 3 && (first.contains(caret.node) || last.contains(caret.node));
  const texts = document.createTreeWalker(last, NodeFilter.SHOW_TEXT);
  let end: Node | null = null;
  while (texts.nextNode()) end = texts.currentNode;
  const sel = window.getSelection();
  if (kept) sel?.collapse(caret.node, caret.offset);
  else if (end) sel?.collapse(end, (end as Text).length);
  else sel?.collapse(last.firstChild?.nodeName === "LI" ? last.firstChild : last, 0);
}

/** The nearest ancestor of `n` matching `match`, stopping at (and excluding) `root`. */
function closestWithin(
  n: Node | null,
  root: HTMLElement,
  match: (el: HTMLElement) => boolean,
): HTMLElement | null {
  let cur: Node | null = n;
  while (cur && cur !== root) {
    if (cur.nodeType === 1 && match(cur as HTMLElement)) return cur as HTMLElement;
    cur = cur.parentNode;
  }
  return null;
}

/** Replace `el` with its own children, leaving the text in place. */
function unwrap(el: HTMLElement): void {
  const parent = el.parentNode;
  el.replaceWith(...el.childNodes);
  if (parent?.nodeType === 1) parent.normalize();
}

/** Take `el` away around its content from `first` to `last`. What is before and after stays in one like it. */
function unwrapPart(el: HTMLElement, first: Node, last: Node): void {
  const rest = document.createRange();
  for (const side of ["before", "after"] as const) {
    rest.selectNodeContents(el);
    if (side === "before") rest.setEndBefore(first);
    else rest.setStartAfter(last);
    const part = rest.extractContents();
    // Tags that are only partly in the range leave an empty one behind on either side.
    for (const holder of [part, el])
      for (const inner of holder.querySelectorAll(INLINE_TAGS)) if (isHollow(inner)) inner.remove();
    if (isHollow(part)) continue;
    const kept = el.cloneNode() as HTMLElement;
    kept.append(part);
    el[side](kept);
  }
  el.replaceWith(...el.childNodes);
}

const INLINE_TAGS = "b,strong,i,em,u,s,del,strike,a,mark,code,span";

/** Whether nothing shows of it. */
const isHollow = (part: ParentNode & Node): boolean =>
  !part.textContent && !part.querySelector(`img,br,input,${PICTURE}`);

/** The covered leaves (text, pictures) as runs that share a line: the same block, list item or cell, with
 *  no line break between them. Text nodes the range only partly covers are split at its ends. */
function coveredLines(range: Range, whole = PICTURE): Node[][] {
  // A live range: it follows the splits, whichever node its ends are in.
  const covered = range.cloneRange();
  let common = covered.commonAncestorContainer;
  if (common.nodeType === 3 && common.parentNode) common = common.parentNode;
  common = (common as Element).closest(whole)?.parentNode ?? common;
  if (covered.endContainer.nodeType === 3)
    (covered.endContainer as Text).splitText(covered.endOffset);
  if (covered.startContainer.nodeType === 3 && covered.startOffset > 0)
    (covered.startContainer as Text).splitText(covered.startOffset);

  const runs: Node[][] = [];
  let run: Node[] = [];
  let line: Node | null = null;
  const flush = () => {
    // Not the bare line breaks between the blocks of rendered HTML.
    if (run.some((n) => n.nodeType !== 3 || /\S/.test(n.textContent ?? ""))) runs.push(run);
    run = [];
  };
  const walker = document.createTreeWalker(common, NodeFilter.SHOW_ALL);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (isLineBreak(n)) flush();
    const picture = n.nodeType === 1 && (n as Element).matches(`img,${whole}`);
    if (!picture && (n.nodeType !== 3 || !n.textContent)) continue;
    if (n.parentElement?.closest(whole)) continue; // comes along with its picture
    // Not `intersectsNode`, which also counts a text node the range only touches at its edge.
    const leaf = document.createRange();
    leaf.selectNodeContents(n);
    const endsBefore = covered.compareBoundaryPoints(Range.START_TO_END, leaf) <= 0;
    const startsAfter = covered.compareBoundaryPoints(Range.END_TO_START, leaf) >= 0;
    if (endsBefore || startsAfter) continue;
    let block: Node | null = n.parentNode;
    while (block && block !== common && !isBlockEl(block) && !/^(LI|TD|TH)$/.test(block.nodeName))
      block = block.parentNode;
    if (block !== line) flush();
    line = block;
    run.push(n);
  }
  flush();
  return runs;
}

/** Wrap the range's contents in elements from `make`, one for each line it covers: a single one around
 *  several paragraphs or list items would swallow their boundaries, and markdown can't express it.
 *  `extractContents` (not `surroundContents`) so a selection that crosses inline elements still works.
 *  A line that is `done` already stays as it is, but stays selected with the others. */
function wrapRange(
  range: Range,
  make: () => HTMLElement,
  done: (run: Node[]) => boolean = () => false,
  tidy: (el: HTMLElement) => void = () => {},
  whole = PICTURE,
): HTMLElement[] {
  const made: HTMLElement[] = [];
  const ends = coveredLines(range, whole).map((run): [Node, Node] => {
    if (done(run)) return [run[0], run[run.length - 1]];
    const part = document.createRange();
    part.setStartBefore(run[0]);
    part.setEndAfter(run[run.length - 1]);
    const el = make();
    el.appendChild(part.extractContents());
    part.insertNode(el);
    // Extracting the whole of a formatted run leaves its tags behind, empty.
    for (const side of [el.previousElementSibling, el.nextElementSibling])
      if (
        side &&
        /^(B|STRONG|I|EM|U|S|DEL|STRIKE|A|MARK|CODE|SPAN)$/.test(side.tagName) &&
        !side.textContent &&
        !side.querySelector("img,br")
      )
        side.remove();
    tidy(el); // before the selection is set, which it would move
    made.push(el);
    return [el, el];
  });
  if (ends.length > 0) selectAcross(ends[0][0], ends[ends.length - 1][1]);
  return made;
}

/** The text nodes the range actually covers, ignoring whitespace-only ones. The filter matters: in
 *  `<b>one</b> <b>two</b>` the separating space belongs to no <b>, and counting it would make a
 *  fully-bold selection look partly unformatted — browsers ignore such nodes when computing state. */
function coveredTextNodes(range: Range, root: HTMLElement): Text[] {
  const out: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n = walker.nextNode();
  while (n) {
    if (/\S/.test(n.textContent ?? "") && range.intersectsNode(n)) out.push(n as Text);
    n = walker.nextNode();
  }
  return out;
}

/**
 * Toggle an inline format over the selection, mirroring `execCommand("bold"|"italic"|…)`.
 *
 * Toggles OFF when every covered text node already sits inside a tag of this kind (select a bold
 * word — or the whole of an entirely bold note — and hit bold); otherwise formats. A partial
 * selection formats rather than unformats, which is what the native command did too.
 *
 * No-ops on a collapsed selection. `execCommand` would arm a "typing style" so the *next* characters
 * came out bold; there's no standards-track way to reproduce that, so formatting now requires a
 * selection. This is the one deliberate behaviour change in the migration.
 */
export function toggleInline(root: HTMLElement, tag: InlineTag): void {
  const range = rangeWithin(root);
  if (!range || range.collapsed) return;
  const isTag = (el: HTMLElement) => el.matches(FAMILY[tag]);
  // Inline code shows markers as they are, so a format goes around all of it.
  const whole = `${PICTURE},:not(pre) > code`;
  // Checking only `commonAncestorContainer` is NOT enough: select all of `<b>word</b>` and the common
  // ancestor is the editor root, not the <b> — which silently double-wrapped instead of toggling off.
  if (coveredTextNodes(range, root).every((n) => closestWithin(n, root, isTag))) {
    const covered = coveredLines(range, whole).flat();
    if (covered.length === 0) return;
    // Only what is selected loses the format, not the rest of the run that it is a part of.
    for (;;) {
      const first = covered.find((n) => closestWithin(n, root, isTag));
      const el = first && closestWithin(first, root, isTag);
      if (!el) break;
      unwrapPart(el, first, covered.findLast((n) => el.contains(n)) ?? first);
    }
    selectAcross(covered[0], covered[covered.length - 1]);
    root.normalize(); // the selection goes along
    return;
  }
  wrapRange(
    range,
    () => document.createElement(tag),
    (run) => run.every((n) => closestWithin(n, root, isTag)),
    // Formatting a partly-formatted selection nests the same tag inside the new one. Harmless to render
    // and to serialise, but it would pile up over repeated use — flatten it.
    (el) => {
      for (const nested of el.querySelectorAll<HTMLElement>(FAMILY[tag])) unwrap(nested);
    },
    whole,
  );
}

/** Colour the selection, mirroring `execCommand("foreColor", …)`. A `<span style="color:…">` is what
 *  the topic editor's serialiser already reads, and re-colouring reuses the existing span rather than
 *  nesting a new one on every click. */
export function applyColor(root: HTMLElement, color: string): void {
  const range = rangeWithin(root);
  if (!range || range.collapsed) return;
  const existing = closestWithin(
    range.commonAncestorContainer,
    root,
    (el) => el.tagName === "SPAN" && !!el.style.color,
  );
  // Only reuse the span when the selection covers all of it — otherwise recolouring part of a
  // coloured run would silently restyle the whole run.
  const whole = existing && range.toString() === existing.textContent;
  // A word in it that had a colour of its own takes the new one too.
  const tidy = (el: HTMLElement) => {
    for (const nested of el.querySelectorAll<HTMLElement>("span[style]")) {
      nested.style.color = "";
      if (!nested.getAttribute("style")) unwrap(nested);
    }
  };
  if (whole) {
    existing.style.color = color;
    tidy(existing);
    selectContents(existing);
    return;
  }
  const make = () => {
    const span = document.createElement("span");
    span.style.color = color;
    return span;
  };
  wrapRange(range, make, undefined, tidy);
}

/** Insert plain text at the selection, mirroring `execCommand("insertText", …)` — used by the paste
 *  handler, which deliberately strips HTML. Leaves the caret after it. Its lines stay lines to the commands. */
export function insertText(root: HTMLElement, text: string): void {
  const nodes = text.split(/\r\n?|\n/).flatMap((line, i): Node[] => {
    const words = line ? [document.createTextNode(line)] : [];
    return i > 0 ? [document.createElement("br"), ...words] : words;
  });
  insertNodes(root, nodes);
  const li = nodes.length > 1 ? itemAtCaret(root) : null;
  if (li) splitLinesOf(li);
}

/** Insert markup at the selection, caret after it. The caller has sanitised it. */
export function insertHtml(root: HTMLElement, cleanHtml: string): void {
  const holder = document.createElement("template");
  holder.innerHTML = cleanHtml;
  insertNodes(root, [...holder.content.childNodes]);
}

/** Delete what the range covers and leave it where the new text goes. As with typing, that is the line the
 *  selection starts in, and what is left of the last line joins it. */
function deleteSelected(root: HTMLElement, range: Range): void {
  const lineOf = (n: Node) =>
    closestWithin(n, root, (el) => isBlockEl(el) || /^(LI|TD|TH)$/.test(el.tagName));
  const isEmpty = (part: DocumentFragment) =>
    !part.textContent?.trim() && !part.querySelector(`img,input,${PICTURE}`);
  const upTo = (node: Node, start: boolean) => {
    const rest = document.createRange();
    rest.selectNodeContents(node);
    if (start) rest.setEnd(range.startContainer, range.startOffset);
    else rest.setStart(range.endContainer, range.endOffset);
    return isEmpty(rest.cloneContents());
  };
  const first = lineOf(range.startContainer);
  const last = lineOf(range.endContainer);
  if (first === last) {
    range.deleteContents();
    return;
  }
  if (upTo(root, true) && upTo(root, false)) {
    root.replaceChildren();
    range.setStart(root, 0);
    return;
  }
  // Whole lines, up to the start of the next one, which stays a line of its own.
  const apart = !!first && !!last && upTo(first, true) && endsAtStartOf(range, last);
  const isCell = (el: HTMLElement | null) => !!el && /^T[DH]$/.test(el.tagName);
  const cells = isCell(first) || isCell(last);
  if (cells) {
    // The table keeps its shape; lines outside it go.
    for (const line of coveredLines(range)) {
      const el = lineOf(line[0]);
      for (const n of line) n.parentNode?.removeChild(n);
      if (!el || el === first || isCell(el) || el.textContent?.trim() || el.querySelector("img"))
        continue;
      const list = el.closest("ul,ol");
      el.remove();
      if (list && root.contains(list) && !list.querySelector("li")) list.remove();
    }
  } else range.deleteContents();
  if (first?.isConnected) {
    range.selectNodeContents(first);
    range.collapse(false);
  } else range.collapse(true);
  if (!last?.isConnected || apart || cells) return;
  last.querySelector(':scope > input[type="checkbox"]')?.remove();
  const rest = document.createDocumentFragment();
  rest.append(...last.childNodes);
  range.insertNode(rest);
  range.collapse(true);
  const list = last.closest("ul,ol");
  last.remove();
  if (list && root.contains(list) && !list.querySelector("li")) list.remove();
}

const BOX = ':scope > input[type="checkbox"]';

export const isTask = (li: HTMLElement) => !!li.querySelector(BOX);

/** Typing can bring a second checkbox into an item (two joined into one), or text before its box. For the
 *  editor's `input`. */
export function tidyChecklist(e: Event): void {
  const root = e.currentTarget as HTMLElement;
  for (const li of root.querySelectorAll("li")) {
    const [box, ...more] = [...li.querySelectorAll('input[type="checkbox"]')].filter(
      (b) => b.closest("li") === li,
    );
    for (const b of more) b.remove();
    if (!box || li.firstChild === box) continue;
    const after = box.nextSibling;
    // The space between the box and the words goes along with it.
    if (after?.nodeType === 3 && /^\s/.test((after as Text).data)) (after as Text).deleteData(0, 1);
    li.prepend(box, " ");
  }
}

/** An item of the same kind as `li`, still to be ticked off. */
function itemLike(li: HTMLElement): HTMLElement {
  const next = document.createElement("li");
  if (!isTask(li)) return next;
  const box = document.createElement("input");
  box.type = "checkbox";
  box.disabled = true;
  next.append(box, "\u00a0"); // a plain space at the end of a line takes no caret
  return next;
}

/** Give each line of a list item an item of its own, as the note is saved. */
function splitLinesOf(li: HTMLElement): void {
  const sel = window.getSelection();
  const at = sel?.anchorNode;
  const offset = sel?.anchorOffset ?? 0;
  let last = li;
  let ended = true; // nothing follows the caret
  for (const br of li.querySelectorAll(":scope > br")) {
    const rest = document.createDocumentFragment();
    while (br.nextSibling) rest.append(br.nextSibling);
    br.remove();
    // An empty line makes no item, nor does the break the browser keeps in an empty item.
    if (!rest.textContent?.trim() && !rest.querySelector("img")) {
      last.append(rest);
      ended = true;
      break;
    }
    if (rest.firstChild?.nodeName === "BR") {
      last.append(rest);
      continue;
    }
    const next = itemLike(li);
    next.append(rest);
    last.after(next);
    last = next;
    ended = false;
  }
  if (at?.nodeType === 3) sel?.collapse(at, offset);
  else sel?.collapse(last, ended ? last.childNodes.length : isTask(last) ? 2 : 0);
}

/** The list item the caret is in. */
export function itemAtCaret(root: HTMLElement): HTMLElement | null {
  const at = rangeWithin(root)?.startContainer;
  const li = (at instanceof Element ? at : at?.parentElement)?.closest<HTMLElement>("li");
  return li && root.contains(li) ? li : null;
}

/** The table cell the caret is in. */
export function cellAtCaret(root: HTMLElement): HTMLTableCellElement | null {
  const at = rangeWithin(root)?.startContainer;
  const cell = (at instanceof Element ? at : at?.parentElement)?.closest("td,th");
  return cell && root.contains(cell) ? (cell as HTMLTableCellElement) : null;
}

/** Enter in a table: to the end of the cell below, if there is one. */
export function toCellBelow(cell: HTMLTableCellElement): void {
  const rows = Array.from(cell.closest("table")?.rows ?? []);
  const row = rows[rows.indexOf(cell.parentElement as HTMLTableRowElement) + 1];
  const below = row?.cells[cell.cellIndex];
  if (below) window.getSelection()?.collapse(below, below.childNodes.length);
}

/** Enter in a list: another item of its kind, or out of the list from an empty one. */
export function splitItem(root: HTMLElement): void {
  const range = rangeWithin(root);
  if (!range) return;
  deleteSelected(root, range);
  const li = itemAtCaret(root);
  const box = li?.querySelector(BOX);
  const list = li?.closest("ul,ol");
  if (!li || !list) return;
  const sel = window.getSelection();
  if (!li.textContent?.trim() && !li.querySelector("img")) {
    const line = document.createElement("p");
    line.append(document.createElement("br"));
    const rest = list.cloneNode(false) as Element;
    while (li.nextSibling) rest.append(li.nextSibling);
    list.after(line);
    if (rest.querySelector("li")) line.after(rest);
    li.remove();
    if (!list.querySelector("li")) list.remove();
    sel?.collapse(line, 0);
    return;
  }
  const tail = document.createRange();
  tail.selectNodeContents(li);
  if (box) tail.setStartAfter(box);
  if (!box || range.comparePoint(box, 0) < 0)
    tail.setStart(range.startContainer, range.startOffset);
  const next = itemLike(li);
  const own = next.childNodes.length;
  next.append(tail.extractContents());
  if (!next.textContent?.trim() && !box) next.append(document.createElement("br"));
  li.after(next);
  sel?.collapse(next, own);
}

function insertNodes(root: HTMLElement, nodes: Node[]): void {
  const range = rangeWithin(root);
  if (!range || nodes.length === 0) return;
  deleteSelected(root, range);
  const holder = document.createDocumentFragment();
  holder.append(...nodes);
  range.insertNode(holder);
  const sel = window.getSelection();
  const last = nodes[nodes.length - 1];
  if (last.nodeType === 3) {
    sel?.collapse(last, (last as Text).length); // in the line, for a command on it
    return;
  }
  const after = document.createRange();
  after.setStartAfter(last);
  after.collapse(true);
  sel?.removeAllRanges();
  sel?.addRange(after);
}

/** Wrap the selection in a link, mirroring `execCommand("createLink", …)`. The caller supplies the
 *  range because the URL prompt drops the live selection. */
export function createLink(range: Range, url: string): void {
  if (range.collapsed) return;
  // Links don't nest: within one this is its new address, and those it takes in become part of it.
  const isLink = `a:not(${PICTURE})`;
  const common = range.commonAncestorContainer;
  const within = (common.nodeType === 1 ? (common as Element) : common.parentElement)?.closest(
    isLink,
  );
  if (within) {
    (within as HTMLAnchorElement).href = url;
    return;
  }
  const made = wrapRange(range, () => {
    const a = document.createElement("a");
    a.href = url;
    return a;
  });
  for (const el of made)
    for (const nested of Array.from(el.querySelectorAll(isLink))) unwrap(nested as HTMLElement);
}

/** Retag the block containing the selection, mirroring `execCommand("formatBlock", …)`.
 *
 * Finds the nearest block-level ancestor inside the editor and swaps its tag, preserving children.
 * When the selection sits in loose text with no block wrapper (the editor's default state) or spans
 * blocks, each covered line becomes such a block; for `pre`, adjacent lines share one. With nothing
 * there yet, an empty block is inserted for the text to come. Re-applying the same tag returns a block
 * to a plain paragraph, which is how the heading buttons toggle. */
export function formatBlock(root: HTMLElement, tag: string): void {
  const wanted = tag.replace(/[<>]/g, "").toLowerCase();
  const lines = overLines(root, /^h\d$/.test(wanted));
  if (!lines) return;
  const { range, caret } = lines;
  const block = closestWithin(range.commonAncestorContainer, root, (el) =>
    BLOCKS.has(el.tagName.toLowerCase()),
  );
  const isWanted = (n: Node) => n.nodeName.toLowerCase() === wanted;
  if (block) {
    const replacement = document.createElement(isWanted(block) ? "p" : wanted);
    block.before(replacement);
    moveContents(block, replacement);
    reselect(replacement, replacement, caret);
    return;
  }
  const units = coveredUnits(root, range);
  if (units.length === 0) {
    const empty = document.createElement(wanted);
    empty.appendChild(document.createElement("br")); // gives the empty block a line to type on
    range.insertNode(empty);
    selectContents(empty);
    window.getSelection()?.collapseToStart();
    return;
  }
  const groups = lineRuns(units); // the rest of the note, and any list or table, keeps its format
  if (groups.length === 0) return;
  const target = groups.flat(2).every(isWanted) ? "p" : wanted;
  const made: HTMLElement[] = [];
  for (const group of groups) {
    for (const [i, unit] of group.entries()) {
      if (i === 0 || target !== "pre") {
        const el = document.createElement(target);
        root.insertBefore(el, unit[0]);
        made.push(el);
      } else made[made.length - 1].appendChild(document.createElement("br"));
      moveUnit(unit, made[made.length - 1]);
    }
  }
  reselect(made[0], made[made.length - 1], caret);
}

/** The lines of a code block. */
function codeLines(pre: HTMLElement): string[] {
  for (const br of Array.from(pre.querySelectorAll("br"))) br.replaceWith("\n");
  return withoutLastBreaks(pre.textContent ?? "").split("\n");
}

/** Move a block's contents to `target` and drop the block. Code leaves its `<pre>` as plain lines: the
 *  inline <code> it holds can't span them. */
function moveContents(block: HTMLElement, target: HTMLElement): void {
  if (block.tagName === "PRE" && target.tagName !== "PRE") {
    for (const [i, line] of codeLines(block).entries()) {
      if (i > 0) target.appendChild(document.createElement("br"));
      target.append(line);
    }
  } else while (block.firstChild) target.appendChild(block.firstChild);
  block.remove();
}

/** Move one covered line into `target`, without its block wrapper if it has one. */
function moveUnit(unit: Node[], target: HTMLElement): void {
  for (const node of unit) {
    if (isBlockEl(node)) moveContents(node as HTMLElement, target);
    else target.appendChild(node);
  }
}

/** Covered units as runs of adjacent lines, split at the lists and tables between them, so what is made
 *  of each run can take its place without anything changing order. */
function lineRuns(units: Node[][]): Node[][][] {
  const runs: Node[][][] = [[]];
  for (const unit of units) {
    if (unit.some(isStructure)) runs.push([]);
    else runs[runs.length - 1].push(unit);
  }
  return runs.filter((run) => run.length > 0);
}

/** Make each line of the covered paragraphs a paragraph, so that a command takes the lines it is meant for. For
 *  headings, which are one line each, the lines of a code block too. */
function splitLines(root: HTMLElement, range: Range, code: boolean): void {
  // Text moves as whole nodes, so a place in it stays good. Any other is held by an empty one.
  const hold = (end: boolean): [Node, number] => {
    const [node, offset] = end
      ? [range.endContainer, range.endOffset]
      : [range.startContainer, range.startOffset];
    if (node.nodeType === 3) return [node, offset];
    const mark = document.createTextNode("");
    node.insertBefore(mark, node.childNodes[offset] ?? null);
    return [mark, 0];
  };
  const end = hold(true);
  const start = hold(false);
  range.setStart(...start);
  range.setEnd(...end);
  let recreated: [Node, Node] | null = null;
  for (const child of Array.from(root.children) as HTMLElement[]) {
    if (!range.intersectsNode(child) || endsAtStartOf(range, child)) continue;
    if (code && child.tagName === "PRE") {
      const lines = codeLines(child)
        .filter((line) => line.trim())
        .map((line) => {
          const p = document.createElement("p");
          p.textContent = line;
          return p;
        });
      if (lines.length === 0) continue;
      child.replaceWith(...lines);
      recreated = [recreated?.[0] ?? lines[0], lines[lines.length - 1]];
    }
    if (child.tagName !== "P" && child.tagName !== "DIV") continue;
    for (const br of Array.from(child.querySelectorAll("br")).reverse()) {
      const rest = document.createRange();
      rest.setStartAfter(br);
      rest.setEnd(child, child.childNodes.length);
      const tail = rest.extractContents(); // whole text nodes, moved as they are
      if (!tail.textContent && !tail.querySelector("img,[data-img],br")) continue;
      const next = child.cloneNode(false) as HTMLElement;
      next.append(tail);
      child.after(next);
      if (child.textContent) br.remove();
    }
  }
  if (recreated) selectAcross(...recreated);
  const sel = window.getSelection();
  if (!recreated) sel?.setBaseAndExtent(...start, ...end);
  for (const [node] of [start, end]) if (!node.textContent) node.parentNode?.removeChild(node);
}

/** The selection, with each line of the paragraphs it covers in one of its own, and where the caret was. */
function overLines(root: HTMLElement, code = false) {
  const range = rangeWithin(root);
  if (!range) return null;
  const caret = caretOf(range);
  splitLines(root, range, code);
  const over = rangeWithin(root);
  return over && { range: over, caret };
}

/** Whether a selection runs up to the start of `node` and takes in nothing of it. */
function endsAtStartOf(range: Range, node: Node): boolean {
  if (!node.contains(range.endContainer) || node.contains(range.startContainer)) return false;
  const inside = document.createRange();
  inside.setStart(node, 0);
  inside.setEnd(range.endContainer, range.endOffset);
  const part = inside.cloneContents();
  return !part.textContent && !part.querySelector("img,br,input");
}

/** The root-level units a range covers: each block-level child is its own unit, and a run of loose
 *  inline/text siblings collapses into one (that run is a "line" as far as the user is concerned). */
function coveredUnits(root: HTMLElement, range: Range): Node[][] {
  const units: Node[][] = [];
  let run: Node[] = [];
  const flush = () => {
    // Not the bare line breaks between the blocks of rendered HTML: they aren't lines of the note.
    if (run.some((n) => n.nodeType !== 3 || /\S/.test(n.textContent ?? ""))) units.push(run);
    run = [];
  };
  for (const child of Array.from(root.childNodes)) {
    // Not a block the selection only ends at the start of: a triple-click reaches into the next line.
    const hit = range.intersectsNode(child) && !endsAtStartOf(range, child);
    if (isLineBreak(child)) {
      flush();
    } else if (isBlockEl(child) || isStructure(child)) {
      flush();
      if (hit) units.push([child]);
    } else if (hit) {
      run.push(child);
    } else {
      flush();
    }
  }
  flush();
  return units;
}

/** Turn a list item into a plain block where it stands. The items after it go on in a list of their own. */
function liftItem(li: HTMLElement): HTMLElement {
  const list = li.parentElement as HTMLElement;
  const items = Array.from(list.children).filter((el) => el.tagName === "LI");
  const block = document.createElement("div");
  li.querySelector(':scope > input[type="checkbox"]')?.remove();
  while (li.firstChild) block.appendChild(li.firstChild);
  const rest = list.cloneNode(false) as HTMLElement;
  rest.removeAttribute("data-tight");
  const start = list.getAttribute("start"); // a list that has its own numbers keeps them
  if (start) rest.setAttribute("start", String(Number(start) + items.indexOf(li) + 1));
  while (li.nextSibling) rest.appendChild(li.nextSibling);
  li.remove();
  list.after(block);
  if (rest.querySelector("li")) block.after(rest);
  if (!list.querySelector("li")) list.remove();
  return block;
}

/**
 * Toggle the selection between a list and plain blocks, replacing
 * `execCommand("insertUnorderedList" | "insertOrderedList")`.
 *
 * Three cases: already a list of this kind → unwrap it; already a list of the *other* kind → retag
 * the container (bulleted ↔ numbered); otherwise → wrap each covered line in an `<li>`.
 *
 * This is tractable — where a general list implementation would not be — because of two facts about
 * this editor specifically. The markdown subset behind it is **flat**: `noteFormat.serializeList`
 * walks only the *direct* `<li>` children of a list, so nested lists aren't representable and
 * therefore aren't a requirement. And splitting an item on Enter, or merging on Backspace, is native
 * `contentEditable` behaviour rather than something `execCommand` provided — so only the toggle itself
 * ever needed replacing.
 *
 * A selection can span several lists: while any of them is of the other kind they all become this kind,
 * and only then does the button turn them off. Toggling some of a list's items off splits it around them.
 */
export function toggleList(root: HTMLElement, ordered: boolean): void {
  const lines = overLines(root);
  if (!lines) return;
  const { range, caret } = lines;
  const wanted = ordered ? "ol" : "ul";
  const covered = coveredTextNodes(range, root);
  if (covered.length === 0 && !caret) return;

  const inText: Node[] = covered.length > 0 ? covered : [range.startContainer]; // on an empty line
  const items = inText.map((n) => closestWithin(n, root, (el) => el.tagName === "LI"));
  if (items.every(Boolean)) {
    const lis = [...new Set(items as HTMLElement[])];
    const containers = new Set(lis.map((li) => li.parentElement as HTMLElement));
    const others = [...containers].filter((list) => list.tagName.toLowerCase() !== wanted);
    // Switching kind keeps the items and only retags their container.
    if (others.length > 0) {
      for (const list of others) {
        const next = document.createElement(wanted);
        // A numbered item can't be ticked off.
        if (ordered)
          for (const box of list.querySelectorAll('input[type="checkbox"]')) box.remove();
        while (list.firstChild) next.appendChild(list.firstChild);
        list.replaceWith(next);
      }
      reselect(lis[0], lis[lis.length - 1], caret);
      return;
    }
    // Same kind → toggle off: each item becomes a plain block again.
    const made = lis.map(liftItem);
    reselect(made[0], made[made.length - 1], caret);
    return;
  }

  const units = coveredUnits(root, range);
  if (units.length === 0) {
    const empty = document.createElement(wanted);
    empty.appendChild(document.createElement("li")).appendChild(document.createElement("br"));
    range.insertNode(empty);
    reselect(empty, empty, caret);
    return;
  }
  const lists: HTMLElement[] = [];
  for (const run of lineRuns(units)) {
    const list = document.createElement(wanted);
    root.insertBefore(list, run[0][0]);
    for (const unit of run) {
      if (unit[0].nodeName === "PRE") {
        for (const line of codeLines(unit[0] as HTMLElement)) {
          const li = document.createElement("li");
          li.append(line);
          list.appendChild(li);
        }
        (unit[0] as HTMLElement).remove();
        continue;
      }
      // Without the block wrapper: an <li> wrapping a <div> serialises with a stray blank line, and the
      // markdown subset has no use for it.
      const li = document.createElement("li");
      moveUnit(unit, li);
      list.appendChild(li);
    }
    lists.push(list);
  }
  if (lists.length > 0) reselect(lists[0], lists[lists.length - 1], caret);
}
