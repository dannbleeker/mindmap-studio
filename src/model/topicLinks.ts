import type { MapNode } from "./types";

const PREFIX = "#node=";

/** Point the links between `topics` (a topic's own ones and those in its note) at new ids: `newId` gives
 *  the one a topic got. A link to any other topic is left alone, or dropped when it `mustResolve`.
 *  Changes the topics themselves, so hand it copies. */
export function relinkTopics(
  topics: MapNode[],
  newId: (id: string) => string | undefined,
  mustResolve = false,
): void {
  const relink = (link: string): string | undefined => {
    if (!link.startsWith(PREFIX)) return link;
    const id = newId(link.slice(PREFIX.length));
    return id ? PREFIX + id : mustResolve ? undefined : link;
  };
  for (const n of topics) {
    if (n.hyperlink) n.hyperlink = relink(n.hyperlink);
    if (n.hyperlinks) n.hyperlinks = n.hyperlinks.map((l) => relink(l) ?? l);
    if (n.note)
      n.note = n.note.replace(/\]\((#node=[^)\s]+)\)/g, (_, link) => `](${relink(link) ?? link})`);
    relinkTopics(n.children, newId, mustResolve);
  }
}
