import type { MindMapDoc } from "./types";

/** `doc` as a map called `title`. The central topic goes along when it is the title, as it usually is: an
 *  imported map can have one of its own, which stays. */
export function withTitle(doc: MindMapDoc, title: string): MindMapDoc {
  return {
    ...doc,
    title,
    root:
      doc.root.topic === doc.title ? { ...doc.root, topic: title, topicRich: undefined } : doc.root,
  };
}

/** A separate map with the same content as `doc`. */
export function duplicateOf(doc: MindMapDoc): MindMapDoc {
  return { ...withTitle(structuredClone(doc), `${doc.title} (copy)`), id: crypto.randomUUID() };
}
