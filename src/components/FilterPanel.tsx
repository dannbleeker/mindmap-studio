import { useState } from "react";
import { panelTitle } from "../Panels";
import { Button, Chip, Input, Panel, PanelSection, Select } from "../design/primitives";
import { colors, fontSize } from "../design/tokens";
import {
  type CompletionMode,
  type DueMode,
  type FilterCriteria,
  type RelDir,
  type SavedFilter,
  describeCriteria,
} from "../filter";
import { t } from "../i18n";
import type { MapNode } from "../model/types";
import { markerTagIndex } from "../outline";
import { PRIORITY_LEVELS, priorityHasName, priorityLabel } from "../priority";

// Read-only Power Filter: a free-text box plus toggle chips for every marker/tag in the map.
// Matching topics (and the paths to them) stay lit on the canvas; everything else dims. Nothing
// is deleted — closing the panel (or Clear) restores the full map.
export function FilterPanel({
  root,
  floatingTopics,
  text,
  markers,
  tags,
  due,
  priority,
  completion,
  relDir,
  relType,
  matchCount,
  savedFilters,
  onText,
  onToggleMarker,
  onToggleTag,
  onDue,
  onPriority,
  onCompletion,
  onRelDir,
  onRelType,
  hide = false,
  onHide,
  onExtract,
  onClear,
  onSaveFilter,
  onApplyFilter,
  onDeleteFilter,
}: {
  root: MapNode;
  floatingTopics?: MapNode[];
  text: string;
  markers: string[];
  tags: string[];
  due: DueMode;
  priority: number;
  completion: CompletionMode;
  relDir: RelDir | "";
  relType: string;
  matchCount: number;
  savedFilters: SavedFilter[];
  onText: (value: string) => void;
  onToggleMarker: (marker: string) => void;
  onToggleTag: (tag: string) => void;
  onDue: (mode: DueMode) => void;
  onPriority: (priority: number) => void;
  onCompletion: (mode: CompletionMode) => void;
  onRelDir: (dir: RelDir | "") => void;
  onRelType: (type: string) => void;
  /** "Hide non-matches" mode (vs the default fade). */
  hide?: boolean;
  onHide?: (on: boolean) => void;
  /** Extract the current matches (+ their ancestors) into a new library map. */
  onExtract?: () => void;
  onClear: () => void;
  onSaveFilter: (name: string) => void;
  onApplyFilter: (criteria: FilterCriteria) => void;
  onDeleteFilter: (id: string) => void;
}) {
  const { markers: markerEntries, tags: tagEntries } = markerTagIndex(root, floatingTopics);
  const active =
    text.trim().length > 0 ||
    markers.length > 0 ||
    tags.length > 0 ||
    due !== "" ||
    priority > 0 ||
    completion !== "" ||
    relDir !== "";
  const [saveName, setSaveName] = useState("");
  const chip = (key: string, selected: boolean, onClick: () => void) => (
    <Chip key={key} selected={selected} onClick={onClick}>
      {key}
    </Chip>
  );
  return (
    <Panel>
      <div style={panelTitle}>🎚 {t("app.powerFilter")}</div>
      <div style={{ overflowY: "auto", padding: "0 0 8px" }}>
        <Input
          value={text}
          onChange={(e) => onText(e.target.value)}
          placeholder={t("panel.filterByTextPlaceholder")}
          aria-label={t("panel.filterByText")}
          style={{ width: "auto", margin: "4px 10px" }}
        />
        <PanelSection>{t("panel.dueDate")}</PanelSection>
        <Select
          value={due}
          onChange={(e) => onDue(e.target.value as DueMode)}
          aria-label={t("panel.filterByDue")}
          style={{ width: "auto", margin: "0 10px 4px" }}
        >
          <option value="">{t("panel.any")}</option>
          <option value="dated">{t("panel.hasADate")}</option>
          <option value="overdue">{t("panel.overdue")}</option>
          <option value="soon">{t("panel.due7Days")}</option>
        </Select>
        <PanelSection>{t("common.priority")}</PanelSection>
        <Select
          value={priority}
          onChange={(e) => onPriority(Number(e.target.value))}
          aria-label={t("panel.filterByPriority")}
          style={{ width: "auto", margin: "0 10px 4px" }}
        >
          <option value={0}>{t("panel.any")}</option>
          {PRIORITY_LEVELS.map((p) => (
            <option key={p} value={p}>
              {priorityHasName(p)
                ? t("panel.priorityNumbered", { n: p, label: priorityLabel(p) })
                : String(p)}
            </option>
          ))}
        </Select>
        <PanelSection>{t("panel.completion")}</PanelSection>
        <Select
          value={completion}
          onChange={(e) => onCompletion(e.target.value as CompletionMode)}
          aria-label={t("panel.filterByCompletion")}
          style={{ width: "auto", margin: "0 10px 4px" }}
        >
          <option value="">{t("panel.any")}</option>
          <option value="complete">{t("panel.done")}</option>
          <option value="in-progress">{t("panel.inProgress")}</option>
          <option value="incomplete">{t("panel.notDone")}</option>
        </Select>
        <PanelSection>{t("panel.hasRelationship")}</PanelSection>
        <div style={{ display: "flex", gap: 4, padding: "0 10px 4px" }}>
          <Select
            value={relDir}
            onChange={(e) => onRelDir(e.target.value as RelDir | "")}
            aria-label={t("panel.filterByRelationship")}
            style={{ width: "auto", flex: 1, minWidth: 0 }}
          >
            <option value="">{t("panel.anyOff")}</option>
            <option value="out">{t("panel.outgoing")}</option>
            <option value="in">{t("panel.incoming")}</option>
            <option value="either">{t("panel.either")}</option>
          </Select>
          <Select
            value={relType}
            onChange={(e) => onRelType(e.target.value)}
            aria-label={t("panel.filterByRelationshipType")}
            disabled={relDir === ""}
            style={{ width: "auto", flex: 1, minWidth: 0 }}
          >
            <option value="">{t("panel.anyType")}</option>
            <option value="relates-to">{t("panel.relates")}</option>
            <option value="depends-on">{t("panel.depends")}</option>
            <option value="causes">{t("panel.causes")}</option>
            <option value="supports">{t("panel.supports")}</option>
            <option value="blocks">{t("panel.blocks")}</option>
          </Select>
        </div>
        {markerEntries.length > 0 ? (
          <>
            <PanelSection>{t("common.markers")}</PanelSection>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, padding: "0 10px" }}>
              {markerEntries.map((e) =>
                chip(e.key, markers.includes(e.key), () => onToggleMarker(e.key)),
              )}
            </div>
          </>
        ) : null}
        {tagEntries.length > 0 ? (
          <>
            <PanelSection>{t("common.tags")}</PanelSection>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, padding: "0 10px" }}>
              {tagEntries.map((e) => chip(e.key, tags.includes(e.key), () => onToggleTag(e.key)))}
            </div>
          </>
        ) : null}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 6,
            padding: "10px 10px 2px",
            fontSize: fontSize.sm,
            color: colors.muted,
          }}
        >
          <span>
            {active ? `${matchCount} match${matchCount === 1 ? "" : "es"}` : t("panel.showingAll")}
          </span>
          {active ? (
            <Button onClick={onClear} style={{ padding: "2px 8px" }}>
              {t("common.clear")}
            </Button>
          ) : null}
        </div>
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "2px 10px",
            fontSize: fontSize.sm,
            color: colors.text,
            cursor: "pointer",
          }}
        >
          <input type="checkbox" checked={hide} onChange={(e) => onHide?.(e.target.checked)} />
          {t("panel.hideNonMatches")}
        </label>
        {active && onExtract ? (
          <div style={{ padding: "2px 10px 4px" }}>
            <Button onClick={onExtract} style={{ padding: "2px 8px", fontSize: fontSize.sm }}>
              {t("panel.extractMatchesTo")}
            </Button>
          </div>
        ) : null}
        <div style={{ padding: "6px 10px", fontSize: fontSize.xs, color: colors.faint }}>
          {hide ? t("panel.readOnlyHidden") : t("panel.readOnlyDimmed")}
        </div>

        <PanelSection>{t("panel.savedFilters")}</PanelSection>
        {savedFilters.length === 0 ? (
          <div style={{ padding: "0 10px 4px", fontSize: fontSize.sm, color: colors.faint }}>
            {t("panel.saveAFilter")}
          </div>
        ) : (
          savedFilters.map((f) => (
            <div
              key={f.id}
              style={{ display: "flex", alignItems: "center", gap: 4, padding: "1px 10px" }}
            >
              <button
                type="button"
                onClick={() => onApplyFilter(f.criteria)}
                title={describeCriteria(f.criteria)}
                style={{
                  flex: 1,
                  textAlign: "left",
                  border: "none",
                  background: "transparent",
                  cursor: "pointer",
                  fontSize: fontSize.md,
                  color: colors.text,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  padding: "2px 0",
                }}
              >
                {f.name}
              </button>
              <button
                type="button"
                onClick={() => onDeleteFilter(f.id)}
                title={t("panel.deleteNamed", { name: f.name })}
                aria-label={t("panel.deleteNamed", { name: f.name })}
                style={{
                  border: "none",
                  background: "transparent",
                  cursor: "pointer",
                  color: colors.faint,
                  fontSize: fontSize.sm,
                }}
              >
                ✕
              </button>
            </div>
          ))
        )}
        {active ? (
          <div style={{ display: "flex", gap: 4, padding: "4px 10px 8px" }}>
            <Input
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && saveName.trim()) {
                  onSaveFilter(saveName.trim());
                  setSaveName("");
                }
              }}
              placeholder={t("panel.nameFilterPlaceholder")}
              aria-label={t("panel.saveFilterName")}
              style={{ width: "auto", flex: 1, minWidth: 0 }}
            />
            <Button
              disabled={!saveName.trim()}
              onClick={() => {
                onSaveFilter(saveName.trim());
                setSaveName("");
              }}
              style={{ padding: "2px 8px", fontSize: fontSize.sm }}
            >
              {t("common.save")}
            </Button>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}
