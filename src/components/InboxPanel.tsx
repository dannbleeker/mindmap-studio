import { useState } from "react";
import { panelTitle } from "../Panels";
import { Button, Input, Panel } from "../design/primitives";
import { colors, fontSize } from "../design/tokens";
import { t } from "../i18n";

// Quick-capture inbox: a map-independent "Unfiled" bucket. Jot a thought (Enter to capture), then
// file it onto the current map as a floating topic — or discard it. Captures survive across maps and
// reloads (persisted in IndexedDB via useInbox). The list is newest-first.
export function InboxPanel({
  items,
  onCapture,
  onFile,
  onDiscard,
  canFile,
}: {
  items: readonly { id: string; text: string; ts: number }[];
  /** Capture a new snippet (already trimmed by the hook; blank is ignored). */
  onCapture: (text: string) => void;
  /** File a snippet onto the current map (adds it as a floating topic, then removes it here). */
  onFile: (id: string, text: string) => void;
  /** Drop a snippet without filing it. */
  onDiscard: (id: string) => void;
  /** Whether a map is open to file onto (the "→ map" button is disabled otherwise). */
  canFile: boolean;
}) {
  const [draft, setDraft] = useState("");
  const capture = () => {
    if (!draft.trim()) return;
    onCapture(draft);
    setDraft("");
  };
  return (
    <Panel>
      <div style={panelTitle}>📥 {t("app.inbox")}</div>
      <div style={{ padding: "0 10px 6px", display: "flex", gap: 6 }}>
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              capture();
            }
          }}
          placeholder={t("panel.inboxPlaceholder")}
          aria-label={t("panel.captureToInbox")}
          style={{ width: "auto", flex: 1, minWidth: 0 }}
        />
        <Button onClick={capture} disabled={!draft.trim()} style={{ padding: "2px 8px" }}>
          {t("common.add")}
        </Button>
      </div>
      <div style={{ overflowY: "auto", padding: "0 0 8px" }}>
        {items.length === 0 ? (
          <div style={{ padding: "4px 10px", fontSize: fontSize.md, color: colors.faint }}>
            {t("panel.inboxEmpty")}
          </div>
        ) : (
          items.map((it) => (
            <div
              key={it.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "3px 10px",
              }}
            >
              <span
                title={it.text}
                style={{
                  flex: 1,
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  fontSize: fontSize.md,
                }}
              >
                {it.text}
              </span>
              <Button
                onClick={() => onFile(it.id, it.text)}
                disabled={!canFile}
                title={canFile ? t("panel.fileOntoThe") : t("panel.openAMap")}
                aria-label={t("panel.fileOntoMap", { text: it.text })}
                style={{ padding: "2px 6px", fontSize: fontSize.sm }}
              >
                {t("panel.toMap")}
              </Button>
              <Button
                onClick={() => onDiscard(it.id)}
                title={t("panel.discard")}
                aria-label={t("panel.discardNamed", { text: it.text })}
                style={{ padding: "2px 6px", fontSize: fontSize.sm }}
              >
                ×
              </Button>
            </div>
          ))
        )}
      </div>
    </Panel>
  );
}
