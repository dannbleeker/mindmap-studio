// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "../src/io/fileSystem";
import type { MindMapDoc } from "../src/model/types";

// useDiskFile owns the File System Access layer (open / save / save-as / silent autosave-to-file) with
// download/import fallbacks. The fileSystem + store + lazy-importer modules are mocked so each branch is
// driven deterministically without a real picker or IndexedDB.

vi.mock("../src/io/fileSystem", () => ({
  supportsFileSystemAccess: vi.fn(() => true),
  openMapFile: vi.fn(),
  pickSaveHandle: vi.fn(),
  writeMapToHandle: vi.fn(async () => {}),
  readMapFromHandle: vi.fn(),
  ensureWritePermission: vi.fn(async () => true),
  downloadMapFile: vi.fn(),
  suggestedFileName: vi.fn(() => "map.mmst"),
}));
vi.mock("../src/store/mapStore", () => ({
  saveMapHandle: vi.fn(async () => {}),
  noteRecentFile: vi.fn(async () => {}),
  loadMapHandle: vi.fn(async () => null),
  findMapByHandle: vi.fn(async () => null),
  loadFileState: vi.fn(async () => ({})),
  saveFileState: vi.fn(async () => {}),
  loadMap: vi.fn(async () => null),
  saveVersion: vi.fn(async () => {}),
}));
const { editorConfirmMock } = vi.hoisted(() => ({ editorConfirmMock: vi.fn() }));
vi.mock("../src/components/editorDialogs", () => ({ editorConfirm: editorConfirmMock }));
vi.mock("../src/import/mmap", () => ({
  parseMmap: vi.fn(() => ({
    doc: { id: "", title: "Imp", root: { id: "r", topic: "R", children: [] }, schemaVersion: 1 },
    warnings: ["lost X"],
  })),
}));

import { useDiskFile } from "../src/hooks/useDiskFile";
import * as store from "../src/store/mapStore";

const mocked = fs as unknown as Record<string, ReturnType<typeof vi.fn>>;
const mockedStore = store as unknown as Record<string, ReturnType<typeof vi.fn>>;
const doc = (): MindMapDoc => ({
  id: "m1",
  title: "T",
  root: { id: "r", topic: "R", children: [] },
  schemaVersion: 1,
});
const fakeHandle = (name = "map.mmst") => ({ name }) as unknown as FileSystemFileHandle;

function setup(d: MindMapDoc = doc()) {
  const deps = {
    liveDocRef: { current: d },
    load: vi.fn(),
    setView: vi.fn(),
    setFileName: vi.fn(),
    setDirty: vi.fn(),
    importFiles: vi.fn(async () => true),
    flushEditor: vi.fn(async () => true),
    commitTyping: vi.fn(),
    setError: vi.fn(),
    showHint: vi.fn(),
  };
  const hook = renderHook(() => useDiskFile(deps));
  return { ...hook, deps };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocked.supportsFileSystemAccess.mockReturnValue(true);
  mocked.ensureWritePermission.mockResolvedValue(true);
});
afterEach(() => vi.restoreAllMocks?.());

describe("useDiskFile — save / save-as", () => {
  it("Save As writes to a picked handle, binds it, and clears dirty", async () => {
    mocked.pickSaveHandle.mockResolvedValue(fakeHandle("plan.mmst"));
    const { result, deps } = setup();
    await act(async () => {
      await result.current.saveFileAs();
    });
    expect(mocked.writeMapToHandle).toHaveBeenCalledTimes(1);
    expect(deps.setFileName).toHaveBeenCalledWith("plan.mmst"); // bindFileHandle reflects the name
    expect(deps.setDirty).toHaveBeenCalledWith("m1", false);
    expect(deps.showHint).toHaveBeenCalledWith("Saved plan.mmst");
  });

  it("Save As is a no-op on a cancelled picker", async () => {
    mocked.pickSaveHandle.mockResolvedValue(null);
    const { result } = setup();
    await act(async () => {
      await result.current.saveFileAs();
    });
    expect(mocked.writeMapToHandle).not.toHaveBeenCalled();
  });

  it("falls back to a download when the File System Access API is absent", async () => {
    mocked.supportsFileSystemAccess.mockReturnValue(false);
    const { result, deps } = setup();
    await act(async () => {
      await result.current.saveFileAs();
    });
    expect(mocked.downloadMapFile).toHaveBeenCalledTimes(1);
    expect(mocked.pickSaveHandle).not.toHaveBeenCalled();
    expect(deps.showHint).toHaveBeenCalledWith("Downloaded map.mmst");
  });

  it("Save defers to Save As when no handle is bound, then writes silently once bound", async () => {
    mocked.pickSaveHandle.mockResolvedValue(fakeHandle("p.mmst"));
    const { result } = setup();
    await act(async () => {
      await result.current.saveFile();
    }); // no handle → Save As path
    expect(mocked.pickSaveHandle).toHaveBeenCalledTimes(1);
    // Now a handle is cached → a second Save writes directly, no picker.
    await act(async () => {
      await result.current.saveFile();
    });
    expect(mocked.pickSaveHandle).toHaveBeenCalledTimes(1); // not called again
    expect(mocked.writeMapToHandle).toHaveBeenCalledTimes(2);
  });

  it("Save reports a denied write permission instead of writing", async () => {
    mocked.pickSaveHandle.mockResolvedValue(fakeHandle());
    const { result, deps } = setup();
    await act(async () => {
      await result.current.saveFileAs();
    }); // bind a handle
    mocked.writeMapToHandle.mockClear();
    mocked.ensureWritePermission.mockResolvedValue(false);
    await act(async () => {
      await result.current.saveFile();
    });
    expect(mocked.writeMapToHandle).not.toHaveBeenCalled();
    expect(deps.showHint).toHaveBeenCalledWith(
      "Couldn't save — permission to write the file was denied.",
    );
  });
});

describe("useDiskFile — external-file conflict detection", () => {
  // A handle whose getFile() reports a mutable lastModified, so a test can simulate the file changing
  // on disk between the baseline (Save As) and a later Save.
  const mtimeHandle = (name: string, getMtime: () => number) =>
    ({
      name,
      getFile: async () => ({ lastModified: getMtime() }),
    }) as unknown as FileSystemFileHandle;

  it("prompts to overwrite when the file changed on disk, and aborts on cancel", async () => {
    let mtime = 1000;
    mocked.pickSaveHandle.mockResolvedValue(mtimeHandle("plan.mmst", () => mtime));
    const { result, deps } = setup();
    await act(async () => {
      await result.current.saveFileAs(); // writes + records baseline mtime=1000
    });
    mocked.writeMapToHandle.mockClear();
    mtime = 5000; // the file was changed elsewhere
    editorConfirmMock.mockResolvedValue(false); // user declines to overwrite
    await act(async () => {
      await result.current.saveFile();
    });
    expect(editorConfirmMock).toHaveBeenCalledTimes(1);
    expect(mocked.writeMapToHandle).not.toHaveBeenCalled(); // aborted — disk file left as-is
    expect(deps.showHint).toHaveBeenCalledWith(expect.stringMatching(/Save cancelled/i));
  });

  it("overwrites when the user confirms the conflict", async () => {
    let mtime = 1000;
    mocked.pickSaveHandle.mockResolvedValue(mtimeHandle("plan.mmst", () => mtime));
    const { result } = setup();
    await act(async () => {
      await result.current.saveFileAs();
    });
    mocked.writeMapToHandle.mockClear();
    mtime = 5000;
    editorConfirmMock.mockResolvedValue(true); // user chooses Overwrite
    await act(async () => {
      await result.current.saveFile();
    });
    expect(mocked.writeMapToHandle).toHaveBeenCalledTimes(1);
  });

  it("does not prompt when the file is unchanged since we last wrote it", async () => {
    const mtime = 1000;
    mocked.pickSaveHandle.mockResolvedValue(mtimeHandle("plan.mmst", () => mtime));
    const { result } = setup();
    await act(async () => {
      await result.current.saveFileAs();
    });
    mocked.writeMapToHandle.mockClear();
    await act(async () => {
      await result.current.saveFile(); // mtime still 1000 → no conflict
    });
    expect(editorConfirmMock).not.toHaveBeenCalled();
    expect(mocked.writeMapToHandle).toHaveBeenCalledTimes(1);
  });
});

describe("useDiskFile — openRecentFile (Open Recent)", () => {
  it("re-opens a recent file: re-binds the handle, reads it, and adopts it", async () => {
    mockedStore.loadMapHandle.mockResolvedValue(fakeHandle("recent.mmst"));
    mocked.readMapFromHandle.mockResolvedValue({ ...doc(), id: "recent" });
    const { result, deps } = setup();
    await act(async () => {
      await result.current.openRecentFile("recent");
    });
    expect(deps.load).toHaveBeenCalledWith(expect.objectContaining({ id: "recent" }));
    expect(deps.showHint).toHaveBeenCalledWith("Opened recent.mmst");
  });

  it("errors when the recent file's handle is gone", async () => {
    mockedStore.loadMapHandle.mockResolvedValue(null);
    const { result, deps } = setup();
    await act(async () => {
      await result.current.openRecentFile("missing");
    });
    expect(deps.setError).toHaveBeenCalledWith(expect.stringMatching(/no longer available/i));
    expect(deps.load).not.toHaveBeenCalled();
  });

  it("reports a denied permission instead of opening", async () => {
    mockedStore.loadMapHandle.mockResolvedValue(fakeHandle("recent.mmst"));
    mocked.ensureWritePermission.mockResolvedValue(false);
    const { result, deps } = setup();
    await act(async () => {
      await result.current.openRecentFile("recent");
    });
    expect(deps.showHint).toHaveBeenCalledWith(expect.stringMatching(/permission/i));
    expect(deps.load).not.toHaveBeenCalled();
  });
});

describe("useDiskFile — open / import", () => {
  it("Open adopts a native file (loads it, enters the editor)", async () => {
    const opened = { ...doc(), id: "opened" };
    mocked.openMapFile.mockResolvedValue({
      kind: "open",
      doc: opened,
      handle: fakeHandle("o.mmst"),
    });
    const { result, deps } = setup();
    await act(async () => {
      await result.current.openFile();
    });
    expect(deps.load).toHaveBeenCalledWith(opened);
    expect(deps.setView).toHaveBeenCalledWith("editor");
    expect(deps.setFileName).toHaveBeenCalledWith("o.mmst");
    expect(deps.showHint).toHaveBeenCalledWith("Opened o.mmst");
  });

  it("Open imports a foreign .mmap as a library map (no handle bound, warns)", async () => {
    const handle = {
      name: "x.mmap",
      getFile: async () => new File([new ArrayBuffer(0)], "x.mmap"),
    } as unknown as FileSystemFileHandle;
    mocked.openMapFile.mockResolvedValue({ kind: "import", handle });
    const { result, deps } = setup();
    await act(async () => {
      await result.current.openFile();
    });
    expect(deps.load).toHaveBeenCalledTimes(1);
    expect(deps.load.mock.calls[0][1]).toEqual(expect.arrayContaining(["lost X"])); // import warnings forwarded
    expect(deps.setFileName).toHaveBeenCalledWith(null); // library-only, not bound
    expect(deps.setView).toHaveBeenCalledWith("editor");
  });

  it("Open routes a picked non-.mmap foreign file (.opml) to its own importer, not the .mmap one", async () => {
    const handle = {
      name: "plan.opml",
      getFile: async () =>
        new File(
          [
            '<opml version="2.0"><head><title>P</title></head><body><outline text="Plan"/></body></opml>',
          ],
          "plan.opml",
        ),
    } as unknown as FileSystemFileHandle;
    mocked.openMapFile.mockResolvedValue({ kind: "import", handle });
    const { result, deps } = setup();
    await act(async () => {
      await result.current.openFile();
    });
    expect(deps.load).toHaveBeenCalledTimes(1);
    expect(deps.load.mock.calls[0][0].root.topic).toBe("Plan");
    expect(deps.setFileName).toHaveBeenCalledWith(null);
  });

  it("Open gives a COPY of a bound file (same embedded id, different file) its own id", async () => {
    const bound = {
      name: "orig.mmst",
      isSameEntry: vi.fn(async () => false),
    } as unknown as FileSystemFileHandle;
    mockedStore.loadMapHandle.mockResolvedValue(bound);
    const opened = { ...doc(), id: "shared" };
    mocked.openMapFile.mockResolvedValue({
      kind: "open",
      doc: opened,
      handle: fakeHandle("copy.mmst"),
    });
    const { result, deps } = setup();
    await act(async () => {
      await result.current.openFile();
    });
    expect(deps.load.mock.calls[0][0].id).not.toBe("shared");
  });

  it("Open keeps the id when it is the same file reopened", async () => {
    const bound = {
      name: "o.mmst",
      isSameEntry: vi.fn(async () => true),
    } as unknown as FileSystemFileHandle;
    mockedStore.loadMapHandle.mockResolvedValue(bound);
    const opened = { ...doc(), id: "shared" };
    mocked.openMapFile.mockResolvedValue({
      kind: "open",
      doc: opened,
      handle: fakeHandle("o.mmst"),
    });
    const { result, deps } = setup();
    await act(async () => {
      await result.current.openFile();
    });
    expect(deps.load.mock.calls[0][0].id).toBe("shared");
  });

  it("Open surfaces an error via setError", async () => {
    mocked.openMapFile.mockRejectedValue(new Error("boom"));
    const { result, deps } = setup();
    await act(async () => {
      await result.current.openFile();
    });
    expect(deps.setError).toHaveBeenCalledWith("boom");
  });

  it("Open asks for files with an <input> when the File System Access API is absent", async () => {
    mocked.supportsFileSystemAccess.mockReturnValue(false);
    const picked = new File(["{}"], "a.mmst");
    const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (
      this: HTMLInputElement,
    ) {
      Object.defineProperty(this, "files", { value: [picked] });
      this.onchange?.(new Event("change"));
    });
    const { result, deps } = setup();
    await act(async () => {
      await result.current.openFile();
    });
    expect(click).toHaveBeenCalledTimes(1);
    expect(deps.importFiles).toHaveBeenCalledWith([picked]);
  });

  it("Open keeps the library's copy as a version when the file differs from it", async () => {
    const mine = { ...doc(), root: { id: "r", topic: "Edited here", children: [] } };
    mockedStore.loadMap.mockResolvedValue(mine);
    mocked.openMapFile.mockResolvedValue({ kind: "native", doc: doc(), handle: fakeHandle() });
    const { result, deps } = setup({ ...doc(), id: "another" });
    await act(async () => {
      await result.current.openFile();
    });
    expect(mockedStore.saveVersion).toHaveBeenCalledWith(mine, expect.any(Number));
    expect(deps.load).toHaveBeenCalled();

    // The same content (whatever the key order or library folder) is not worth a version.
    mockedStore.saveVersion.mockClear();
    const { root, ...rest } = doc();
    mockedStore.loadMap.mockResolvedValue({ root, ...rest, meta: { updatedAt: 5, folderId: "f" } });
    await act(async () => {
      await result.current.openFile();
    });
    expect(mockedStore.saveVersion).not.toHaveBeenCalled();
    mockedStore.loadMap.mockResolvedValue(null);
  });

  it("Open leaves out the pin and folder of another library", async () => {
    const file = { ...doc(), meta: { folderId: "theirs", pinned: true } };
    mocked.openMapFile.mockResolvedValue({ kind: "native", doc: file, handle: fakeHandle() });
    const { result, deps } = setup();
    await act(async () => {
      await result.current.openFile();
    });
    const opened = deps.load.mock.calls[0][0] as MindMapDoc;
    expect(opened.meta?.folderId).toBeUndefined();
    expect(opened.meta?.pinned).toBeUndefined();
  });

  it("Open keeps the map where the library has it, and out of the Trash", async () => {
    mockedStore.loadMap.mockResolvedValue({
      ...doc(),
      meta: { folderId: "work", pinned: true, trashedAt: 5 },
    });
    const file = { ...doc(), meta: { folderId: "old", trashedAt: 3 } };
    mocked.openMapFile.mockResolvedValue({ kind: "native", doc: file, handle: fakeHandle() });
    const { result, deps } = setup();
    await act(async () => {
      await result.current.openFile();
    });
    const opened = deps.load.mock.calls[0][0] as MindMapDoc;
    expect(opened.meta).toMatchObject({ folderId: "work", pinned: true });
    expect(opened.meta?.trashedAt).toBeUndefined();
    mockedStore.loadMap.mockResolvedValue(null);
  });

  it("Open leaves the open map alone when its latest edits can't be saved first", async () => {
    mocked.openMapFile.mockResolvedValue({ kind: "native", doc: doc(), handle: fakeHandle() });
    const { result, deps } = setup();
    deps.flushEditor.mockResolvedValue(false);
    await act(async () => {
      await result.current.openFile();
    });
    expect(deps.load).not.toHaveBeenCalled();
  });
});

describe("useDiskFile — scheduleFileSave (silent autosave-to-file)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("writes to a bound handle after the 1.5s debounce, silently (no prompt)", async () => {
    mocked.pickSaveHandle.mockResolvedValue(fakeHandle());
    const { result, deps } = setup();
    await act(async () => {
      await result.current.saveFileAs();
    }); // bind a handle
    mocked.writeMapToHandle.mockClear();
    deps.setDirty.mockClear();
    act(() => result.current.scheduleFileSave());
    expect(mocked.writeMapToHandle).not.toHaveBeenCalled(); // debounced
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocked.ensureWritePermission).toHaveBeenLastCalledWith(expect.anything(), false); // never prompts
    expect(mocked.writeMapToHandle).toHaveBeenCalledTimes(1);
  });

  it("is a no-op when the map has no bound handle", async () => {
    const { result } = setup();
    act(() => result.current.scheduleFileSave());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocked.writeMapToHandle).not.toHaveBeenCalled();
  });

  it("flushFileSave writes the pending edit before another map replaces the live doc", async () => {
    mocked.pickSaveHandle.mockResolvedValue(fakeHandle());
    const { result, deps } = setup();
    await act(async () => {
      await result.current.saveFileAs();
    });
    mocked.writeMapToHandle.mockClear();
    act(() => result.current.scheduleFileSave());
    act(() => result.current.flushFileSave());
    deps.liveDocRef.current = { ...doc(), id: "other" };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocked.writeMapToHandle).toHaveBeenCalledTimes(1);
    expect(mocked.writeMapToHandle.mock.calls[0][1].id).toBe("m1");
  });
});

describe("useDiskFile — unsaved state and backups", () => {
  it("stays unsaved when the map was edited while the file was being written", async () => {
    mocked.pickSaveHandle.mockResolvedValue(fakeHandle("plan.mmst"));
    const { result, deps } = setup();
    mocked.writeMapToHandle.mockImplementationOnce(async () => {
      deps.liveDocRef.current = { ...doc(), title: "Edited meanwhile" };
    });
    await act(async () => {
      await result.current.saveFileAs();
    });
    expect(deps.setDirty).toHaveBeenLastCalledWith("m1", true);
  });

  it("Open hands a library backup to the import path instead of rejecting it", async () => {
    const file = new File(["{}"], "mindmap-library.json");
    const handle = {
      name: file.name,
      getFile: async () => file,
    } as unknown as FileSystemFileHandle;
    mocked.openMapFile.mockResolvedValue({ kind: "library", handle });
    const { result, deps } = setup();
    await act(async () => {
      await result.current.openFile();
    });
    expect(deps.importFiles).toHaveBeenCalledWith([file]);
    expect(deps.load).not.toHaveBeenCalled();
  });
});

describe("useDiskFile — typing in progress", () => {
  it("is written to the map before the file is", async () => {
    const { result, deps } = setup();
    const typed = { ...doc(), title: "Typed" };
    deps.commitTyping.mockImplementation(() => {
      deps.liveDocRef.current = typed;
    });
    result.current.handleCache.current.set("m1", fakeHandle());
    await act(() => result.current.saveFile());
    expect(mocked.writeMapToHandle).toHaveBeenLastCalledWith(expect.anything(), typed);
    mocked.pickSaveHandle.mockResolvedValue(fakeHandle("b.mmst"));
    await act(() => result.current.saveFileAs());
    expect(deps.commitTyping).toHaveBeenCalledTimes(2);
  });
});

describe("useDiskFile — after a reload", () => {
  const onDisk = (lastModified: number) =>
    ({
      name: "a.mmst",
      getFile: async () => ({ lastModified, size: 10 }),
    }) as unknown as FileSystemFileHandle;
  const edit = async (handle: FileSystemFileHandle) => {
    vi.useFakeTimers();
    const { result } = setup();
    result.current.handleCache.current.set("m1", handle);
    result.current.scheduleFileSave();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    vi.useRealTimers();
  };

  it("doesn't write over a file that changed since the last session", async () => {
    mockedStore.loadFileState.mockResolvedValue({ mtime: 1000 });
    await edit(onDisk(2000));
    expect(mocked.writeMapToHandle).not.toHaveBeenCalled();
    await edit(onDisk(1000));
    expect(mocked.writeMapToHandle).toHaveBeenCalledTimes(1);
  });

  it("asks when it doesn't know what the file was", async () => {
    mockedStore.loadFileState.mockResolvedValue({});
    await edit(onDisk(2000));
    expect(mocked.writeMapToHandle).not.toHaveBeenCalled();
    editorConfirmMock.mockResolvedValue(true);
    const { result } = setup();
    result.current.handleCache.current.set("m1", onDisk(2000));
    await act(() => result.current.saveFile());
    expect(editorConfirmMock).toHaveBeenCalledTimes(1);
    expect(mocked.writeMapToHandle).toHaveBeenCalledTimes(1);
    expect(mockedStore.saveFileState).toHaveBeenCalledWith("m1", { mtime: 2000 });
  });

  it("gives a copy opened again the map it had", async () => {
    const bound = { name: "a.mmst", isSameEntry: async () => false } as never;
    mockedStore.loadMapHandle.mockResolvedValueOnce(bound);
    mockedStore.findMapByHandle.mockResolvedValueOnce("copy");
    const { result, deps } = setup();
    await act(() => result.current.adoptOpenedFile(doc(), onDisk(1)));
    expect(deps.load.mock.calls[0][0].id).toBe("copy");
  });
});
