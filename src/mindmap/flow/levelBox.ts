// On its own, not in style.ts: the inspector needs it, and is loaded before the canvas is.

/** Whether a topic is bold: by its own weight, or else as the central topic. */
export function isBoldTopic(weight: string | undefined, isRoot: boolean): boolean {
  return weight ? weight === "bold" || Number(weight) >= 600 : isRoot;
}
