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
}

function placeOf(root: Node, node: Node, offset: number): Place {
  const path = [offset];
  for (let n = node; n !== root && n.parentNode; n = n.parentNode)
    path.unshift(Array.prototype.indexOf.call(n.parentNode.childNodes, n));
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

export class EditHistory {
  private steps: Step[] = [];
  private at = 0;
  private typedAt = 0;

  /** Start over: `root` holds something else now. */
  reset(root: HTMLElement): void {
    this.steps = [{ html: root.innerHTML, selection: null }];
    this.at = 0;
    this.typedAt = 0;
  }

  /** Before a command: where to put the selection when it is undone. */
  mark(root: HTMLElement): void {
    if (this.steps[this.at]?.html === root.innerHTML)
      this.steps[this.at].selection = selectionIn(root);
  }

  /** After a change. */
  record(root: HTMLElement, typed = false): void {
    const now = Date.now();
    const goesOn = typed && this.at > 0 && now - this.typedAt < TYPING_MS;
    this.typedAt = typed ? now : 0;
    const step = { html: root.innerHTML, selection: selectionIn(root) };
    if (step.html === this.steps[this.at]?.html) return;
    this.steps.length = this.at + 1; // what was undone can't be redone after another change
    if (goesOn) this.steps[this.at] = step;
    else this.at = this.steps.push(step) - 1;
    let chars = this.steps.reduce((sum, s) => sum + s.html.length, 0);
    while (this.steps.length > 2 && (this.steps.length > MAX_STEPS || chars > MAX_CHARS)) {
      chars -= this.steps.shift()?.html.length ?? 0;
      this.at--;
    }
  }

  /** One step back (-1) or forward (1). Whether there was one. */
  go(root: HTMLElement, by: -1 | 1): boolean {
    const step = this.steps[this.at + by];
    if (!step) return false;
    this.at += by;
    this.typedAt = 0;
    root.innerHTML = step.html; // what this editor held a moment ago
    if (step.selection) {
      const [start, end] = step.selection.map((p) => nodeAt(root, p));
      window.getSelection()?.setBaseAndExtent(...start, ...end);
    }
    return true;
  }
}
