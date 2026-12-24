import { useCallback, useEffect, useState, type SetStateAction } from "react";

export function readTabValue<T>(key: string, fallback: T): T {
  try {
    const value = window.sessionStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}
export function writeTabValue(key: string, value: unknown) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Draft remains usable in memory when storage is unavailable. */
  }
}
/** Session-scoped tab drafts; never evidence of completed work. */
export function useTabDraft<T>(
  key: string,
  initial: T,
): [T, (value: SetStateAction<T>) => void] {
  const [draft, setDraft] = useState(() => ({
    key,
    value: readTabValue(key, initial),
    edited: false,
  }));
  if (draft.key !== key) {
    setDraft({ key, value: readTabValue(key, initial), edited: false });
  }
  useEffect(() => {
    if (draft.edited) writeTabValue(draft.key, draft.value);
  }, [draft]);

  const setValue = useCallback((next: SetStateAction<T>) => {
    setDraft((current) => {
      if (current.key !== key) return current;
      const value =
        typeof next === "function"
          ? (next as (value: T) => T)(current.value)
          : next;
      return Object.is(value, current.value)
        ? current
        : { key, value, edited: true };
    });
  }, [key]);
  return [draft.value, setValue];
}
