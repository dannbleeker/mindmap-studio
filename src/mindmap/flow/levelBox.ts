// On its own, not in style.ts: what is loaded before the canvas needs it too.

/** Whether a topic is bold: by its own weight, or else by default (`resolveLevelBox`). */
export function isBoldTopic(weight: string | undefined, byDefault: boolean): boolean {
  return weight ? weight === "bold" || Number(weight) >= 600 : byDefault;
}

/** Level-based topic classification (MindManager reads hierarchy from shape alone): a depth-1 main is
 *  FILLED with the branch colour, depth-2 keeps the bordered card, and a depth-3+ leaf drops the box
 *  for a short branch-colour underline. A manual background/border always wins (the node reverts to a
 *  normal card). Single source for the live node (TopicNode) AND the SVG exporter so the two can never
 *  classify the same node differently — the canvas==export invariant; each maps these flags to its own
 *  CSS / SVG tokens. Pure. */
export function resolveLevelBox(p: {
  isRoot: boolean;
  geom: boolean;
  depth: number;
  style?: { background?: string; border?: string; fill?: string; fillImage?: string };
}): { filledMain: boolean; underlineLeaf: boolean } {
  const styled = !p.isRoot && !p.geom;
  // A branch-derived fill (tint/gradient) or an image fill renders the node as a normal card, like a
  // manual background.
  const filled = !!p.style?.background || !!p.style?.fill || !!p.style?.fillImage;
  return {
    filledMain: styled && p.depth === 1 && !filled,
    underlineLeaf: styled && p.depth >= 3 && !filled && !p.style?.border,
  };
}
