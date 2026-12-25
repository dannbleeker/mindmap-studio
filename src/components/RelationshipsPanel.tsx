import { type CSSProperties, useMemo } from "react";
import { panelTitle } from "../Panels";
import { Panel } from "../design/primitives";
import { colors, fontSize, radius } from "../design/tokens";
import { t } from "../i18n";
import type { MindMapDoc } from "../model/types";
import { type MapLink, mapLinks } from "../outline";

// The map-wide link layer as a dockable index: every relationship arrow + in-map topic hyperlink,
// each end click-to-jump. The map-level complement to the inspector's per-node "Linked from / Links to".
export function RelationshipsPanel({
  doc,
  onPick,
}: {
  doc: MindMapDoc;
  onPick: (id: string) => void;
}) {
  const links: MapLink[] = useMemo(() => mapLinks(doc), [doc]);
  const linkBtn: CSSProperties = {
    border: "none",
    background: "transparent",
    cursor: "pointer",
    color: colors.text,
    fontSize: fontSize.sm,
    padding: "1px 2px",
    borderRadius: radius.sm,
    maxWidth: 140,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  };
  return (
    <Panel>
      <div style={panelTitle}>🔗 {t("app.relationships")}</div>
      {links.length === 0 ? (
        <div style={{ padding: "8px 12px", color: colors.muted, fontSize: fontSize.sm }}>
          {t("panel.noRelationshipsOr")}
        </div>
      ) : (
        <div style={{ overflowY: "auto", padding: "0 0 8px" }}>
          {links.map((l, i) => (
            <div
              key={`${l.kind}:${l.fromId}:${l.toId}:${i}`}
              style={{
                display: "flex",
                alignItems: "baseline",
                gap: 4,
                padding: "2px 10px",
                fontSize: fontSize.sm,
              }}
            >
              <span
                style={{ color: colors.muted }}
                title={l.kind === "relationship" ? t("panel.relationship") : t("panel.topicLink")}
              >
                {l.kind === "relationship" ? "↬" : "↪"}
              </span>
              <button
                type="button"
                title={l.fromTopic}
                onClick={() => onPick(l.fromId)}
                style={linkBtn}
              >
                {l.fromTopic || t("common.untitled")}
              </button>
              <span style={{ color: colors.muted }}>→</span>
              <button
                type="button"
                title={l.toTopic}
                onClick={() => onPick(l.toId)}
                style={linkBtn}
              >
                {l.toTopic || t("common.untitled")}
              </button>
              {l.label ? (
                <span
                  title={l.label}
                  style={{
                    color: colors.muted,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    flex: "1 1 0", // it gets what the topics leave
                    minWidth: 0,
                  }}
                >
                  · {l.label}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
