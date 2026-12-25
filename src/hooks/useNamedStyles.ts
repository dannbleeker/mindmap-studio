import { t } from "../i18n";
import type { NodeStyle } from "../model/types";
import type { MapNode } from "../model/types";
import { useStoredList } from "./useStoredList";

/** A reusable, named per-node style (the "styles organizer"); persisted app-wide. */
export interface NamedStyle {
  id: string;
  name: string;
  style: NodeStyle;
}

// Named styles ("styles organizer"): a small app-wide library of saved looks, persisted in
// localStorage so a style is reusable across maps. "Save style" captures the *selected* node's style;
// lifted out of App so the shell isn't carrying the persistence + capture logic inline.

const KEY = "mindmap-named-styles";

const cleanStyles = (stored: unknown[]): NamedStyle[] =>
  (stored as NamedStyle[]).filter(
    (s) => typeof s?.name === "string" && s.style && typeof s.style === "object",
  );

interface Options {
  /** The currently-selected node — its `style` is what "Save style" captures. */
  selectedNode: MapNode | null;
  /** Surface a transient hint (e.g. when there's nothing styled to save). */
  showHint: (message: string) => void;
}

export function useNamedStyles({ selectedNode, showHint }: Options) {
  const [namedStyles, setNamedStyles] = useStoredList(KEY, cleanStyles, () =>
    showHint(t("hint.styleNotStored")),
  );

  // Capture the selected node's style under `name` (replacing any same-named entry). A node with no
  // style is a no-op with a hint — there's nothing to save. Returns whether there was.
  const saveNamedStyle = (name: string): boolean => {
    const style = selectedNode?.style;
    if (!style || Object.keys(style).length === 0) {
      showHint("Select a styled topic first (style it, then save it as a named style).");
      return false;
    }
    setNamedStyles((prev) => [
      ...prev.filter((s) => s.name !== name),
      { id: crypto.randomUUID(), name, style },
    ]);
    return true;
  };

  const deleteNamedStyle = (id: string) =>
    setNamedStyles((prev) => prev.filter((s) => s.id !== id));

  return { namedStyles, saveNamedStyle, deleteNamedStyle };
}
