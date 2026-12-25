import { t } from "../../i18n/registry";
import "./messages";
import { downloadBlob } from "../../io/download";
import { safeFileStem } from "../../io/fileName";
import { contentOf } from "../../model/content";
import { duplicateOf, withTitle } from "../../model/duplicate";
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

/** Awaits a change to the library, tells the user when it couldn't be stored, and has the list read anew. */
export async function change(
  ctx: Pick<StartContext, "showHint" | "onLibraryChange">,
  work: Promise<unknown>,
): Promise<void> {
  try {
    await work;
  } catch {
    ctx.showHint?.(t("start.notStored"));
  }
  ctx.onLibraryChange();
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
    case "pin":
      return change(ctx, setMapPinned(entry.id, !doc.meta?.pinned));
    case "duplicate":
      return change(ctx, saveMap(duplicateOf(doc)));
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

/** Apply a rename to the stored map — updates the title, and the root topic that shows it, then saves. The UI lives in
 *  the themed rename dialog (StartScreen / MapDialogs); this is the store op it calls on confirm. */
export async function renameMapTitle(id: string, title: string): Promise<void> {
  const name = title.trim();
  if (!name) return;
  const doc = await loadMap(id);
  if (!doc) return;
  const renamed = withTitle(doc, name);
  await saveMap(renamed);
  if (contentOf(renamed) !== contentOf(doc)) await markFileStale(id);
}
