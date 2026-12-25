import { panelTitle } from "../Panels";
import { Button, Panel } from "../design/primitives";
import { colors, fontSize } from "../design/tokens";
import { t } from "../i18n";
import { MAX_VERSIONS, type VersionMeta } from "../store/mapStore";
import { timeAgo } from "../ui";

// Per-map version history: a list of past snapshots (newest first) with a one-click restore, plus
// an on-demand "Save version now". Snapshots are captured automatically while editing (throttled)
// and on demand; restoring loads a snapshot back in place (the current state is checkpointed first).
export function HistoryPanel({
  versions,
  onSaveNow,
  onPlay,
  onRestore,
  onClose,
}: {
  versions: VersionMeta[];
  onSaveNow: () => void;
  onPlay: () => void;
  onRestore: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <Panel>
      <div
        style={{
          ...panelTitle,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <span>🕔 {t("app.history")}</span>
        <Button onClick={onClose} style={{ padding: "2px 8px", fontSize: fontSize.sm }}>
          {t("common.close")}
        </Button>
      </div>
      <Button
        onClick={onSaveNow}
        style={{ margin: "0 10px 6px", padding: "4px 8px", fontSize: fontSize.sm }}
      >
        {t("panel.saveVersionNow")}
      </Button>
      <Button
        onClick={onPlay}
        disabled={versions.length < 2}
        title={versions.length < 2 ? t("panel.saveAtLeast") : t("panel.playTheMap")}
        style={{ margin: "0 10px 8px", padding: "4px 8px", fontSize: fontSize.sm }}
      >
        {t("panel.playTimeline")}
      </Button>
      {/* Be honest that auto-history is finite + throttled, so a user doesn't expect to roll back to
          an arbitrary point on a busy map (snapshots coalesce to ~3 min; the last MAX_VERSIONS kept). */}
      <div style={{ padding: "0 10px 8px", fontSize: fontSize.xs, color: colors.faint }}>
        {t("panel.autoSaveNote", { n: MAX_VERSIONS })}
      </div>
      <div style={{ overflowY: "auto", padding: "0 0 8px" }}>
        {versions.length === 0 ? (
          <div style={{ padding: "4px 10px", fontSize: fontSize.md, color: colors.faint }}>
            {t("panel.noSavedVersions")}
          </div>
        ) : (
          versions.map((v) => (
            <div
              key={v.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 6,
                padding: "3px 10px",
              }}
            >
              <span
                style={{
                  fontSize: fontSize.md,
                  color: colors.text,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
                title={new Date(v.ts).toLocaleString()}
              >
                {timeAgo(v.ts)}{" "}
                <span style={{ color: colors.faint }}>
                  · {t("count.topics", { n: v.nodeCount })}
                </span>
              </span>
              <Button
                onClick={() => onRestore(v.id)}
                style={{ padding: "1px 8px", fontSize: fontSize.sm }}
              >
                {t("common.restore")}
              </Button>
            </div>
          ))
        )}
      </div>
    </Panel>
  );
}
