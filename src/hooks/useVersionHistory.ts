import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { editorConfirm } from "../components/editorDialogs";
import { nextPlaybackIndex } from "../historyPlayback";
import { t } from "../i18n";
import { onBackgroundEscape } from "../modal";
import { contentOf } from "../model/content";
import type { MindMapDoc } from "../model/types";
import {
  type VersionMeta,
  type VersionSnapshot,
  latestVersionDoc,
  listVersions,
  loadAllVersions,
  loadVersion,
  saveMap,
  saveVersion,
  setLastOpened,
} from "../store/mapStore";

// Coalesce rapid edits into roughly one auto-saved version every few minutes per map.
const SNAPSHOT_THROTTLE_MS = 3 * 60 * 1000;

interface PlaybackState {
  snaps: VersionSnapshot[];
  index: number;
  playing: boolean;
}

interface Options {
  /** The live (uncommitted) doc — read by ref so the handlers always see the latest without re-binding. */
  liveDocRef: RefObject<MindMapDoc>;
  setLiveDoc: (d: MindMapDoc) => void;
  setDoc: (d: MindMapDoc) => void;
  refreshMaps: () => Promise<void> | void;
  showHint: (message: string) => void;
  /** The live doc was replaced in place: a linked disk file is now behind. */
  onRestored?: () => void;
  /** Commit any debounced typing to the live doc, before the canvas it would go to is replaced. */
  flushEdits?: () => void;
  /** Whether the map may be replaced right now. Says why when not. */
  mayRestore?: () => boolean;
  /** The canvas is about to give way to old versions, and comes back after. */
  beforePlayback?: () => void;
}

/**
 * Per-map version history: the snapshot list, an on-demand + throttled auto-save, an in-place
 * restore (bumping a remount nonce so the canvas re-inits even though the map id is unchanged), and
 * timeline playback. Lifted out of App so the shell isn't carrying the whole subsystem.
 *
 * App wires `maybeSnapshot` into its autosave (`persist`) path — edit-driven saves feed the throttled
 * auto-snapshot — and renders `versions` / `playback` / `restoreRev`. The two playback effects (the
 * play tick and the Esc-to-exit handler) live here since they only touch playback state.
 */
export function useVersionHistory({
  liveDocRef,
  setLiveDoc,
  setDoc,
  refreshMaps,
  showHint,
  onRestored,
  flushEdits,
  mayRestore,
  beforePlayback,
}: Options) {
  const [versions, setVersions] = useState<VersionMeta[]>([]);
  const [restoreRev, setRestoreRev] = useState(0);
  // Timeline playback: when non-null, the canvas shows snaps[index] read-only instead of the live
  // doc, stepped/scrubbed via the PlaybackBar.
  const [playback, setPlayback] = useState<PlaybackState | null>(null);
  const lastSnapshotByMap = useRef<Map<string, number>>(new Map());
  /** The map whose versions are listed: it lags the open one while a new list loads. */
  const listedFor = useRef<string | null>(null);
  // Re-init the canvas from `doc` although the map id is unchanged.
  const remountCanvas = useCallback(() => setRestoreRev((r) => r + 1), []);

  const refreshVersions = useCallback(async () => {
    const mapId = liveDocRef.current.id;
    try {
      const list = await listVersions(mapId);
      if (liveDocRef.current.id !== mapId) return;
      listedFor.current = mapId;
      setVersions(list);
    } catch {
      // best-effort
    }
  }, [liveDocRef]);

  // Throttled auto-snapshot for version history (best-effort, never blocks the save). App calls this
  // from persist() on edit-driven saves only; the throttle keeps pure reloads from spamming history.
  const maybeSnapshot = useCallback(
    (d: MindMapDoc) => {
      const last = lastSnapshotByMap.current.get(d.id) ?? 0;
      if (Date.now() - last >= SNAPSHOT_THROTTLE_MS) {
        lastSnapshotByMap.current.set(d.id, Date.now());
        saveVersion(d, Date.now())
          .then(refreshVersions)
          .catch(() => {});
      }
    },
    [refreshVersions],
  );

  async function saveVersionNow() {
    const d = liveDocRef.current;
    try {
      const latest = await latestVersionDoc(d.id);
      if (latest && contentOf(latest) === contentOf(d)) {
        showHint(t("app.noChangesSinceTheLast"));
        return;
      }
      await saveVersion(d, Date.now());
      lastSnapshotByMap.current.set(d.id, Date.now());
      await refreshVersions();
      showHint(t("app.versionSaved"));
    } catch {
      showHint(t("app.couldnTSaveAVersion"));
    }
  }

  async function restoreVersion(id: string) {
    if (mayRestore?.() === false) return;
    const mapId = liveDocRef.current.id;
    // A version of another map would replace this one's content.
    if (listedFor.current && listedFor.current !== mapId) return;
    const v = await loadVersion(id);
    if (!v) return;
    const ok = await editorConfirm({
      title: t("app.restoreThisVersion"),
      body: t("app.yourCurrentMapIsSaved"),
      confirmText: t("common.restore"),
    });
    if (!ok || liveDocRef.current.id !== mapId) return;
    flushEdits?.();
    try {
      await saveVersion(liveDocRef.current, Date.now()); // checkpoint current before replacing
      // Where the map lives in the library isn't part of its content: restoring an old version must
      // not move it back to a former folder, unpin it, or send it to the Trash.
      const { folderId, pinned } = liveDocRef.current.meta ?? {};
      const next: MindMapDoc = {
        ...structuredClone(v),
        id: liveDocRef.current.id,
        meta: { ...structuredClone(v.meta), folderId, pinned, trashedAt: undefined },
      };
      setPlayback(null);
      liveDocRef.current = next;
      setLiveDoc(next);
      setDoc(next);
      remountCanvas();
      onRestored?.();
      lastSnapshotByMap.current.set(next.id, Date.now());
      await saveMap(next);
      await setLastOpened(next.id);
      await refreshMaps();
      await refreshVersions();
      showHint(t("app.versionRestoredThePreviousState"));
    } catch {
      showHint(t("app.couldnTRestoreTheVersion"));
    }
  }

  async function startPlayback() {
    const mapId = liveDocRef.current.id;
    try {
      const snaps = await loadAllVersions(mapId);
      if (liveDocRef.current.id !== mapId) return;
      if (snaps.length < 2) {
        showHint(t("app.saveAtLeastTwoVersions"));
        return;
      }
      // Leaving playback mounts a new canvas from `doc`, which is otherwise only set when a map loads:
      // without this it would come back as it was then, and the next edit would save that over the rest.
      flushEdits?.();
      beforePlayback?.();
      setDoc(liveDocRef.current);
      setPlayback({ snaps, index: 0, playing: true });
    } catch {
      showHint(t("app.couldnTLoadTheHistory"));
    }
  }

  // Advance one frame per tick while playing; stop at the newest snapshot (don't loop).
  useEffect(() => {
    if (!playback?.playing) return;
    const t = setInterval(() => {
      setPlayback((p) => {
        if (!p) return p;
        const nxt = nextPlaybackIndex(p.index, p.snaps.length);
        return nxt === null ? { ...p, playing: false } : { ...p, index: nxt };
      });
    }, 1100);
    return () => clearInterval(t);
  }, [playback?.playing]);

  // Esc exits playback (matching the presentation overlay).
  useEffect(() => {
    if (!playback) return;
    return onBackgroundEscape(() => setPlayback(null), 1);
  }, [playback]);

  return {
    versions,
    restoreRev,
    remountCanvas,
    playback,
    setPlayback,
    refreshVersions,
    saveVersionNow,
    restoreVersion,
    startPlayback,
    maybeSnapshot,
  };
}
