// Undo and redo for an editor whose commands change its contents directly. The browser's own undo knows only
// about typing: it can't take such a change back, and goes wrong on the typing before it.

const TYPING_MS = 1000; // changes by typing closer together than this are one step
const MAX_STEPS = 200;
const MAX_CHARS = 20_000_000; // a note can hold pictures

/** A place in the contents: the child to take at each level, and the offset in the last one. */
type Place = number[];

interface Step {
  html: string;
  selection: [Place, Place] | null;
  /** What came with this step outside the editor, such as a link: undone and redone with it. */
  also?: (on: boolean) => void;
}

/** The children before `count` as they will be when read back from HTML, where adjacent text is one. */
function childrenBefore(parent: Node, count: number): number {
  let n = 0;
  let inText = false;
  for (const child of [...parent.childNodes].slice(0, count)) {
    const text = child.nodeType === 3;
    if (text && !child.textContent) continue;
    if (!text || !inText) n++;
    inText = text;
  }
  return n;
}

function placeOf(root: Node, node: Node, offset: number): Place {
  const before = node.childNodes[offset - 1];
  if (before?.nodeType === 3) return placeOf(root, before, (before as Text).length);
  let at = node.nodeType === 3 ? offset : childrenBefore(node, offset);
  let first = node;
  if (node.nodeType === 3)
    while (first.previousSibling?.nodeType === 3) {
      first = first.previousSibling;
      at += (first as Text).length;
    }
  const path = [at];
  for (let n = first; n !== root && n.parentNode; n = n.parentNode)
    path.unshift(
      childrenBefore(n.parentNode, [...n.parentNode.childNodes].indexOf(n as ChildNode)),
    );
  return path;
}

function nodeAt(root: Node, place: Place): [Node, number] {
  let node = root;
  for (const i of place.slice(0, -1)) node = node.childNodes[i] ?? node;
  const length = node.nodeType === 3 ? (node as Text).length : node.childNodes.length;
  return [node, Math.min(place[place.length - 1], length)];
}

function selectionIn(root: HTMLElement): Step["selection"] {
  const sel = window.getSelection();
  if (!sel?.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!root.contains(r.commonAncestorContainer)) return null;
  return [
    placeOf(root, r.startContainer, r.startOffset),
    placeOf(root, r.endContainer, r.endOffset),
  ];
}

class EditHistory {
  private steps: Step[] = [];
  private at = 0;
  private typedAt = 0;

  constructor(private readonly root: HTMLElement) {
    this.reset();
    root.addEventListener("beforeinput", (e) => {
      // The browser's own undo, from its menu.
      if (e.inputType !== "historyUndo" && e.inputType !== "historyRedo") return this.mark();
      e.preventDefault();
      this.go(e.inputType === "historyUndo" ? -1 : 1);
    });
    root.addEventListener("input", (e) =>
      this.record(/^(insert(Composition)?Text|deleteContent)/.test((e as InputEvent).inputType)),
    );
    root.addEventListener("keydown", (e) => {
      const key = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (key !== "z" && key !== "y")) return;
      e.preventDefault();
      this.go(key === "y" || e.shiftKey ? 1 : -1);
    });
  }

  reset(): void {
    this.steps = [{ html: this.root.innerHTML, selection: null }];
    this.at = 0;
    this.typedAt = 0;
  }

  run(command: () => void, also?: Step["also"]): void {
    this.root.focus();
    this.mark();
    command();
    this.record(false, also);
    this.tell();
  }

  /** Take back all that came along with the steps, for text that is dropped; or keep it from now on. */
  settle(keep: boolean): void {
    for (const step of this.steps.slice(1, this.at + 1).reverse()) if (!keep) step.also?.(false);
    for (const step of this.steps) step.also = undefined;
  }

  /** Before a change: where to put the selection when it is undone. */
  private mark(): void {
    const step = this.steps[this.at];
    if (step.html === this.root.innerHTML) step.selection = selectionIn(this.root);
  }

  private record(typed: boolean, also?: Step["also"]): void {
    const step: Step = { html: this.root.innerHTML, selection: selectionIn(this.root), also };
    if (step.html === this.steps[this.at].html) return;
    const now = Date.now();
    const goesOn = typed && this.at > 0 && now - this.typedAt < TYPING_MS;
    this.typedAt = typed ? now : 0;
    this.steps.length = this.at + 1; // what was undone can't be redone after another change
    if (goesOn) this.steps[this.at] = step;
    else this.at = this.steps.push(step) - 1;
    let chars = this.steps.reduce((sum, s) => sum + s.html.length, 0);
    while (this.steps.length > 2 && (this.steps.length > MAX_STEPS || chars > MAX_CHARS)) {
      chars -= this.steps.shift()?.html.length ?? 0;
      this.at--;
    }
  }

  private go(by: -1 | 1): void {
    const step = this.steps[this.at + by];
    if (!step) return;
    if (by < 0) this.steps[this.at].also?.(false);
    else step.also?.(true);
    this.at += by;
    this.typedAt = 0;
    this.root.innerHTML = step.html; // what this editor held a moment ago
    if (step.selection) {
      const [start, end] = step.selection.map((p) => nodeAt(this.root, p));
      window.getSelection()?.setBaseAndExtent(...start, ...end);
    }
    this.tell();
  }

  /** Changes made here are news to the editor's owner, as typing is. */
  private tell(): void {
    this.root.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

const histories = new WeakMap<HTMLElement, EditHistory>();

/** Undo in this editor goes back as far as what it holds now. Call again when that is replaced. */
export function startHistory(root: HTMLElement): void {
  const known = histories.get(root);
  if (known) known.reset();
  else histories.set(root, new EditHistory(root));
}

/** Run a command on an editor's contents, as one step to undo. `also` takes back (false) or does again (true)
 *  what was done elsewhere with it. */
export function edit(root: HTMLElement, command: () => void, also?: (on: boolean) => void): void {
  histories.get(root)?.run(command, also);
}

/** The text is saved, or dropped: what was done elsewhere with its steps stays, or is taken back. */
export function settle(root: HTMLElement, saved: boolean): void {
  histories.get(root)?.settle(saved);
}
