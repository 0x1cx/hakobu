import { create } from "zustand";

export type Screen = "downloads" | "add" | "cloud" | "settings" | "signin";
export type Wallpaper = "scene" | "image" | "none";
export type MascotState = "idle" | "downloading" | "done" | "error" | "sleeping";
export type NativeEffect = "mica" | "acrylic" | "none";
export type IntroPhase = "playing" | "leaving" | "off";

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
  set: (patch) => set(patch),
}));
