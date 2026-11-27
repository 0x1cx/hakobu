import { getCurrentWindow } from "@tauri-apps/api/window";
import { LogicalPosition, LogicalSize } from "@tauri-apps/api/dpi";
import { inTauri } from "./api";

// The intro plays in a small window that grows to the full size when it ends.
// tauri.conf.json opens the window hidden at the small size, centered.
const SMALL = { w: 520, h: 320 };
const FULL = { w: 1280, h: 800 };
const MIN = new LogicalSize(1000, 640);
const ease = (t: number) => 1 - (1 - t) ** 5;

async function resize(w: number, h: number, ms: number) {
  const win = getCurrentWindow();
  const scale = await win.scaleFactor();
  const pos = (await win.outerPosition()).toLogical(scale);
  const outer = (await win.outerSize()).toLogical(scale);
  const inner = (await win.innerSize()).toLogical(scale);
  // Grow around the current center; the invisible resize border is part of the outer size.
  const cx = pos.x + outer.width / 2;
  const cy = pos.y + outer.height / 2;
  const bw = outer.width - inner.width;
  const bh = outer.height - inner.height;
  const start = performance.now();
  for (;;) {
    const t = ms ? Math.min(1, (performance.now() - start) / ms) : 1;
    const cw = inner.width + (w - inner.width) * ease(t);
    const ch = inner.height + (h - inner.height) * ease(t);
    await win.setSize(new LogicalSize(cw, ch));
    await win.setPosition(new LogicalPosition(Math.round(cx - (cw + bw) / 2), Math.round(cy - (ch + bh) / 2)));
    if (t === 1) return;
    await new Promise(requestAnimationFrame);
  }
}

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

export async function growWindow(ms = 420) {
  if (!inTauri) return;
  const win = getCurrentWindow();
  if (!(await win.isMaximized())) await resize(FULL.w, FULL.h, ms);
  await win.setMinSize(MIN);
}
