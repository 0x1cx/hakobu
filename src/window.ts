import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { LogicalSize } from "@tauri-apps/api/dpi";
import { inTauri } from "./api";

// The intro plays in a small window that grows to the full size when it ends.
// tauri.conf.json opens the window hidden at the small size, centered.
const SMALL = { w: 520, h: 320 };
export const FULL = { w: 1280, h: 800 };
const MIN = new LogicalSize(1000, 640);

// Rust moves and resizes the window in one step per frame, around its center.
const resize = (width: number, height: number, ms: number) => invoke("resize_window", { width, height, ms });

/** First call at startup: show the window, small when the intro plays, full size otherwise. */
export async function showWindow(intro: boolean) {
  if (!inTauri) return;
  if (!intro) await growWindow(0);
  await getCurrentWindow().show();
}

export async function shrinkWindow() {
  if (!inTauri || (await getCurrentWindow().isMaximized())) return;
  await getCurrentWindow().setMinSize(null);
  await resize(SMALL.w, SMALL.h, 0);
}

export async function growWindow(ms = 520) {
  if (!inTauri) return;
  const win = getCurrentWindow();
  if (!(await win.isMaximized())) await resize(FULL.w, FULL.h, ms);
  await win.setMinSize(MIN);
}
