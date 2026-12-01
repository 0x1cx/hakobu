import { create } from "zustand";
import type { Me, Torrent } from "../api";
import type { Entry, Job, Pick, DlSettings } from "../downloads";

export type Screen = "downloads" | "add" | "cloud" | "settings" | "signin";
export type Wallpaper = "scene" | "image" | "none";
export type MascotState = "idle" | "downloading" | "done" | "error" | "sleeping";
export type NativeEffect = "mica" | "acrylic" | "none";
/** A key of `themes` in src/themes.ts. */
export type Theme = string;
/** A theme hue name such as "violet", or a "#rrggbb" color. */
export type Accent = string;
export type IntroPhase = "playing" | "leaving" | "off";
/** `check` adds a checkbox to the dialog; `run` gets its value. */
export type Confirm = { title: string; name?: string; text: string; action: string; check?: string; run: (checked: boolean) => void };

type State = {
  screen: Screen;
  wallpaper: Wallpaper;
  imageUrl: string;
  kaomoji: boolean;
  effect: NativeEffect;
  /** Which native effects this Windows version can draw. */
  effects: { mica: boolean; acrylic: boolean };
  blur: number;
  dim: number;
  theme: Theme;
  accent: Accent;
  magnetHandler: boolean;
  /** Closing the window while downloading keeps the app in the tray; off means closing always quits. */
  closeToTray: boolean;
  notifications: boolean;
  checkUpdates: boolean;
  /** The text in the add bar on the Downloads screen. A clicked magnet: link lands here. */
  prompt: string;
  introOn: boolean;
  intro: IntroPhase;
  selectedId: number;
  source: "fixtures" | "account";
  signedIn: boolean | null;
  loaded: boolean;
  torrents: Torrent[];
  me: Me | null;
  added: number[];
  jobs: Job[];
  today: number;
  journal: Entry[];
  picks: Pick[];
  dl: DlSettings | null;
  api: { ok: boolean; detail: string } | null;
  notice: { text: string; color: string } | null;
  confirm: Confirm | null;
  dropping: boolean;
  seed: 1 | 2 | 3;
  zip: boolean;
  set: (patch: Partial<State>) => void;
};

// URL switch for screenshots in a plain browser, e.g. ?screen=settings.
const params = new URLSearchParams(location.search);
const screens: Screen[] = ["downloads", "add", "cloud", "settings", "signin"];
const startScreen = screens.find((s) => s === params.get("screen")) ?? "downloads";
// A ?screen= switch means a screenshot run, so the intro is skipped there too.
// ?sample keeps the app window on the sample data and away from the stored key and the API.
export const sampleOnly = params.has("sample");
const playIntro = !matchMedia("(prefers-reduced-motion: reduce)").matches && !params.has("screen");

/** What "reset look" in Settings goes back to; the same as the Rust defaults. */
export const lookDefaults: { wallpaper: Wallpaper; effect: NativeEffect; blur: number; dim: number; theme: Theme; accent: Accent } = { wallpaper: "scene", effect: "mica", blur: 20, dim: 30, theme: "tokyo-night", accent: "violet" };

export const useStore = create<State>((set) => ({
  screen: startScreen,
  ...lookDefaults,
  imageUrl: "",
  kaomoji: true,
  effects: { mica: true, acrylic: true },
  magnetHandler: false,
  closeToTray: true,
  notifications: true,
  checkUpdates: true,
  prompt: "",
  introOn: true,
  intro: playIntro ? "playing" : "off",
  selectedId: 102,
  // Outside the app window (a plain browser) there is no account, only the sample data.
  source: "__TAURI_INTERNALS__" in window && !sampleOnly ? "account" : "fixtures",
  signedIn: null,
  loaded: false,
  torrents: [],
  me: null,
  added: [],
  jobs: [],
  today: 0,
  journal: [],
  picks: [],
  dl: null,
  api: null,
  notice: null,
  confirm: null,
  dropping: false,
  seed: 1,
  zip: false,
  set: (patch) => set(patch),
}));
