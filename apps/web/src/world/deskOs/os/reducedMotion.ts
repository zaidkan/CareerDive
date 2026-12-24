import { useSyncExternalStore } from "react";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function subscribe(onStoreChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => undefined;
  const list = window.matchMedia(REDUCED_MOTION_QUERY);
  if (typeof list.addEventListener !== "function") return () => undefined;
  list.addEventListener("change", onStoreChange);
  return () => {
    list.removeEventListener("change", onStoreChange);
  };
}

/** Tracks the OS reduced-motion setting; safe when matchMedia is missing. */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
}
