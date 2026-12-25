import { type Dispatch, type SetStateAction, useEffect, useState } from "react";

/** A list kept in localStorage under `key`, app-wide. `read` turns what is stored into a clean list. What
 *  another tab saves is taken over, or the next save here would drop it. With `onLost`, a change that can't be
 *  stored (storage full) is taken back and reported: later ones couldn't be stored either. */
export function useStoredList<T>(
  key: string,
  read: (stored: unknown[]) => T[],
  onLost?: () => void,
): [T[], Dispatch<SetStateAction<T[]>>] {
  const load = (): T[] => {
    try {
      const stored = JSON.parse(localStorage.getItem(key) ?? "[]");
      return Array.isArray(stored) ? read(stored) : [];
    } catch {
      return [];
    }
  };
  const [list, setList] = useState(load);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `load` only depends on `key`; onLost is told, not tracked.
  useEffect(() => {
    const json = JSON.stringify(list);
    try {
      localStorage.setItem(key, json);
    } catch {
      // Preference is best-effort. (Without any storage there is nothing to go back to.)
      const kept = load();
      if (!onLost || JSON.stringify(kept) === json) return;
      setList(kept);
      onLost();
    }
  }, [key, list]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `load` only depends on `key`.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) setList(load());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [key]);

  return [list, setList];
}
