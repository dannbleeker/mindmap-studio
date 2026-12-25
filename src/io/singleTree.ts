import { t } from "../i18n/registry";
import type { MapNode, MindMapDoc } from "../model/types";

/** The whole map as one tree, for formats that have room for one only: its floating topics come last,
 *  under a "Floating topics" branch as in the Outline. */
export function singleTree(doc: MindMapDoc): MapNode {
  if (!doc.floatingTopics?.length) return doc.root;
  const floating: MapNode = {
    id: "floating-topics",
    topic: t("panel.floatingTopics"),
    children: doc.floatingTopics,
  };
  return { ...doc.root, children: [...doc.root.children, floating] };
}
