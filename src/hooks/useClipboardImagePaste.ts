import { type RefObject, useEffect } from "react";
import { t } from "../i18n";
import { fileToMapImage } from "../io/image";
import type { MindMapHandle } from "../mindmap";
import { mapCovered, typing } from "../modal";

// Smart Ctrl/⌘+V on the canvas (not while focused in a text field / note editor, where ordinary paste
// wins). Routes by what's on the clipboard:
//   • an image without words → the selected topic's picture (the node-image pipeline);
//   • otherwise text → parsed into topics and grafted UNDER the selection with no dialog (a single
//     http(s) URL becomes one linked topic; an outline / bullet list / table becomes a subtree —
//     parsePaste already handles both). The Paste-text dialog stays for the no-selection / "as new
//     map" path; this is the fast in-place path Ctrl+V users expect.
// Copied branches still paste via Ctrl/⌘+Shift+V (the internal branch clipboard, keyIntent) — that's
// our own localStorage store, not the OS clipboard a paste event carries, so it stays on its own key.

export function useClipboardImagePaste(
  enabled: boolean,
  mapRef: RefObject<MindMapHandle | null>,
  showHint: (message: string) => void,
): void {
  useEffect(() => {
    if (!enabled) return;
    const onPaste = (e: ClipboardEvent) => {
      if (mapCovered()) return; // the map is behind it
      // A picture pasted while a topic is being named is for that topic, which is the selected one.
      const naming = !!(e.target as Element | null)?.closest?.(
        ".react-flow__node [contenteditable]",
      );
      if (typing() && !naming) return;
      const data = e.clipboardData;
      if (!data) return;
      // Image first (a screenshot / copied picture): drop it onto the selected topic.
      const item = [...(data.items ?? [])].find((i) => i.type.startsWith("image/"));
      const file = item?.getAsFile();
      // …but Excel sends a picture of its cells along with them: words in the HTML mean words were copied.
      if (file && !hasWords(data.getData("text/html"))) {
        e.preventDefault();
        (async () => {
          try {
            const image = await fileToMapImage(file);
            const ok = mapRef.current?.setSelectedImage(image);
            showHint(ok ? t("app.imagePastedOntoTheSelected") : t("app.selectATopicFirstThen"));
          } catch (err) {
            showHint(err instanceof Error ? err.message : t("app.couldnTPasteThatImage"));
          }
        })();
        return;
      }
      if (naming) return;
      // Otherwise, plain text → topics under the selection (URL → linked topic; outline → subtree).
      const text = data.getData("text/plain");
      if (!text.trim()) return;
      e.preventDefault();
      void import("../io/pasteTable").then(({ parsePaste }) => {
        const forest = parsePaste(text);
        if (forest.length === 0) return;
        const ok = mapRef.current?.addSubtreeToSelected(forest);
        if (!ok) {
          showHint(t("app.selectATopicFirstTo"));
          return;
        }
        const n = forest.reduce((s, node) => s + 1 + countKids(node.children), 0);
        showHint(t("hint.pastedTopics", { n }));
      });
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [enabled, mapRef, showHint]);
}

const hasWords = (html: string): boolean =>
  !!html && !!new DOMParser().parseFromString(html, "text/html").body.textContent?.trim();

function countKids(nodes: { children: { children: unknown[] }[] }[]): number {
  return nodes.reduce((s, n) => s + 1 + countKids(n.children as never), 0);
}
