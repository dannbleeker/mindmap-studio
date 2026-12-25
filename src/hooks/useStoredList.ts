import { type Dispatch, type SetStateAction, useEffect, useState } from "react";

/** A list kept in localStorage under `key`, app-wide. `read` turns what is stored into a clean list. What
 *  another tab saves is taken over, or the next save here would drop it. */
export function useStoredList<T>(
  key: string,
  read: (stored: unknown[]) => T[],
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

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(list));
    } catch {
      // preference is best-effort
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
