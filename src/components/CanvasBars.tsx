import type { CSSProperties } from "react";
import { Button } from "../design/primitives";
import { colors, fontSize, fontWeight, radius } from "../design/tokens";
import { t } from "../i18n";
import { NoteView } from "./NoteView";

// The bars laid over the foot of the canvas while something plays: the version history, the guided walk.

/** The bottom overlay controls for version-history timeline playback (state lives in App). */
export function PlaybackBar({
  index,
  count,
  playing,
  label,
  onPlayPause,
  onStep,
  onSeek,
  onRestore,
  onExit,
}: {
  index: number;
  count: number;
  playing: boolean;
  label: string;
  onPlayPause: () => void;
  onStep: (delta: number) => void;
  onSeek: (index: number) => void;
  onRestore: () => void;
  onExit: () => void;
}) {
  const btn: CSSProperties = { padding: "2px 9px", fontSize: fontSize.md };
  return (
    <div
      role="toolbar"
      aria-label={t("panel.historyPlayback")}
      style={{
        position: "absolute",
        left: "50%",
        bottom: 16,
        transform: "translateX(-50%)",
        zIndex: 11,
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        width: "max-content",
        boxSizing: "border-box",
        alignItems: "center",
        gap: 8,
        padding: "8px 12px",
        background: "var(--ed-card, rgba(255,255,255,0.95))",
        border: `1px solid ${colors.playbackBorder}`,
        borderRadius: radius.xl,
        boxShadow: "var(--ed-shadow-pop, 0 6px 24px rgba(31,27,77,0.18))",
        maxWidth: "min(560px, calc(100% - 24px))",
      }}
    >
      <Button
        onClick={() => onStep(-1)}
        disabled={index <= 0}
        style={btn}
        title={t("panel.previousVersion")}
        aria-label={t("panel.previousVersion")}
      >
        ⏮
      </Button>
      <Button
        onClick={onPlayPause}
        style={btn}
        aria-label={playing ? t("panel.pause") : t("panel.play")}
      >
        {playing ? "⏸" : "▶"}
      </Button>
      <Button
        onClick={() => onStep(1)}
        disabled={index >= count - 1}
        style={btn}
        title={t("panel.nextVersion")}
        aria-label={t("panel.nextVersion")}
      >
        ⏭
      </Button>
      <input
        type="range"
        min={0}
        max={Math.max(0, count - 1)}
        value={index}
        onChange={(e) => onSeek(Number(e.target.value))}
        aria-label={t("panel.versionTimeline")}
        style={{ flex: 1, minWidth: 90, accentColor: colors.accentSlider }}
      />
      <span style={{ fontSize: fontSize.sm, color: colors.muted, whiteSpace: "nowrap" }}>
        {label}
      </span>
      <Button onClick={onRestore} style={btn} title={t("panel.restoreThisVersion")}>
        {t("panel.restoreThis")}
      </Button>
      <Button data-to-map onClick={onExit} style={btn} title={t("panel.exitPlaybackEsc")}>
        {t("common.exit")}
      </Button>
    </div>
  );
}

/** The guided-walk bar — step through topics one at a time with a spotlight + speaker notes (the
 *  presentation tour). State (current index, the ordered topic list) lives in App. */
export function WalkBar({
  index,
  total,
  topic,
  note,
  onOpenLink,
  onPrev,
  onNext,
  onExit,
  cinematic,
  onToggleCinematic,
}: {
  index: number;
  total: number;
  topic: string;
  note?: string;
  /** Follow a link in the note to a topic or map. */
  onOpenLink: (href: string) => void;
  onPrev: () => void;
  onNext: () => void;
  onExit: () => void;
  /** Cinematic framing on? (zoom to each branch vs centre the topic). */
  cinematic?: boolean;
  onToggleCinematic?: () => void;
}) {
  const btn: CSSProperties = { padding: "2px 9px", fontSize: fontSize.md };
  return (
    <div
      role="toolbar"
      aria-label={t("panel.guidedWalk")}
      style={{
        position: "absolute",
        left: "50%",
        bottom: 16,
        transform: "translateX(-50%)",
        zIndex: 11,
        display: "flex",
        flexDirection: "column",
        gap: 6,
        padding: "8px 12px",
        background: "var(--ed-card)",
        border: `1px solid ${colors.playbackBorder}`,
        borderRadius: radius.xl,
        boxShadow: "0 6px 24px rgba(31,27,77,0.18)",
        width: "max-content",
        boxSizing: "border-box",
        maxWidth: "min(620px, calc(100% - 24px))",
      }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <Button
          onClick={onPrev}
          disabled={index <= 0}
          style={btn}
          aria-label={t("panel.previousTopic")}
        >
          ◀
        </Button>
        <span
          style={{
            flex: 1,
            minWidth: 120,
            textAlign: "center",
            fontSize: fontSize.md,
            fontWeight: fontWeight.semibold,
            color: colors.text,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {topic || t("common.untitled")}
        </span>
        <Button
          onClick={onNext}
          disabled={index >= total - 1}
          style={btn}
          aria-label={t("panel.nextTopic")}
        >
          ▶
        </Button>
        <span style={{ fontSize: fontSize.sm, color: colors.muted, whiteSpace: "nowrap" }}>
          {index + 1} / {total}
        </span>
        {onToggleCinematic ? (
          <Button
            onClick={onToggleCinematic}
            aria-pressed={!!cinematic}
            style={{
              ...btn,
              ...(cinematic ? { background: colors.accent, color: colors.onAccent } : {}),
            }}
            title={cinematic ? t("panel.cinematicZoomOn") : t("panel.cinematicZoomOff")}
          >
            🎬
          </Button>
        ) : null}
        <Button data-to-map onClick={onExit} style={btn} title={t("panel.exitWalkEsc")}>
          {t("common.exit")}
        </Button>
      </div>
      {note?.trim() ? (
        <NoteView
          key={index} // each note starts at its top
          note={note}
          onOpenLink={onOpenLink}
          style={{
            maxHeight: 96,
            overflowY: "auto",
            fontSize: fontSize.sm,
            color: colors.muted,
            borderTop: `1px solid ${colors.border}`,
            paddingTop: 5,
          }}
        />
      ) : null}
    </div>
  );
}
