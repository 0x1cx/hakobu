import { getCurrentWindow } from "@tauri-apps/api/window";
import { inTauri } from "./api";
import { holdEffect } from "./look";

// The window never changes size. During the intro only a small rounded opening in its middle is painted and
// the rest is clear; the opening then grows to the whole window. Resizing the real window every frame stuttered.
export const OPENING = "inset(calc(50% - 160px) calc(50% - 260px) round 14px)";
export const GROW_MS = 520;

/** The native blur covers the whole window, so it stays off while only the opening shows. */
// The window has no native shadow at all: switching it on later shrinks and shifts the page, and leaving it
// on draws an outline around the clear window during the intro. The page rounds its own corners instead.
export async function setChrome(on: boolean) {
  if (inTauri) await holdEffect(!on);
}

/** Calls back with whether the window is maximized, now and after every resize. Returns the unsubscribe. */
export function watchMaximized(tell: (max: boolean) => void) {
  if (!inTauri) return () => {};
  const win = getCurrentWindow();
  const check = () => win.isMaximized().then(tell, () => {});
  check();
  const off = win.onResized(check);
  return () => {
    off.then((f) => f());
  };
}

export async function showWindow() {
  if (inTauri) await getCurrentWindow().show();
}
