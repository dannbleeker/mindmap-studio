import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useState,
} from "react";
import { t } from "../i18n";
import type { MindMapHandle } from "../mindmap";
import type { MapNode, MindMapDoc } from "../model/types";

// "Paste text → map": parse a pasted outline / bullet list / Markdown / spreadsheet selection into a
// topic forest, then drop it in as a NEW map or UNDER the current selection. Lifted out of App; the
// parse + both placements are behaviour-identical. The dialog's live "N topics" count comes from
// `count`.

/** The parser is loaded with the first use, to keep it out of the entry chunk. */
const parse = async (text: string): Promise<MapNode[]> =>
  (await import("../io/pasteTable")).parsePaste(text);

/** Total nodes in a forest (recursive). */
function countForest(nodes: MapNode[]): number {
  return nodes.reduce((sum, n) => sum + 1 + countForest(n.children), 0);
}

export interface UsePasteOutline {
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  text: string;
  setText: Dispatch<SetStateAction<string>>;
  /** Live topic count of the current text (for the dialog footer). */
  count: number;
  /** Parse the text into a new map (single root, or a synthetic "Pasted map" wrapping a multi-root). */
  addAsNewMap: () => Promise<void>;
  /** Append the parsed forest under the selected topic (false → hints to select one). */
  addUnderSelected: () => Promise<void>;
}

export function usePasteOutline(opts: {
  /** Open a new map. False when the one in the editor has to stay. */
  load: (doc: MindMapDoc) => Promise<boolean>;
  mapRef: RefObject<MindMapHandle | null>;
  showHint: (message: string) => void;
}): UsePasteOutline {
  const { load, mapRef, showHint } = opts;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [count, setCount] = useState(0);
  useEffect(() => {
    let current = true;
    if (!text) setCount(0);
    else
      void parse(text).then((forest) => {
        if (current) setCount(countForest(forest));
      });
    return () => {
      current = false;
    };
  }, [text]);

  const addAsNewMap = useCallback(async () => {
    const forest = await parse(text);
    if (forest.length === 0) {
      showHint(t("app.nothingToAddPasteAn"));
      return;
    }
    const root: MapNode =
      forest.length === 1 ? forest[0] : { id: "root", topic: "Pasted map", children: forest };
    const opened = await load({
      schemaVersion: 1,
      id: crypto.randomUUID(),
      title: root.topic,
      root,
      meta: { source: "paste" },
    });
    if (!opened) return; // the text stays for another try
    setOpen(false);
    setText("");
    showHint(t("app.createdAMapFromThe"));
  }, [text, load, showHint]);

  const addUnderSelected = useCallback(async () => {
    const forest = await parse(text);
    if (forest.length === 0) {
      showHint(t("app.nothingToAddPasteAn"));
      return;
    }
    if (!mapRef.current?.addSubtreeToSelected(forest)) {
      showHint(t("app.selectANodeFirstOr"));
      return;
    }
    setOpen(false);
    setText("");
    showHint(t("hint.addedTopics", { n: countForest(forest) }));
  }, [text, mapRef, showHint]);

  return { open, setOpen, text, setText, count, addAsNewMap, addUnderSelected };
}
