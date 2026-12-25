import { downloadBlob } from "../../io/download";
import { safeFileStem } from "../../io/fileName";
import { contentOf } from "../../model/content";
import type { MindMapDoc } from "../../model/types";
import { loadMap, markFileStale, saveMap, setMapPinned } from "../../store/mapStore";
import type { MapEntry } from "./MapCard";
import type { StartContext } from "./types";

// The MapCard kebab actions, wired to the store. Shared by Home / All maps / Recent.

function download(doc: MindMapDoc): void {
  const name = safeFileStem(doc.title, "map");
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
  downloadBlob(blob, `${name}.json`);
}

export async function handleMapAction(
  action: string,
  entry: MapEntry,
  ctx: StartContext,
): Promise<void> {
  const doc = await loadMap(entry.id);
  if (!doc) return ctx.onLibraryChange(); // deleted in another tab: the list is out of date
  switch (action) {
    case "open":
      ctx.onOpen(doc);
      return;
    case "rename":
      // Hand off to the themed rename dialog (StartScreen owns it) instead of a raw window.prompt.
      ctx.requestRename?.(entry.id, doc.title);
      return;
    case "pin": {
      await setMapPinned(entry.id, !doc.meta?.pinned);
      ctx.onLibraryChange();
      return;
    }
    case "duplicate": {
      const copy: MindMapDoc = { ...structuredClone(doc), id: crypto.randomUUID() };
      copy.title = `${doc.title} (copy)`;
      // The central topic usually is the title. An imported map can have one of its own, which stays.
      if (doc.root.topic === doc.title)
        copy.root = { ...copy.root, topic: copy.title, topicRich: undefined };
      await saveMap(copy);
      ctx.onLibraryChange();
      return;
    }
    case "move":
      ctx.requestMove?.(entry.id, doc.title);
      return;
    case "export":
      download(doc);
      return;
    case "delete":
      // Hand off to the themed confirm dialog (StartScreen owns it) instead of a raw window.confirm.
      ctx.requestDelete?.(entry.id, doc.title);
      return;
  }
}

/** Apply a rename to the stored map — updates the title + the root topic, then saves. The UI lives in
 *  the themed rename dialog (StartScreen / MapDialogs); this is the store op it calls on confirm. */
export async function renameMapTitle(id: string, title: string): Promise<void> {
  const name = title.trim();
  if (!name) return;
  const doc = await loadMap(id);
  if (!doc) return;
  const before = contentOf(doc);
  doc.title = name;
  doc.root = { ...doc.root, topic: name, topicRich: undefined };
  await saveMap(doc);
  if (contentOf(doc) !== before) await markFileStale(id);
}
