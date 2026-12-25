// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MindMapDoc } from "../src/model/types";

// useIdbAutosave owns the debounced IndexedDB write-through plus the tab-close flush + beforeunload
// guard. The store is mocked so persistence is observed without a real IndexedDB.

vi.mock("../src/store/mapStore", () => ({
  saveMap: vi.fn(async () => {}),
  saveMapLeaving: vi.fn(async () => {}),
  setLastOpened: vi.fn(async () => {}),
}));

import { useIdbAutosave } from "../src/hooks/useIdbAutosave";
import * as store from "../src/store/mapStore";

const mocked = store as unknown as Record<string, ReturnType<typeof vi.fn>>;
const doc = (id = "m1"): MindMapDoc => ({
  id,
  title: "T",
  root: { id: "r", topic: "R", children: [] },
  schemaVersion: 1,
});

function setup(d: MindMapDoc = doc()) {
  const deps = {
    liveDocRef: { current: d },
    dirtyRef: { current: false },
    refreshMaps: vi.fn(async () => {}),
    maybeSnapshot: vi.fn(),
  };
  return { ...renderHook(() => useIdbAutosave(deps)), deps };
}

beforeEach(() => vi.clearAllMocks());

describe("useIdbAutosave — persist", () => {
  it("writes the doc, records last-opened, and refreshes the library", async () => {
    const { result, deps } = setup(doc("m9"));
    await act(async () => {
      await result.current.persist(doc("m9"));
    });
    expect(mocked.saveMap).toHaveBeenCalledTimes(1);
    expect(mocked.setLastOpened).toHaveBeenCalledWith("m9");
    expect(deps.refreshMaps).toHaveBeenCalledTimes(1);
    expect(deps.maybeSnapshot).not.toHaveBeenCalled(); // no snapshot unless asked
    expect(result.current.saveState).toBe("saved"); // badge can show "Saved locally" truthfully
  });

  it("doesn't make a map that was left meanwhile the last-opened one", async () => {
    const { result } = setup(doc("open-now"));
    await act(async () => {
      await result.current.persist(doc("just-left"));
    });
    expect(mocked.saveMap).toHaveBeenCalledTimes(1);
    expect(mocked.setLastOpened).not.toHaveBeenCalled();
  });

  it("flushPendingSave writes a debounced edit now; cancelPendingSave drops it", async () => {
    vi.useFakeTimers();
    const { result } = setup();
    act(() => result.current.scheduleSave());
    await act(async () => result.current.flushPendingSave());
    expect(mocked.saveMap).toHaveBeenCalledTimes(1);
    act(() => result.current.scheduleSave());
    act(() => result.current.cancelPendingSave());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(mocked.saveMap).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("feeds the version snapshot only on an edit-driven save (snapshot=true)", async () => {
    const { result, deps } = setup();
    await act(async () => {
      await result.current.persist(doc(), true);
    });
    expect(deps.maybeSnapshot).toHaveBeenCalledTimes(1);
  });

  it("surfaces a store error as saveState='error' (no throw) so the badge can't lie", async () => {
    mocked.saveMap.mockRejectedValueOnce(new Error("quota"));
    const { result, deps } = setup();
    await act(async () => {
      await result.current.persist(doc(), true);
    });
    expect(deps.maybeSnapshot).not.toHaveBeenCalled(); // threw before the snapshot, but didn't propagate
    expect(result.current.saveState).toBe("error");
  });
});

describe("useIdbAutosave — scheduleSave + lifecycle", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("debounces a snapshotting save 500ms after the last call", async () => {
    const { result } = setup(doc("live"));
    act(() => result.current.scheduleSave());
    act(() => result.current.scheduleSave()); // resets the debounce
    expect(mocked.saveMap).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(mocked.saveMap).toHaveBeenCalledTimes(1);
    expect(mocked.setLastOpened).toHaveBeenCalledWith("live");
  });

  it("shows saveState='saving' as soon as an edit is pending, then 'saved' once it lands", async () => {
    const { result } = setup(doc("live2"));
    act(() => result.current.scheduleSave());
    expect(result.current.saveState).toBe("saving"); // pending immediately, before the debounce fires
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(result.current.saveState).toBe("saved");
  });

  it("flushes a pending save the moment the tab is hidden", async () => {
    const { result } = setup();
    act(() => result.current.scheduleSave()); // pending (not yet fired)
    act(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await act(async () => {}); // let the flushed promise settle
    expect(mocked.saveMapLeaving).toHaveBeenCalledTimes(1); // flushed immediately, not after 500ms
    // the debounce was cancelled, so advancing time does NOT fire a second save
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(mocked.saveMap).not.toHaveBeenCalled();
  });

  it("does nothing on hide when no save is pending", async () => {
    setup();
    act(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await act(async () => {});
    expect(mocked.saveMapLeaving).not.toHaveBeenCalled();
  });
});

describe("useIdbAutosave — beforeunload guard", () => {
  it("blocks unload only while the linked file is dirty", () => {
    const deps = {
      liveDocRef: { current: doc() },
      dirtyRef: { current: false },
      refreshMaps: vi.fn(),
      maybeSnapshot: vi.fn(),
    };
    renderHook(() => useIdbAutosave(deps));

    const fire = () => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(fire()).toBe(false); // clean → unload allowed
    deps.dirtyRef.current = true;
    expect(fire()).toBe(true); // dirty → blocked
  });
});

describe("useIdbAutosave — leaving the page", () => {
  it("commits debounced typing first, so the flush includes it", async () => {
    const liveDocRef = { current: doc() };
    const deps = {
      liveDocRef,
      dirtyRef: { current: false },
      refreshMaps: vi.fn(async () => {}),
      maybeSnapshot: vi.fn(),
    };
    const typed = { ...doc(), title: "Typed" };
    const { result } = renderHook(() => {
      const hook = useIdbAutosave({
        ...deps,
        flushEdits: () => {
          liveDocRef.current = typed;
          hook.scheduleSave();
        },
      });
      return hook;
    });
    expect(result.current.saveState).toBe("idle");
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(mocked.saveMapLeaving).toHaveBeenCalledWith(typed);
    vi.restoreAllMocks();
  });
});

describe("useIdbAutosave — saving on the way out", () => {
  it("leaves a map that wasn't edited alone, and rejects when an edited one can't be saved", async () => {
    const { result, deps } = setup();
    await act(() => result.current.persist(deps.liveDocRef.current));
    mocked.saveMap.mockClear();
    await result.current.saveLiveDoc();
    expect(mocked.saveMap).not.toHaveBeenCalled();
    deps.liveDocRef.current = doc();
    mocked.saveMap.mockRejectedValueOnce(new Error("full"));
    await expect(result.current.saveLiveDoc()).rejects.toThrow("full");
    await result.current.saveLiveDoc();
    expect(mocked.saveMap).toHaveBeenCalledTimes(2);
  });
});

describe("useIdbAutosave — after a failed save", () => {
  it("knows of the edits, and tries again when the map is left", async () => {
    vi.useFakeTimers();
    const { result } = setup();
    expect(result.current.hasUnsavedEdits()).toBe(false);
    mocked.saveMap.mockRejectedValueOnce(new Error("full"));
    await act(async () => {
      result.current.scheduleSave();
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(result.current.saveState).toBe("error");
    expect(result.current.hasUnsavedEdits()).toBe(true);
    await act(async () => result.current.flushPendingSave());
    expect(mocked.saveMap).toHaveBeenCalledTimes(2);
    expect(result.current.saveState).toBe("saved");
    expect(result.current.hasUnsavedEdits()).toBe(false);
    vi.useRealTimers();
  });

  it("doesn't write a map that is being deleted", async () => {
    vi.useFakeTimers();
    const { result } = setup();
    mocked.saveMap.mockRejectedValueOnce(new Error("full"));
    await act(async () => {
      result.current.scheduleSave();
      await vi.advanceTimersByTimeAsync(600);
    });
    act(() => result.current.cancelPendingSave());
    act(() => result.current.flushPendingSave());
    expect(mocked.saveMap).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
