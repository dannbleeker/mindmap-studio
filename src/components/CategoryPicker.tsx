import { type CSSProperties, type KeyboardEvent, type ReactNode, useState } from "react";
import { colors, fontSize, fontWeight, radius } from "../design/tokens";
import { t } from "../i18n";
import { MARKER_GROUPS, markerImage, markerName } from "../icons";
import { PRIORITY_COLOR, PRIORITY_LEVELS, priorityHasName, priorityLabel } from "../priority";

// The category pickers (#196): one row per single-select category — Priority, Status, Mood, Vote —
// with its choices laid out and a ✕ that clears it. Shared by the inspector's Details tab (one topic
// or many) and the node popover, so the two can't drift.
//
// Each row is a radio group: a topic holds at most one value per category (MARKER_GROUPS + the
// group-aware ops enforce it), and a radio group says so to sight and to screen readers alike. Arrow
// keys move focus within a row; Enter / Space picks, so browsing a row doesn't write an undo step per
// keypress. In a multi-selection a value on only some topics is shown dashed and the row says "Mixed".

/** Priority levels always shown; 4–9 sit behind "More" unless one of them is in use. */
const NAMED_PRIORITIES = PRIORITY_LEVELS.filter((p) => priorityHasName(p));
const MORE_PRIORITIES = PRIORITY_LEVELS.filter((p) => !priorityHasName(p));

/** The marker categories (everything but Priority, which has its own structured value). */
const MARKER_CATEGORIES = MARKER_GROUPS.filter((g) => g.id !== "priority");

export interface CategoryPickerProps {
  /** The current priority (one topic), or the shared one across a selection. */
  priority: number | undefined;
  /** Multi-selection whose topics differ in priority. */
  priorityMixed?: boolean;
  onPriority: (priority: number | undefined) => void;
  /** Markers on the topic (or on ALL selected topics). */
  active: readonly string[] | undefined;
  /** Multi-selection only: markers on SOME of the selected topics. */
  partial?: readonly string[];
  /** Set (or clear, with undefined) the marker of one category. */
  onMarker: (group: string, marker: string | undefined) => void;
  /** Tighter layout for the node popover. */
  compact?: boolean;
}

export function CategoryPicker({
  priority,
  priorityMixed,
  onPriority,
  active,
  partial,
  onMarker,
  compact,
}: CategoryPickerProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const showMore = moreOpen || (priority !== undefined && !priorityHasName(priority));
  const levels = showMore ? PRIORITY_LEVELS : NAMED_PRIORITIES;
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "auto 1fr",
        alignItems: "center",
        columnGap: 8,
        rowGap: compact ? 4 : 6,
        padding: compact ? 0 : "0 10px 6px",
      }}
    >
      <Row
        label={t("common.priority")}
        mixed={priorityMixed}
        canClear={priority !== undefined || !!priorityMixed}
        onClear={() => onPriority(undefined)}
        extra={
          MORE_PRIORITIES.length > 0 ? (
            <button
              type="button"
              className="nodrag nopan"
              aria-expanded={showMore}
              onClick={() => setMoreOpen((o) => !o)}
              disabled={priority !== undefined && !priorityHasName(priority)}
              style={{ ...chipStyle(false, false, compact), fontSize: fontSize.sm }}
            >
              {showMore ? t("panel.categoryFewer") : t("toolbar.trigger.more")}
            </button>
          ) : null
        }
      >
        {levels.map((p) => {
          const on = !priorityMixed && priority === p;
          const color = PRIORITY_COLOR[p];
          return (
            <Choice
              key={p}
              checked={on}
              label={t("panel.priorityNamed", { level: priorityLabel(p) })}
              onPick={() => onPriority(p)}
              className="mm-keep-color"
              style={{
                ...chipStyle(on, false, compact),
                fontSize: fontSize.sm,
                fontWeight: fontWeight.semibold,
                // Priority keeps its own semantic colour scale in every theme (mm-keep-color).
                background: on ? color : "var(--ed-card)",
                color: on ? "#fff" : "var(--ed-ink)", // the scale itself is too pale for text
                border: `1px solid ${color}`,
              }}
            >
              {priorityLabel(p)}
            </Choice>
          );
        })}
      </Row>
      {MARKER_CATEGORIES.map((g) => {
        const value = g.members.find((m) => active?.includes(m));
        const some = g.members.filter((m) => m !== value && partial?.includes(m));
        return (
          <Row
            key={g.id}
            label={g.name}
            mixed={some.length > 0}
            canClear={value !== undefined || some.length > 0}
            onClear={() => onMarker(g.id, undefined)}
          >
            {g.members.map((m) => {
              const on = m === value;
              const isSome = some.includes(m);
              const name = markerName(m) ?? m;
              const img = markerImage(m);
              return (
                <Choice
                  key={m}
                  checked={on}
                  label={
                    isSome
                      ? t("panel.categoryOnSome", { name })
                      : t("panel.categorySet", { name, category: g.name })
                  }
                  onPick={() => onMarker(g.id, m)}
                  style={{
                    ...chipStyle(on, isSome, compact),
                    fontSize: compact ? fontSize.lg : fontSize.xl,
                  }}
                >
                  {img ? (
                    <img src={img} alt="" width={16} height={16} style={{ display: "block" }} />
                  ) : (
                    <span aria-hidden="true">{m}</span>
                  )}
                </Choice>
              );
            })}
          </Row>
        );
      })}
    </div>
  );
}

/** One category: its label, a radio group of choices, and the ✕ that clears it. */
function Row({
  label,
  mixed,
  canClear,
  onClear,
  extra,
  children,
}: {
  label: string;
  mixed?: boolean;
  canClear: boolean;
  onClear: () => void;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <span style={{ fontSize: fontSize.sm, color: "var(--ed-muted)" }}>{label}</span>
      <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
        <div
          role="radiogroup"
          aria-label={label}
          onKeyDown={moveFocus}
          style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}
        >
          {children}
        </div>
        {extra}
        {mixed ? (
          <span style={{ fontSize: fontSize.sm, fontStyle: "italic", color: "var(--ed-muted)" }}>
            {t("panel.mixed")}
          </span>
        ) : null}
        <button
          type="button"
          className="nodrag nopan"
          onClick={onClear}
          disabled={!canClear}
          aria-label={t("panel.categoryClear", { category: label })}
          title={t("panel.categoryClear", { category: label })}
          style={{
            ...chipStyle(false, false, true),
            color: colors.muted,
            opacity: canClear ? 1 : 0.35,
            cursor: canClear ? "pointer" : "default",
          }}
        >
          ✕
        </button>
      </div>
    </>
  );
}

/** One radio choice: a chip button with role=radio, so it can carry a glyph or a coloured label. */
function Choice({
  checked,
  label,
  onPick,
  className,
  style,
  children,
}: {
  checked: boolean;
  label: string;
  onPick: () => void;
  className?: string;
  style: CSSProperties;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      // biome-ignore lint/a11y/useSemanticElements: a native radio input can't carry a glyph chip like this; role=radio on a button is the ARIA radio-group pattern.
      role="radio"
      aria-checked={checked}
      aria-label={label}
      title={label}
      data-checked={checked || undefined}
      className={`nodrag nopan${className ? ` ${className}` : ""}`}
      onClick={onPick}
      style={style}
    >
      {children}
    </button>
  );
}

/** Arrow keys move focus between the choices of one row (wrapping); Home / End jump to the ends. */
function moveFocus(e: KeyboardEvent<HTMLDivElement>) {
  const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
  if (!keys.includes(e.key)) return;
  const radios = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'));
  const i = radios.indexOf(document.activeElement as HTMLElement);
  if (radios.length === 0) return;
  e.preventDefault();
  const last = radios.length - 1;
  const next =
    e.key === "Home"
      ? 0
      : e.key === "End"
        ? last
        : e.key === "ArrowRight" || e.key === "ArrowDown"
          ? i >= last
            ? 0
            : i + 1
          : i <= 0
            ? last
            : i - 1;
  radios[next]?.focus();
}

function chipStyle(on: boolean, some: boolean, compact?: boolean): CSSProperties {
  return {
    border: `1px ${some ? "dashed" : "solid"} ${on || some ? "var(--ed-accent)" : "var(--ed-border)"}`,
    background: on ? "var(--ed-accent-tint)" : "var(--ed-card)",
    borderRadius: radius.md,
    cursor: "pointer",
    lineHeight: 1,
    padding: compact ? "2px 5px" : "3px 6px",
    opacity: some ? 0.6 : 1,
    minHeight: 24,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
  };
}
