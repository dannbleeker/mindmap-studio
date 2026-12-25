import { type CSSProperties, useState } from "react";
import { panelTitle } from "../Panels";
import { Button, Input, Panel, PanelSection, Select } from "../design/primitives";
import { colors, fontSize, radius } from "../design/tokens";
import type { NamedStyle } from "../hooks/useNamedStyles";
import { t } from "../i18n";
import type { ConditionalRule, NodeStyle, RuleCondition, RuleConditionKind } from "../model/types";
import { PRIORITY_LEVELS, priorityHasName, priorityLabel } from "../priority";
import { describeRule, describeRuleActions } from "../rules";

// Conditional formatting + a styles organizer. Map-wide rules style topics by tag/marker/completion
// (view-only; matching in src/rules.ts, applied in projection); named styles capture a node's look
// to reuse across nodes + maps. Both live in this one left-rail panel.
export function StylesPanel({
  rules,
  markers,
  tags = [],
  namedStyles,
  onAddRule,
  onDeleteRule,
  onSaveStyle,
  onApplyStyle,
  onDeleteStyle,
}: {
  rules: ConditionalRule[];
  markers: readonly string[];
  /** The tags in use: a rule finds the one that is typed in other capitals. */
  tags?: readonly string[];
  namedStyles: NamedStyle[];
  /** False when it was refused (view-only mode). */
  onAddRule: (rule: ConditionalRule) => boolean;
  onDeleteRule: (id: string) => void;
  /** False when there was nothing to save. */
  onSaveStyle: (name: string) => boolean;
  onApplyStyle: (style: NodeStyle) => void;
  onDeleteStyle: (id: string) => void;
}) {
  const [styleName, setStyleName] = useState("");
  const saveStyle = () => {
    if (!styleName.trim()) return;
    if (onSaveStyle(styleName.trim())) setStyleName("");
  };
  const sameTag = (typed: string) =>
    tags.includes(typed)
      ? typed
      : (tags.find((x) => x.toLowerCase() === typed.toLowerCase()) ?? typed);
  const [kind, setKind] = useState<RuleConditionKind>("tag");
  const [value, setValue] = useState("");
  const [negate, setNegate] = useState(false);
  // Extra AND-ed clauses (each independently negatable); "+ AND condition" appends a blank row. Each
  // carries a client-only `_key` (stripped before onAddRule) so React keys survive reordering/removal
  // without relying on the array index.
  const [also, setAlso] = useState<(RuleCondition & { _key: string })[]>([]);
  const [fill, setFill] = useState("");
  const [border, setBorder] = useState("");
  // Actions (in addition to a style): a marker to auto-apply + a branch colour for the subtree.
  const [actionIcon, setActionIcon] = useState("");
  const [actionColor, setActionColor] = useState("");
  // tag / marker / priority / textContains carry a value; completed / overdue / dueSoon / hasAttachment don't.
  const conditionNeedsValue = (k: RuleConditionKind) =>
    k === "tag" || k === "marker" || k === "priority" || k === "textContains";
  // relationshipType's value is optional: blank means any relationship.
  const conditionValue = (k: RuleConditionKind, v: string | undefined) =>
    k === "tag"
      ? sameTag(v?.trim() ?? "")
      : conditionNeedsValue(k) || k === "relationshipType"
        ? v?.trim() || undefined
        : undefined;
  const needsValue = conditionNeedsValue(kind);
  const add = () => {
    if (needsValue && !value.trim()) return;
    if (also.some((c) => conditionNeedsValue(c.kind) && !c.value?.trim())) return;
    // A rule needs at least one effect — a style swatch OR an action (marker / branch colour).
    if (!fill && !border && !actionIcon && !actionColor) return;
    const style: NodeStyle = {};
    if (fill) style.background = fill;
    if (border) style.border = `2px solid ${border}`;
    const added = onAddRule({
      id: crypto.randomUUID(),
      kind,
      value: conditionValue(kind, value),
      negate: negate || undefined,
      also: also.length
        ? also.map((c) => ({
            kind: c.kind,
            value: conditionValue(c.kind, c.value),
            negate: c.negate || undefined,
          }))
        : undefined,
      style,
      icons: actionIcon ? [actionIcon] : undefined,
      branchColor: actionColor || undefined,
    });
    if (!added) return;
    setValue("");
    setNegate(false);
    setAlso([]);
    setFill("");
    setBorder("");
    setActionIcon("");
    setActionColor("");
  };
  const updateAlso = (i: number, patch: Partial<RuleCondition>) =>
    setAlso((rows) => rows.map((r, ri) => (ri === i ? { ...r, ...patch } : r)));
  // One condition's kind-dependent value input, reused for the primary condition and every AND row.
  const conditionValueField = (
    k: RuleConditionKind,
    v: string,
    onChange: (v: string) => void,
    label: string,
  ) => {
    if (k === "tag")
      return (
        <Input
          value={v}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t("panel.tagName")}
          aria-label={label}
          style={{ width: "auto", margin: "0 10px 4px" }}
        />
      );
    if (k === "marker")
      return (
        <Select
          value={v}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
          style={{ width: "auto", margin: "0 10px 4px" }}
        >
          <option value="">{t("panel.pickAMarker")}</option>
          {markers.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </Select>
      );
    if (k === "priority")
      return (
        <Select
          value={v}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
          style={{ width: "auto", margin: "0 10px 4px" }}
        >
          <option value="">{t("panel.pickAPriority")}</option>
          {PRIORITY_LEVELS.map((p) => (
            <option key={p} value={p}>
              {priorityHasName(p)
                ? t("panel.priorityNumberedUp", { n: p, label: priorityLabel(p) })
                : t("panel.priorityAndUp", { n: p })}
            </option>
          ))}
        </Select>
      );
    if (k === "textContains")
      return (
        <Input
          value={v}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t("panel.topicContains")}
          aria-label={label}
          style={{ width: "auto", margin: "0 10px 4px" }}
        />
      );
    if (k === "relationshipType")
      return (
        <Select
          value={v}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
          style={{ width: "auto", margin: "0 10px 4px" }}
        >
          <option value="">{t("panel.anyRelationship")}</option>
          <option value="relates-to">{t("panel.relates")}</option>
          <option value="depends-on">{t("panel.depends")}</option>
          <option value="causes">{t("panel.causes")}</option>
          <option value="supports">{t("panel.supports")}</option>
          <option value="blocks">{t("panel.blocks")}</option>
        </Select>
      );
    return null; // completed / overdue / dueSoon / hasAttachment need no value
  };
  const conditionKindOptions = (
    <>
      <option value="tag">{t("panel.conditionHasTag")}</option>
      <option value="marker">{t("panel.conditionHasMarker")}</option>
      <option value="completed">{t("panel.conditionIsCompleted")}</option>
      <option value="overdue">{t("panel.conditionIsOverdue")}</option>
      <option value="dueSoon">{t("panel.conditionIsDueSoon")}</option>
      <option value="priority">{t("panel.conditionPriorityLte")}</option>
      <option value="textContains">{t("panel.conditionTextContains")}</option>
      <option value="hasAttachment">{t("panel.conditionHasAttachment")}</option>
      <option value="relationshipType">{t("panel.conditionHasRelationship")}</option>
    </>
  );
  const swatchRow = (
    swatches: readonly string[],
    selected: string,
    onPick: (c: string) => void,
    label: string,
  ) => (
    <div style={{ display: "flex", alignItems: "center", gap: 3, padding: "0 10px 4px" }}>
      <span style={{ fontSize: fontSize.sm, color: colors.muted, width: 44 }}>{label}</span>
      {swatches.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onPick(selected === c ? "" : c)}
          title={c}
          aria-label={`${label} ${c}`}
          aria-pressed={selected === c}
          style={{
            forcedColorAdjust: "none",
            width: 18,
            height: 18,
            borderRadius: radius.xs,
            border:
              selected === c ? `2px solid ${colors.text}` : `1px solid ${colors.controlBorder}`,
            background: c,
            cursor: "pointer",
            padding: 0,
          }}
        />
      ))}
    </div>
  );
  // The small colour preview shown beside each rule / named style (the fill+border chip).
  const previewSwatch = (style: NodeStyle): CSSProperties => ({
    forcedColorAdjust: "none",
    width: 16,
    height: 16,
    borderRadius: radius.xs,
    flexShrink: 0,
    background: style.background ?? colors.white,
    border: style.border ?? `1px solid ${colors.controlBorder}`,
  });
  return (
    <Panel>
      <div style={panelTitle}>🎨 {t("app.styles")}</div>
      <div style={{ overflowY: "auto", padding: "0 0 8px" }}>
        <PanelSection>{t("panel.conditionalFormatting")}</PanelSection>
        <div style={{ padding: "0 10px 4px", fontSize: fontSize.sm, color: colors.faint }}>
          {t("panel.conditionalStylesHelp")}
        </div>
        {rules.map((r) => (
          <div
            key={r.id}
            style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 10px" }}
          >
            <span style={previewSwatch(r.style)} />
            <span
              style={{
                flex: 1,
                minWidth: 0,
                overflowWrap: "anywhere",
                fontSize: fontSize.sm,
                color: colors.text,
              }}
            >
              {describeRule(r)}
              {describeRuleActions(r)}
            </span>
            <Button
              onClick={() => onDeleteRule(r.id)}
              title={t("panel.removeRule")}
              aria-label={t("panel.removeRule")}
              style={{ padding: "0 6px", fontSize: fontSize.sm }}
            >
              ✕
            </Button>
          </div>
        ))}
        <div
          style={{ borderTop: `1px solid ${colors.border}`, margin: "6px 10px", paddingTop: 6 }}
        />
        <div style={{ display: "flex", gap: 4, padding: "0 10px 4px", alignItems: "center" }}>
          <span style={{ fontSize: fontSize.sm, color: colors.muted, width: 44 }}>
            {t("panel.when")}
          </span>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 3,
              fontSize: fontSize.sm,
              color: colors.muted,
            }}
            title={t("panel.invertThisCondition")}
          >
            <input type="checkbox" checked={negate} onChange={(e) => setNegate(e.target.checked)} />
            {t("panel.not")}
          </label>
          <Select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as RuleConditionKind);
              setValue(""); // it was picked for the other kind
            }}
            aria-label={t("panel.ruleCondition")}
            style={{ width: "auto", flex: 1, minWidth: 0 }}
          >
            {conditionKindOptions}
          </Select>
        </div>
        {conditionValueField(kind, value, setValue, t("panel.ruleValue"))}
        {also.map((c, i) => (
          <div key={c._key}>
            <div style={{ display: "flex", gap: 4, padding: "0 10px 4px", alignItems: "center" }}>
              <span style={{ fontSize: fontSize.sm, color: colors.muted, width: 44 }}>
                {t("panel.and")}
              </span>
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 3,
                  fontSize: fontSize.sm,
                  color: colors.muted,
                }}
                title={t("panel.invertThisCondition")}
              >
                <input
                  type="checkbox"
                  checked={!!c.negate}
                  onChange={(e) => updateAlso(i, { negate: e.target.checked })}
                />
                {t("panel.not")}
              </label>
              <Select
                value={c.kind}
                onChange={(e) =>
                  updateAlso(i, { kind: e.target.value as RuleConditionKind, value: "" })
                }
                aria-label={t("panel.andCondition")}
                style={{ width: "auto", flex: 1, minWidth: 0 }}
              >
                {conditionKindOptions}
              </Select>
              <Button
                onClick={() => setAlso((rows) => rows.filter((_, ri) => ri !== i))}
                title={t("panel.removeThisAnd")}
                aria-label={t("panel.removeThisAnd")}
                style={{ padding: "0 6px", fontSize: fontSize.sm }}
              >
                ✕
              </Button>
            </div>
            {conditionValueField(
              c.kind,
              c.value ?? "",
              (v) => updateAlso(i, { value: v }),
              t("panel.andConditionValue"),
            )}
          </div>
        ))}
        <Button
          onClick={() =>
            setAlso((rows) => [...rows, { kind: "tag", value: "", _key: crypto.randomUUID() }])
          }
          style={{ margin: "0 10px 4px", fontSize: fontSize.sm }}
        >
          {t("panel.addAndCondition")}
        </Button>
        {swatchRow(colors.fillSwatches, fill, setFill, "Fill")}
        {swatchRow(colors.borderSwatches, border, setBorder, "Border")}
        <div style={{ display: "flex", gap: 4, padding: "2px 10px 4px", alignItems: "center" }}>
          <span style={{ fontSize: fontSize.sm, color: colors.muted, width: 44 }}>
            {t("panel.marker")}
          </span>
          <Select
            value={actionIcon}
            onChange={(e) => setActionIcon(e.target.value)}
            aria-label={t("panel.ruleActionMarker")}
            style={{ width: "auto", flex: 1, minWidth: 0 }}
          >
            <option value="">{t("panel.noMarker")}</option>
            {markers.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>
        </div>
        {swatchRow(colors.borderSwatches, actionColor, setActionColor, "Branch")}
        <Button onClick={add} style={{ margin: "4px 10px", fontSize: fontSize.sm }}>
          {t("panel.addRule")}
        </Button>

        <PanelSection>{t("panel.namedStyles")}</PanelSection>
        <div style={{ padding: "0 10px 4px", fontSize: fontSize.sm, color: colors.faint }}>
          {t("panel.namedStylesExplain")}
        </div>
        {namedStyles.map((s) => (
          <div
            key={s.id}
            style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 10px" }}
          >
            <span style={previewSwatch(s.style)} />
            <button
              type="button"
              onClick={() => onApplyStyle(s.style)}
              title={t("panel.applyNamedToSelected", { name: s.name })}
              style={{
                flex: 1,
                textAlign: "left",
                border: "none",
                background: "transparent",
                cursor: "pointer",
                fontSize: fontSize.sm,
                color: colors.text,
              }}
            >
              {s.name}
            </button>
            <Button
              onClick={() => onDeleteStyle(s.id)}
              title={t("panel.removeNamedStyle")}
              aria-label={t("panel.removeNamedStyle")}
              style={{ padding: "0 6px", fontSize: fontSize.sm }}
            >
              ✕
            </Button>
          </div>
        ))}
        <div style={{ display: "flex", gap: 4, padding: "2px 10px" }}>
          <Input
            value={styleName}
            onChange={(e) => setStyleName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") saveStyle();
            }}
            placeholder={t("panel.nameThisStylePlaceholder")}
            aria-label={t("panel.nameThisStyle")}
            style={{ width: "auto", flex: 1, minWidth: 0 }}
          />
          <Button onClick={saveStyle} style={{ fontSize: fontSize.sm }}>
            {t("common.save")}
          </Button>
        </div>
      </div>
    </Panel>
  );
}
