import { useRef, useState } from "react";
import { listRow, panelTitle, styleBtn } from "../Panels";
import { Panel, PanelSection } from "../design/primitives";
import { colors, fontSize, fontWeight } from "../design/tokens";
import { t } from "../i18n";
import type { MapNode } from "../model/types";
import { type IndexEntry, type IndexHit, markerTagIndex } from "../outline";
import { inputStyle } from "../ui";

// A map-wide index of every marker + tag and the nodes carrying it — click a node to jump there.
// Read-only navigation aid (a companion to the per-node Markers palette); reads the live doc.
// Collection lives in the pure markerTagIndex() so it's unit-tested alongside outlineRows.
export function MarkerTagIndex({
  root,
  floatingTopics,
  onPick,
  onRenameTag,
  onDeleteTag,
  tagColorOf,
  onSetTagColor,
  onFilterBy,
}: {
  root: MapNode;
  floatingTopics?: MapNode[];
  onPick: (id: string) => void;
  /** Quick Filter (item 12): show/hide all topics carrying this marker/tag, from the index row. When
   *  omitted, the index stays a pure navigation aid (no filter buttons). */
  onFilterBy?: (kind: "marker" | "tag", key: string) => void;
  /** Tag manager: rename a tag map-wide (rename to an existing name MERGES). When omitted, the Tags
   *  section stays read-only navigation. */
  onRenameTag?: (from: string, to: string) => void;
  /** Tag manager: delete a tag from every node. */
  onDeleteTag?: (tag: string) => void;
  /** The colour currently mapped to a tag (undefined = none). */
  tagColorOf?: (tag: string) => string | undefined;
  /** Tag manager: map a tag to a colour ("" / undefined clears it). Tints every topic carrying it. */
  onSetTagColor?: (tag: string, color: string | undefined) => void;
}) {
  const { markers, tags } = markerTagIndex(root, floatingTopics);
  const manageTags = !!(onRenameTag && onDeleteTag);
  const [editTag, setEditTag] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState("");
  // The tag whose rename button gets the focus back when its field closes from the keyboard.
  const refocusTag = useRef<string | null>(null);

  const jump = (hit: IndexHit, key: string) => (
    <button
      key={`${key}:${hit.id}`}
      type="button"
      onClick={() => onPick(hit.id)}
      title={hit.topic}
      style={{ ...listRow, padding: "2px 10px 2px 24px" }}
    >
      {hit.topic || t("common.untitled")}
    </button>
  );

  const commitTagRename = () => {
    if (editTag && onRenameTag) onRenameTag(editTag, tagDraft.trim());
    setEditTag(null);
  };

  const group = (label: string, entries: IndexEntry[], kind: "marker" | "tag", manage = false) => {
    if (entries.length === 0) return null;
    return (
      <div key={label}>
        <PanelSection>{label}</PanelSection>
        {entries.map(({ key, hits }) => (
          <div key={key}>
            {manage && editTag === key ? (
              <input
                // biome-ignore lint/a11y/noAutofocus: an inline editor opened by an explicit gesture.
                autoFocus
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onBlur={commitTagRename}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault(); // or it would press the button that gets the focus
                    refocusTag.current = tagDraft.trim() || key;
                    commitTagRename();
                  } else if (e.key === "Escape") {
                    refocusTag.current = key;
                    setEditTag(null);
                  }
                }}
                aria-label={t("panel.renameTagNamed", { tag: key })}
                style={{ ...inputStyle, margin: "1px 10px", padding: "2px 6px", width: "auto" }}
              />
            ) : (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "2px 10px",
                  fontSize: fontSize.md,
                  fontWeight: fontWeight.semibold,
                  color: colors.text,
                }}
              >
                <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                  {key}{" "}
                  <span style={{ color: colors.faint, fontWeight: fontWeight.normal }}>
                    ({hits.length})
                  </span>
                </span>
                {onFilterBy ? (
                  <button
                    type="button"
                    onClick={() => onFilterBy(kind, key)}
                    title={
                      kind === "marker"
                        ? t("panel.filterToMarker", { key })
                        : t("panel.filterToTag", { key })
                    }
                    aria-label={t("panel.filterByKindKey", { kind, key })}
                    style={{ ...styleBtn, fontSize: 11, padding: "1px 5px" }}
                  >
                    ⧩
                  </button>
                ) : null}
                {manage ? (
                  <>
                    {onSetTagColor ? (
                      <input
                        type="color"
                        value={tagColorOf?.(key) ?? "#3b82f6"}
                        onChange={(e) => onSetTagColor(key, e.target.value)}
                        title={t("panel.tagColourTitle", { tag: key })}
                        aria-label={t("panel.tagColourLabel", { tag: key })}
                        style={{
                          width: 18,
                          height: 18,
                          padding: 0,
                          border: `1px solid ${colors.border}`,
                          borderRadius: 4,
                          background: "none",
                          cursor: "pointer",
                        }}
                      />
                    ) : null}
                    {onSetTagColor && tagColorOf?.(key) ? (
                      <button
                        type="button"
                        onClick={() => onSetTagColor(key, undefined)}
                        title={t("panel.clearTagColourTitle", { tag: key })}
                        aria-label={t("panel.clearTagColourLabel", { tag: key })}
                        style={{ ...styleBtn, fontSize: 11, padding: "1px 5px" }}
                      >
                        ⊘
                      </button>
                    ) : null}
                    <button
                      type="button"
                      ref={(el) => {
                        if (!el || refocusTag.current !== key) return;
                        refocusTag.current = null;
                        el.focus();
                      }}
                      onClick={() => {
                        refocusTag.current = null;
                        setEditTag(key);
                        setTagDraft(key);
                      }}
                      title={t("panel.renameMergeTag", { tag: key })}
                      aria-label={t("panel.renameTagNamed", { tag: key })}
                      style={{ ...styleBtn, fontSize: 11, padding: "1px 5px" }}
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteTag?.(key)}
                      title={t("panel.deleteTagTitle", { tag: key })}
                      aria-label={t("panel.deleteTagLabel", { tag: key })}
                      style={{ ...styleBtn, fontSize: 11, padding: "1px 5px" }}
                    >
                      ✕
                    </button>
                  </>
                ) : null}
              </div>
            )}
            {hits.map((hit) => jump(hit, key))}
          </div>
        ))}
      </div>
    );
  };

  const empty = markers.length === 0 && tags.length === 0;
  return (
    <Panel>
      <div style={panelTitle}>{t("panel.markersTags")}</div>
      <div style={{ overflowY: "auto", padding: "0 0 8px" }}>
        {empty ? (
          <div style={{ padding: "4px 10px", fontSize: fontSize.md, color: colors.faint }}>
            {t("panel.noMarkersOr")}
          </div>
        ) : null}
        {group(t("common.markers"), markers, "marker")}
        {group(t("common.tags"), tags, "tag", manageTags)}
      </div>
    </Panel>
  );
}
