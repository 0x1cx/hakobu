import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { getCurrentWindow, Effect } from "@tauri-apps/api/window";
import { useStore, type Accent, type NativeEffect, type Theme, type Wallpaper } from "./store/store";
import { errorText, inTauri, notify } from "./api";
import { hues, themes, type Hue } from "./themes";

// Saved accent: a theme hue name, which follows the theme, or a "#rrggbb" color, which stays fixed.
const isHex = (v: string) => /^#[0-9a-f]{6}$/i.test(v);
export const accentColor = (theme: Theme, accent: Accent) => (isHex(accent) ? accent : (themes[theme] ?? themes["tokyo-night"]).colors[accent as Hue]);

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Text color on an accent fill: the theme's darkest tone or white, whichever contrasts more. */
export function onAccent(accent: string, dark: string) {
  const l = luminance(accent);
  return (l + 0.05) / (luminance(dark) + 0.05) >= 1.05 / (l + 0.05) ? dark : "#ffffff";
}

/** What the window really shows behind the panels; mirrors the fallbacks in Wallpaper.tsx. */
export function wallpaperMode(chosen: Wallpaper, effect: NativeEffect, effects: { mica: boolean; acrylic: boolean }) {
  // An effect this Windows cannot draw would leave a clear hole, so the scene shows instead.
  return chosen === "none" && effect !== "none" && !effectWorks(effect, effects) ? "scene" : chosen;
}

// Mirror of SettingsView in src-tauri/src/commands.rs.
type Look = { wallpaper: string; image: string | null; effect: string; blur: number; dim: number; theme: string; accent: string; kaomoji: boolean; intro: boolean };
export type SettingsView = { download_dir: string; per_file: number; cap: number; look: Look; image_path: string | null; magnet_handler: boolean; close_to_tray: boolean; notifications: boolean; check_updates: boolean; mica: boolean; acrylic: boolean };

// Values from the file are checked here; anything unknown falls back to the default.
const one = <T extends string>(v: string, list: readonly T[], fallback: T) => (list.includes(v as T) ? (v as T) : fallback);

/** Store fields from what Rust returns for the settings. */
export function fromView(s: SettingsView) {
  return {
    dl: { download_dir: s.download_dir, per_file: s.per_file, cap: s.cap },
    wallpaper: one<Wallpaper>(s.look.wallpaper, ["scene", "image", "none"], "scene"),
    imageUrl: s.image_path ? convertFileSrc(s.image_path) : "",
    effect: one<NativeEffect>(s.look.effect, ["mica", "acrylic", "none"], "mica"),
    blur: Math.min(40, s.look.blur),
    dim: Math.min(80, s.look.dim),
    theme: Object.prototype.hasOwnProperty.call(themes, s.look.theme) ? s.look.theme : "tokyo-night",
    accent: isHex(s.look.accent) ? s.look.accent.toLowerCase() : one<Hue>(s.look.accent, hues, "violet"),
    kaomoji: s.look.kaomoji,
    introOn: s.look.intro,
    magnetHandler: s.magnet_handler,
    closeToTray: s.close_to_tray,
    notifications: s.notifications,
    checkUpdates: s.check_updates,
    effects: { mica: s.mica, acrylic: s.acrylic },
  };
}

/** Whether the chosen native effect can be drawn here. */
export function effectWorks(effect: NativeEffect, effects: { mica: boolean; acrylic: boolean }) {
  return effect !== "none" && effects[effect];
}

// While held, the effect stays off whatever the setting says: the intro paints only a small part of the window.
let held = false;

export function applyEffect(effect: NativeEffect) {
  if (!inTauri) return Promise.resolve();
  const win = getCurrentWindow();
  if (held || !effectWorks(effect, useStore.getState().effects)) return win.clearEffects();
  return win.setEffects({ effects: [effect === "mica" ? Effect.Mica : Effect.Acrylic] });
}

export function holdEffect(hold: boolean) {
  held = hold;
  return applyEffect(useStore.getState().effect);
}

function applyTheme() {
  const { theme, accent, blur, dim } = useStore.getState();
  const root = document.documentElement.style;
  const { colors } = themes[theme] ?? themes["tokyo-night"];
  for (const [k, v] of Object.entries(colors)) root.setProperty(`--${k}`, v);
  const a = accentColor(theme, accent);
  root.setProperty("--accent", a);
  root.setProperty("--on-accent", onAccent(a, colors["bg-deep"]));
  root.setProperty("--blur", `${blur}px`);
  root.setProperty("--dim", `color-mix(in srgb, var(--bg-deep) ${dim}%, transparent)`);
}

let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    const s = useStore.getState();
    const look = { wallpaper: s.wallpaper, image: null, effect: s.effect, blur: s.blur, dim: s.dim, theme: s.theme, accent: s.accent, kaomoji: s.kaomoji, intro: s.introOn };
    invoke("set_look", { look }).catch((e) => notify(errorText(e), "var(--red)"));
  }, 300);
}

const saved = ["wallpaper", "effect", "blur", "dim", "theme", "accent", "kaomoji", "introOn"] as const;

/** Loads the saved settings before the first render, applies them, then saves every change. */
export async function loadLook() {
  if (inTauri) {
    try {
      const look = fromView(await invoke<SettingsView>("settings"));
      useStore.getState().set(look.introOn ? look : { ...look, intro: "off" });
      held = useStore.getState().intro === "playing";
      applyEffect(look.effect);
    } catch {
      // Defaults stay; the app still works.
    }
  }
  applyTheme();
  useStore.subscribe((s, prev) => {
    if (!saved.some((k) => s[k] !== prev[k])) return;
    applyTheme();
    if (s.effect !== prev.effect) applyEffect(s.effect);
    if (inTauri) save();
  });
}
