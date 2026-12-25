import { listRow, panelTitle } from "../Panels";
import { type AgendaItem, agendaBuckets, agendaIsEmpty } from "../agenda";
import { Panel, PanelSection } from "../design/primitives";
import { colors, fontSize } from "../design/tokens";
import { t } from "../i18n";
import type { MindMapDoc } from "../model/types";
import { formatDateShort } from "../taskDate";

// Read-only agenda: every dated, unfinished task bucketed into overdue / today / this week (#9).
// Click a row to jump to that topic. Buckets come from the pure agendaBuckets() so they're unit-
// tested independently; `today` is injected so the panel renders deterministically in tests.
export function AgendaPanel({
  doc,
  today,
  onPick,
}: {
  doc: MindMapDoc;
  /** Injected ISO "YYYY-MM-DD" (the app passes todayISO()) so the buckets stay deterministic. */
  today: string;
  onPick: (id: string) => void;
}) {
  const buckets = agendaBuckets(doc, today);
  const group = (label: string, items: AgendaItem[], accent?: string) => {
    if (items.length === 0) return null;
    return (
      <div key={label}>
        <PanelSection>
          {label} ({items.length})
        </PanelSection>
        {items.map((it) => (
          <button
            key={it.id}
            type="button"
            onClick={() => onPick(it.id)}
            title={t("panel.dueOn", { topic: it.topic || t("common.untitled"), due: it.due })}
            style={{
              ...listRow,
              display: "flex",
              gap: 8,
              alignItems: "baseline",
              padding: "2px 10px",
            }}
          >
            <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>
              {it.topic || t("common.untitled")}
            </span>
            <span style={{ flexShrink: 0, fontSize: fontSize.sm, color: accent ?? colors.faint }}>
              {formatDateShort(it.due)}
            </span>
          </button>
        ))}
      </div>
    );
  };
  return (
    <Panel>
      <div style={panelTitle}>🗓 {t("app.agenda")}</div>
      <div style={{ overflowY: "auto", padding: "0 0 8px" }}>
        {agendaIsEmpty(buckets) ? (
          <div style={{ padding: "4px 10px", fontSize: fontSize.md, color: colors.faint }}>
            {t("panel.noOverdueOr")}
          </div>
        ) : null}
        {group("Overdue", buckets.overdue, colors.danger)}
        {group("Today", buckets.today, colors.text)}
        {group(t("panel.thisWeek"), buckets.thisWeek)}
        {group("Later", buckets.later)}
      </div>
    </Panel>
  );
}
