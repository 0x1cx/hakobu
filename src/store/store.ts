import { create } from "zustand";
import type { Me, Torrent } from "../api";

export type Screen = "downloads" | "add" | "cloud" | "settings" | "signin";
export type Wallpaper = "scene" | "image" | "none";
export type MascotState = "idle" | "downloading" | "done" | "error" | "sleeping";
export type NativeEffect = "mica" | "acrylic" | "none";
export type IntroPhase = "playing" | "leaving" | "off";
export type Confirm = { title: string; name?: string; text: string; action: string; run: () => void };

type State = {
  screen: Screen;
  wallpaper: Wallpaper;
  imageUrl: string;
  mascot: MascotState | "auto";
  kaomoji: boolean;
  effect: NativeEffect;
  review: boolean;
  introOn: boolean;
  intro: IntroPhase;
  selectedId: number;
  source: "fixtures" | "account";
  signedIn: boolean | null;
  loaded: boolean;
  torrents: Torrent[];
  me: Me | null;
  added: number[];
  api: { ok: boolean; detail: string } | null;
  notice: { text: string; color: string } | null;
  confirm: Confirm | null;
  dropping: boolean;
  seed: 1 | 2 | 3;
  zip: boolean;
  set: (patch: Partial<State>) => void;
};

// Review-only URL switches, e.g. ?screen=settings&review=0, for screenshots in a plain browser.
const params = new URLSearchParams(location.search);
const screens: Screen[] = ["downloads", "add", "cloud", "settings", "signin"];
const startScreen = screens.find((s) => s === params.get("screen")) ?? "downloads";
// A ?screen= switch means a screenshot run, so the intro is skipped there too.
const playIntro = !matchMedia("(prefers-reduced-motion: reduce)").matches && !params.has("screen");

export const useStore = create<State>((set) => ({
  screen: startScreen,
  wallpaper: "scene",
  imageUrl: "",
  mascot: "auto",
  kaomoji: true,
  effect: "mica",
  review: params.get("review") !== "0",
  introOn: true,
  intro: playIntro ? "playing" : "off",
  selectedId: 102,
  // Outside the app window (a plain browser) there is no account, only the sample data.
  source: "__TAURI_INTERNALS__" in window ? "account" : "fixtures",
  signedIn: null,
  loaded: false,
  torrents: [],
  me: null,
  added: [],
  api: null,
  notice: null,
  confirm: null,
  dropping: false,
  seed: 1,
  zip: false,
  set: (patch) => set(patch),
}));
