import { panelTitle } from "../Panels";
import { Panel, PanelSection } from "../design/primitives";
import { colors, fontSize, fontWeight } from "../design/tokens";
import { t } from "../i18n";
import type { MindMapDoc } from "../model/types";
import { mapStats } from "../stats";

// Map statistics: a read-only at-a-glance summary of the whole map (topics, depth, task health,
// content tallies). Numbers come from the pure mapStats() so they're unit-tested independently.
export function StatsPanel({ doc }: { doc: MindMapDoc }) {
  const s = mapStats(doc);
  const pct = Math.round(s.completion * 100);
  const row = (label: string, value: string | number, accent?: string) => (
    <div
      key={label}
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "baseline",
        gap: 8,
        padding: "3px 12px",
        fontSize: fontSize.md,
      }}
    >
      <span style={{ color: colors.muted }}>{label}</span>
      <span style={{ fontWeight: fontWeight.semibold, color: accent ?? colors.text }}>{value}</span>
    </div>
  );
  return (
    <Panel>
      <div style={panelTitle}>📊 {t("app.mapStatistics")}</div>
      <div style={{ overflowY: "auto", padding: "0 0 8px" }}>
        <PanelSection>{t("toolbar.structure")}</PanelSection>
        {row("Topics", s.topics)}
        {row("Leaves", s.leaves)}
        {row(t("panel.maxDepth"), s.maxDepth)}
        {s.floating > 0 ? row(t("panel.floatingTopics"), s.floating) : null}
        <PanelSection>{t("panel.tasks")}</PanelSection>
        {row("Tasks", s.tasks)}
        {row("Completed", `${s.completed} / ${s.tasks} (${pct}%)`)}
        {row("Overdue", s.overdue, s.overdue > 0 ? colors.danger : undefined)}
        <PanelSection>{t("panel.content")}</PanelSection>
        {row("Words", s.words)}
        {row(t("panel.readingTime"), s.readingMinutes <= 1 ? "~1 min" : `~${s.readingMinutes} min`)}
        {row("Notes", s.notes)}
        {row("Attachments", s.attachments)}
        {row(t("panel.distinctTags"), s.tags)}
        {row(t("panel.distinctMarkers"), s.markers)}
        {row("Relationships", s.links)}
        {row("Boundaries", s.boundaries)}
      </div>
    </Panel>
  );
}
