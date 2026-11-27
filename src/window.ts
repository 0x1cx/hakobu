import { getCurrentWindow } from "@tauri-apps/api/window";
import { inTauri } from "./api";
import { holdEffect } from "./look";

// The window never changes size. During the intro only a small rounded opening in its middle is painted and
// the rest is clear; the opening then grows to the whole window. Resizing the real window every frame stuttered.
export const OPENING = "inset(calc(50% - 160px) calc(50% - 260px) round 14px)";
export const OPEN = "inset(0 0 round 0px)";
export const GROW_MS = 520;

/** The native blur and the shadow cover the whole window, so both stay off while only the opening shows. */
export async function setChrome(on: boolean) {
  if (!inTauri) return;
  await Promise.all([getCurrentWindow().setShadow(on), holdEffect(!on)]);
}

export async function showWindow() {
  if (inTauri) await getCurrentWindow().show();
}
