import { useSyncExternalStore } from "react";

const STORAGE_KEY = "career-expo:simulation-muted";
let muted = false;
try {
  muted = localStorage.getItem(STORAGE_KEY) === "true";
} catch {
  /* Storage is optional. */
}
let context: AudioContext | undefined;
const voices = new Set<OscillatorNode>();
const listeners = new Set<() => void>();
let resuming: Promise<void> | undefined;

export function stopDialogueAudio() {
  for (const voice of voices) {
    try {
      voice.stop();
    } catch {
      /* Already stopped. */
    }
  }
  voices.clear();
}

/** Call synchronously from a user gesture; never create audio during render. */
export function unlockDialogueAudio() {
  if (muted || typeof AudioContext === "undefined" || document.hidden) return;
  try {
    context ??= new AudioContext();
    if (context.state === "suspended" && !resuming) {
      resuming = context.resume().catch(() => {}).finally(() => { resuming = undefined; });
    }
  } catch {
    /* Unsupported/blocked audio leaves dialogue fully usable. */
  }
}

export function setSimulationMuted(next: boolean) {
  muted = next;
  if (next) {
    stopDialogueAudio();
  }
  try {
    localStorage.setItem(STORAGE_KEY, String(next));
  } catch {
    /* Storage is optional. */
  }
  for (const listener of listeners) listener();
  if (!next) unlockDialogueAudio();
}

export function dialogueTick(now: number) {
  void now;
  // Workspace/dialogue click blips muted by owner preference; arrival film audio stays active.
  return;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export function useSimulationMuted() {
  return useSyncExternalStore(
    subscribe,
    () => muted,
    () => false,
  );
}

type WorldSoundCue = "sit" | "glass-open" | "glass-close" | "fridge-open";

/** Keep only the latest cue while a gesture-triggered resume finishes. */
export function playWorldSound(cue: WorldSoundCue) {
  void cue;
  // Workspace interaction/button audio muted by owner preference; arrival film audio stays active.
  return;
}
