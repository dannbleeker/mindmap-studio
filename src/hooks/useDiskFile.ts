import { type RefObject, useCallback, useRef } from "react";
import { editorConfirm } from "../components/editorDialogs";
import { t } from "../i18n";
import {
  downloadMapFile,
  ensureWritePermission,
  openMapFile,
  pickSaveHandle,
  readMapFromHandle,
  suggestedFileName,
  supportsFileSystemAccess,
  writeMapToHandle,
} from "../io/fileSystem";
import { pickImportFiles } from "../io/importAccept";
import { useLatestRef } from "../mindmap/flow/useLatestRef";
import { contentOf } from "../model/content";
import type { MindMapDoc } from "../model/types";
import {
  findMapByHandle,
  loadFileState,
  loadMap,
  loadMapHandle,
  noteRecentFile,
  saveFileState,
  saveMapHandle,
  saveVersion,
} from "../store/mapStore";

// Disk-file binding (open / save / save-as / silent autosave-to-file) via the File System Access API.
// The IndexedDB library is always the safety net; this layer adds real `.mmst` files on disk. On a
// browser without the API (Firefox/Safari/mobile) Open falls back to the import <input> and Save to a
// plain download — feature-detected so the menu items always do *something*. Lifted out of App so the
// shell isn't carrying the file plumbing inline; App wires the deps and consumes the returned handlers.

interface Options {
  /** The live (uncommitted) doc — read by ref so handlers always see the latest without re-binding. */
  liveDocRef: RefObject<MindMapDoc>;
  /** Adopt a doc as the active map (the App-owned load path). */
  load: (doc: MindMapDoc, warnings?: string[]) => void;
  setView: (view: "editor") => void;
  setFileName: (name: string | null) => void;
  /** Whether this map has edits its disk file doesn't. */
  setDirty: (id: string, dirty: boolean) => void;
  /** Import files through the same path as the import <input>: it also restores library backups. */
  importFiles: (files: File[]) => Promise<unknown>;
  /** Save the open map to the library, if the editor is showing. False if that failed (and it said so). */
  flushEditor: () => Promise<boolean>;
  /** Write a topic or note that is still being typed to the live map. */
  commitTyping: () => void;
  setError: (message: string | null) => void;
  showHint: (message: string) => void;
}

/** Whether two handles point at the same file on disk. When the browser can't tell, assume yes: that
 *  keeps the pre-existing behaviour (reopening a file must not mint a new library map each time). */
export async function isSameFile(
  a: FileSystemFileHandle,
  b: FileSystemFileHandle,
): Promise<boolean> {
  if (a === b) return true;
  try {
    return await a.isSameEntry(b);
  } catch {
    return true;
  }
}

export function useDiskFile({
  liveDocRef,
  load,
  setView,
  setFileName,
  setDirty,
  importFiles,
  flushEditor,
  commitTyping,
  setError,
  showHint,
}: Options) {
  const flushEditorRef = useLatestRef(flushEditor);
  const commitTypingRef = useLatestRef(commitTyping);
  // map id → FileSystemFileHandle, for maps opened from / saved to a file (mirrored in IndexedDB so it
  // survives a reload). Exposed so the boot-restore + edit-autosave paths can read/rebind it.
  const handleCache = useRef<Map<string, FileSystemFileHandle>>(new Map());
  const fileSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // On-disk freshness per map: the file's lastModified the last time we read/wrote it. Lets a Save
  // detect that the file changed underneath us (edited elsewhere, Dropbox-synced) before overwriting.
  // Kept beside the handle as well, so that a reload doesn't lose it.
  const lastMtime = useRef<Map<string, number>>(new Map());
  const conflictWarned = useRef<Set<string>>(new Set()); // ids we've already flagged during autosave

  // Stamp the on-disk file's lastModified as our baseline (after a read or a write we performed).
  const recordMtime = useCallback(async (id: string, handle: FileSystemFileHandle) => {
    try {
      const mtime = (await handle.getFile()).lastModified;
      lastMtime.current.set(id, mtime);
      conflictWarned.current.delete(id);
      await saveFileState(id, { mtime });
    } catch {
      // best-effort — if we can't read the file, just don't track a baseline
    }
  }, []);

  // True when the on-disk file is NEWER than the version we last read/wrote (an external change), or
  // when we don't know which that was: only the user can say if the file may be overwritten then.
  const diskChangedSince = useCallback(async (id: string, handle: FileSystemFileHandle) => {
    const known =
      lastMtime.current.get(id) ?? (await loadFileState(id).catch(() => null))?.mtime ?? null;
    try {
      const file = await handle.getFile();
      return known == null ? file.size > 0 : file.lastModified > known;
    } catch {
      return false;
    }
  }, []);

  // `written` is on disk. Edits made while the write was running are not.
  const markWritten = useCallback(
    (written: MindMapDoc) => {
      const live = liveDocRef.current;
      // The same map can also have been loaded again since, as another object.
      const behind =
        live.id === written.id && live !== written && contentOf(live) !== contentOf(written);
      setDirty(written.id, behind);
    },
    [liveDocRef, setDirty],
  );

  // Bind a map to a file handle: cache it, mirror to IndexedDB, and reflect it in the title bar.
  const bindFileHandle = useCallback(
    async (id: string, handle: FileSystemFileHandle) => {
      handleCache.current.set(id, handle);
      await saveMapHandle(id, handle).catch(() => {
        // handle persistence is best-effort (e.g. private mode) — the in-memory cache still works
      });
      if (id === liveDocRef.current.id) setFileName(handle.name);
    },
    [liveDocRef, setFileName],
  );

  // Adopt a doc read from a file as the active map, keeping its embedded id so re-saving overwrites the
  // same library entry (an id-less hand-built file gets a fresh one). Shared by Open + the launch queue.
  const adoptOpenedFile = useCallback(
    async (opened: MindMapDoc, handle: FileSystemFileHandle) => {
      if (!opened.id) opened.id = crypto.randomUUID();
      // A COPY of a file (same embedded id, different file on disk) must not take over the original's
      // library entry and file binding: give it its own id. The same file reopened keeps its id.
      const bound =
        handleCache.current.get(opened.id) ?? (await loadMapHandle(opened.id).catch(() => null));
      if (bound && !(await isSameFile(bound, handle)))
        opened.id =
          (await findMapByHandle((h) => h.isSameEntry(handle)).catch(() => null)) ??
          crypto.randomUUID(); // the copy's own map, when it has been opened before
      // The library's copy of this map may hold edits that never reached the file: keep it as a version.
      // It is the latest once the editor is saved; the Start screen writes to it directly.
      if (!(await flushEditorRef.current())) return;
      const mine = await loadMap(opened.id).catch(() => null);
      const kept = !!mine && contentOf(mine) !== contentOf(opened);
      if (kept) await saveVersion(mine, Date.now());
      // Where the library keeps it isn't the file's to say (a colleague's pin is theirs), and opening it takes it
      // out of the Trash.
      opened.meta = {
        ...opened.meta,
        folderId: mine?.meta?.folderId,
        pinned: mine?.meta?.pinned,
        trashedAt: undefined,
      };
      await bindFileHandle(opened.id, handle);
      await recordMtime(opened.id, handle); // baseline for later conflict detection
      await noteRecentFile(opened.id, handle.name).catch(() => {}); // Open Recent is best-effort
      load(opened);
      setFileName(handle.name);
      setDirty(opened.id, false);
      setView("editor");
      showHint(`Opened ${handle.name}${kept ? t("hint.keptAsVersion") : ""}`);
    },
    [bindFileHandle, recordMtime, load, setFileName, setDirty, setView, showHint],
  );

  // Open a foreign file (a MindManager `.mmap`) as a one-way import: convert its bytes into a fresh
  // library map via the shared import dispatcher and DON'T bind a handle — there's no save-back to
  // `.mmap` (lossy by design). The map autosaves to IndexedDB like any other; the leading banner note
  // + toast tell the user to Save as… a `.mmst` to keep it as a file.
  const importForeignFile = useCallback(
    async (handle: FileSystemFileHandle) => {
      const file = await handle.getFile();
      // The same extension router as drag-drop / the <input>, so an .opml / .xmind / .docx chosen via
      // the picker's "All files" is read by its own importer, not forced through the .mmap one.
      // Lazy: keeps the importers out of the entry chunk.
      const { parseImport } = await import("../io/importDispatch");
      const { doc: next, warnings } = await parseImport(file, () => import("../import/mmap"));
      next.id = crypto.randomUUID(); // an import is a new library map, not a re-openable native file
      const lead = handle.name.toLowerCase().endsWith(".mmap")
        ? t("app.importedFromMindmanagerSavedTo")
        : t("app.importedSavedToLibrary");
      if (!(await flushEditorRef.current())) return;
      load(next, [lead, ...warnings]);
      setFileName(null); // library-only: not bound to a disk file
      setView("editor");
      showHint(t("hint.importedUseSaveAs", { name: handle.name }));
    },
    [load, setFileName, setView, showHint],
  );

  const openFile = useCallback(async () => {
    if (!supportsFileSystemAccess()) {
      // No native picker: a file input, which takes .mmst/.json/.mmap and the other import formats.
      pickImportFiles((files) => void importFiles(files));
      return;
    }
    try {
      const res = await openMapFile();
      if (!res) return;
      if (res.kind === "library") await importFiles([await res.handle.getFile()]);
      else if (res.kind === "import") await importForeignFile(res.handle);
      else await adoptOpenedFile(res.doc, res.handle);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [adoptOpenedFile, importForeignFile, importFiles, setError]);

  // "Save As" — pick a destination, write it, and remember the handle for plain Saves afterwards.
  const saveFileAs = useCallback(async () => {
    commitTypingRef.current();
    const d = liveDocRef.current;
    if (!supportsFileSystemAccess()) {
      downloadMapFile(d);
      showHint(`Downloaded ${suggestedFileName(d)}`);
      return;
    }
    try {
      const handle = await pickSaveHandle(d);
      if (!handle) return; // cancelled
      await writeMapToHandle(handle, d);
      // Save As binds a (new) file → add to Open Recent (best-effort: the file itself is written). Before
      // the binding, whose new file name makes the app read that list again.
      await noteRecentFile(d.id, handle.name).catch(() => {});
      await bindFileHandle(d.id, handle);
      await recordMtime(d.id, handle);
      markWritten(d);
      showHint(`Saved ${handle.name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [liveDocRef, bindFileHandle, recordMtime, markWritten, setError, showHint]);

  // Re-open a file from the Open-Recent list: re-bind its persisted handle (re-prompting for permission,
  // which the menu-click gesture allows), read it, and adopt it as the active map.
  const openRecentFile = useCallback(
    async (id: string) => {
      try {
        const handle = await loadMapHandle(id);
        if (!handle) {
          setError(t("app.thatFileIsNoLonger"));
          return;
        }
        if (!(await ensureWritePermission(handle, true))) {
          showHint(t("app.couldnTOpenPermissionTo"));
          return;
        }
        const opened = await readMapFromHandle(handle);
        await adoptOpenedFile(opened, handle);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [adoptOpenedFile, setError, showHint],
  );

  // "Save" (Ctrl+S) — write back to the bound file with no dialog; first save (or no API) defers to
  // Save As / download. Prompts once for write permission if the browser dropped it this session.
  const saveFile = useCallback(async () => {
    commitTypingRef.current();
    const d = liveDocRef.current;
    if (!supportsFileSystemAccess()) {
      downloadMapFile(d);
      showHint(`Downloaded ${suggestedFileName(d)}`);
      return;
    }
    const handle = handleCache.current.get(d.id);
    if (!handle) {
      await saveFileAs();
      return;
    }
    try {
      if (!(await ensureWritePermission(handle, true))) {
        showHint(t("app.couldnTSavePermissionTo"));
        return;
      }
      // The file changed on disk since we last read/wrote it — confirm before overwriting it.
      if (await diskChangedSince(d.id, handle)) {
        const overwrite = await editorConfirm({
          title: t("app.fileChangedOnDisk"),
          body: t("dialog.fileChanged.body", { name: handle.name }),
          confirmText: t("app.overwrite"),
          danger: true,
        });
        if (!overwrite) {
          showHint(t("app.saveCancelledTheFileOn"));
          return;
        }
      }
      await writeMapToHandle(handle, d);
      await recordMtime(d.id, handle);
      markWritten(d);
      showHint(`Saved ${handle.name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [liveDocRef, saveFileAs, diskChangedSince, recordMtime, markWritten, setError, showHint]);

  // Background write-through after an edit — silent (never prompts): only writes when the browser still
  // holds write permission, so a denied/revoked grant simply leaves the IndexedDB copy as the record.
  const writeThrough = useCallback(
    async (d: MindMapDoc) => {
      const handle = handleCache.current.get(d.id);
      if (!handle) return;
      if (!(await ensureWritePermission(handle, false))) return; // don't prompt during autosave
      // Never silently clobber an external change — pause autosave-to-file for this map + warn once;
      // an explicit Save (which prompts to overwrite) is the way to resolve it.
      if (await diskChangedSince(d.id, handle)) {
        if (!conflictWarned.current.has(d.id)) {
          conflictWarned.current.add(d.id);
          showHint(t("hint.fileChangedOnDisk", { name: handle.name }));
        }
        return;
      }
      try {
        await writeMapToHandle(handle, d);
        await recordMtime(d.id, handle);
        markWritten(d);
      } catch {
        // best-effort; the IndexedDB autosave still holds the edit
      }
    },
    [markWritten, diskChangedSince, recordMtime, showHint],
  );

  const scheduleFileSave = useCallback(() => {
    if (fileSaveTimer.current) clearTimeout(fileSaveTimer.current);
    fileSaveTimer.current = setTimeout(() => {
      fileSaveTimer.current = null;
      void writeThrough(liveDocRef.current);
    }, 1500);
  }, [liveDocRef, writeThrough]);

  // Write a pending write-through now, before another map replaces the live doc: the timer reads
  // `liveDocRef` when it fires, so this map's file would silently miss its last edits.
  const flushFileSave = useCallback(() => {
    if (!fileSaveTimer.current) return;
    clearTimeout(fileSaveTimer.current);
    fileSaveTimer.current = null;
    void writeThrough(liveDocRef.current);
  }, [liveDocRef, writeThrough]);

  return {
    handleCache,
    lastMtime,
    bindFileHandle,
    adoptOpenedFile,
    importForeignFile,
    openFile,
    openRecentFile,
    saveFile,
    saveFileAs,
    scheduleFileSave,
    flushFileSave,
  };
}
