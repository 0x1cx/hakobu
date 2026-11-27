import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { getCurrentWindow, Effect } from "@tauri-apps/api/window";
import { useStore, type Accent, type NativeEffect, type Theme, type Wallpaper } from "./store/store";
import { errorText, inTauri, notify } from "./api";

// Both themes fill the same token names, so components only ever use var(--name).
const themes: Record<Theme, { tokens: Record<string, string>; accents: Record<Accent, string> }> = {
  "tokyo-night": {
    tokens: { bg: "#1a1b26", "bg-deep": "#0f0f1a", base: "#16162e", text: "#c0caf5", muted: "#b4bce0", faint: "#565f89", "on-accent": "#1a1b26", pink: "#f7a8d0", cyan: "#7dcfff", blue: "#8fb3ff", green: "#9ece6a", yellow: "#e0af68", orange: "#ff9e64", red: "#ff8fa3", chip: "#24253a" },
    accents: { violet: "#c4a7ff", pink: "#f7a8d0", cyan: "#7dcfff", green: "#9ece6a" },
  },
  "catppuccin-mocha": {
    tokens: { bg: "#1e1e2e", "bg-deep": "#11111b", base: "#181825", text: "#cdd6f4", muted: "#bac2de", faint: "#6c7086", "on-accent": "#1e1e2e", pink: "#f5c2e7", cyan: "#89dceb", blue: "#89b4fa", green: "#a6e3a1", yellow: "#f9e2af", orange: "#fab387", red: "#f38ba8", chip: "#313244" },
    accents: { violet: "#cba6f7", pink: "#f5c2e7", cyan: "#89dceb", green: "#a6e3a1" },
  },
};

export const themeNames: [Theme, string][] = [["tokyo-night", "tokyo night"], ["catppuccin-mocha", "catppuccin mocha"]];
export const accentNames: Accent[] = ["violet", "pink", "cyan", "green"];
export const accentColor = (theme: Theme, accent: Accent) => themes[theme].accents[accent];

// Mirror of SettingsView in src-tauri/src/commands.rs.
type Look = { wallpaper: string; image: string | null; effect: string; blur: number; dim: number; theme: string; accent: string; kaomoji: boolean; intro: boolean };
export type SettingsView = { download_dir: string; per_file: number; cap: number; look: Look; image_path: string | null; magnet_handler: boolean; close_to_tray: boolean; notifications: boolean; mica: boolean; acrylic: boolean };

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
    theme: one<Theme>(s.look.theme, ["tokyo-night", "catppuccin-mocha"], "tokyo-night"),
    accent: one<Accent>(s.look.accent, accentNames, "violet"),
    kaomoji: s.look.kaomoji,
    introOn: s.look.intro,
    magnetHandler: s.magnet_handler,
    closeToTray: s.close_to_tray,
    notifications: s.notifications,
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
  for (const [k, v] of Object.entries(themes[theme].tokens)) root.setProperty(`--${k}`, v);
  root.setProperty("--accent", accentColor(theme, accent));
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
