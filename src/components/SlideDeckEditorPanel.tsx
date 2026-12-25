import { useEffect, useRef, useState } from "react";
import { panelTitle } from "../Panels";
import { Button, Panel, Select } from "../design/primitives";
import { colors, fontSize } from "../design/tokens";
import { t } from "../i18n";
import type { SlideRef } from "../model/types";
import { addSlide, removeSlide, reorderSlides, setSlideNote } from "../present/deckEdit";
import { OVERVIEW_SLIDE_ID } from "../present/slides";
import { inputStyle } from "../ui";

// Custom slide-deck editor (#3): reorder / add / remove the presentation slides and give each a
// speaker note, overriding the auto walk-through. The deck is seeded from the resolved slides (so it
// starts as today's auto deck), and every edit commits the full explicit deck via onChange — turning
// the map "custom". "Restore default" clears it back to the auto deck. Pure list ops live in deckEdit.
export function SlideDeckEditorPanel({
  deck,
  topics,
  isCustom,
  onChange,
  onRestoreDefault,
}: {
  /** The current deck rows (each ref + a resolved display heading). */
  deck: { ref: SlideRef; heading: string }[];
  /** Every topic in the map, for the "add slide" picker. */
  topics: { id: string; topic: string; depth: number }[];
  /** Whether a custom deck is in effect (enables "Restore default"). */
  isCustom: boolean;
  /** Commit the edited deck (the full explicit slide list). */
  onChange: (slides: SlideRef[], coalesceKey?: string) => void;
  /** Clear the custom deck back to the auto walk-through. */
  onRestoreDefault: () => void;
}) {
  const [addId, setAddId] = useState("");
  const refs = deck.map((d) => d.ref);
  // Moving or removing a slide takes the button pressed away: which one goes on from there.
  const list = useRef<HTMLDivElement>(null);
  const refocus = useRef<{ row: number; act: "up" | "down" | "remove" } | null>(null);
  const button = (row: number, act: string) =>
    list.current?.querySelector<HTMLButtonElement>(`[data-slide-act="${row} ${act}"]:enabled`);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once the deck shows the change
  useEffect(() => {
    const to = refocus.current;
    refocus.current = null;
    if (!to || (document.activeElement && document.activeElement !== document.body)) return;
    const row = Math.min(to.row, deck.length - 1);
    const other = to.act === "up" ? "down" : "up";
    (button(row, to.act) ?? button(row, other))?.focus();
  }, [deck]);
  const change = (slides: SlideRef[], row: number, act: "up" | "down" | "remove") => {
    refocus.current = { row, act };
    onChange(slides);
  };
  return (
    <Panel>
      <div style={panelTitle}>🎞 {t("panel.slideDeck")}</div>
      <div style={{ padding: "0 10px 4px", fontSize: fontSize.sm, color: colors.faint }}>
        {t("panel.deckExplain")}
      </div>
      <div ref={list} style={{ overflowY: "auto", padding: "0 0 8px" }}>
        {deck.map((row, i) => (
          <div
            key={`${row.ref.nodeId}:${i}`}
            style={{ padding: "4px 10px", borderTop: `1px solid ${colors.border}` }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  overflowWrap: "anywhere",
                  fontSize: fontSize.sm,
                  color: colors.text,
                }}
              >
                {i + 1}. {row.heading}
                {row.ref.nodeId === OVERVIEW_SLIDE_ID ? " (overview)" : ""}
              </span>
              <Button
                data-slide-act={`${i} up`}
                onClick={() => change(reorderSlides(refs, i, i - 1), i - 1, "up")}
                disabled={i === 0}
                title={t("panel.moveUp")}
                aria-label={t("panel.moveSlideUp", { name: row.heading })}
                style={{ padding: "0 6px", fontSize: fontSize.sm }}
              >
                ↑
              </Button>
              <Button
                data-slide-act={`${i} down`}
                onClick={() => change(reorderSlides(refs, i, i + 1), i + 1, "down")}
                disabled={i === deck.length - 1}
                title={t("panel.moveDown")}
                aria-label={t("panel.moveSlideDown", { name: row.heading })}
                style={{ padding: "0 6px", fontSize: fontSize.sm }}
              >
                ↓
              </Button>
              <Button
                data-slide-act={`${i} remove`}
                onClick={() => change(removeSlide(refs, i), i, "remove")}
                title={t("panel.removeSlide")}
                aria-label={t("panel.removeNamed", { name: row.heading })}
                style={{ padding: "0 6px", fontSize: fontSize.sm }}
              >
                ✕
              </Button>
            </div>
            <textarea
              value={row.ref.note ?? ""}
              onChange={(e) => onChange(setSlideNote(refs, i, e.target.value), `slideNote:${i}`)}
              placeholder={t("panel.speakerNotePlaceholder")}
              aria-label={t("panel.speakerNoteFor", { name: row.heading })}
              rows={2}
              style={{ ...inputStyle, width: "100%", marginTop: 3, resize: "vertical" }}
            />
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 4, padding: "6px 10px", alignItems: "center" }}>
        <Select
          value={addId}
          onChange={(e) => setAddId(e.target.value)}
          aria-label={t("panel.addASlide")}
          style={{ width: "auto", flex: 1, minWidth: 0 }}
        >
          <option value="">{t("panel.addASlide2")}</option>
          {topics.map((topic) => (
            <option key={topic.id} value={topic.id}>
              {`${"  ".repeat(topic.depth)}${topic.topic || t("common.untitled")}`}
            </option>
          ))}
        </Select>
        <Button
          onClick={() => {
            // The topic picked may have been deleted since.
            if (topics.some((topic) => topic.id === addId)) onChange(addSlide(refs, addId));
            setAddId("");
          }}
          style={{ fontSize: fontSize.sm }}
        >
          {t("panel.addRow")}
        </Button>
      </div>
      {isCustom ? (
        <Button onClick={onRestoreDefault} style={{ margin: "0 10px 8px", fontSize: fontSize.sm }}>
          {t("panel.restoreDefaultDeck")}
        </Button>
      ) : null}
    </Panel>
  );
}
