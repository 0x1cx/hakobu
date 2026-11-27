import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { listen } from "@tauri-apps/api/event";
import { Wallpaper } from "./components/Wallpaper";
import { TopBar } from "./components/TopBar";
import { Intro } from "./components/Intro";
import { Downloads } from "./screens/Downloads";
import { Add } from "./screens/Add";
import { Cloud } from "./screens/Cloud";
import { Settings } from "./screens/Settings";
import { SignIn } from "./screens/SignIn";
import { sampleOnly, useStore } from "./store/store";
import { addFiles, inTauri, notify, startPolling } from "./api";
import { GROW_MS, OPENING, setChrome, showWindow, watchMaximized } from "./window";
import { startLocal } from "./downloads";
import type { Confirm } from "./store/store";

const screens = { downloads: Downloads, add: Add, cloud: Cloud, settings: Settings, signin: SignIn };

function ConfirmBox() {
  const confirm = useStore((s) => s.confirm);
  return confirm ? <ConfirmDialog key={`${confirm.title} ${confirm.name}`} confirm={confirm} /> : null;
}

function ConfirmDialog({ confirm }: { confirm: Confirm }) {
  const set = useStore((s) => s.set);
  const [checked, setChecked] = useState(false);
  const close = () => set({ confirm: null });
  return (
    <div style={{ position: "absolute", inset: 0, zIndex: 20, display: "grid", placeItems: "center", background: "color-mix(in srgb, var(--bg-deep) 45%, transparent)" }} onClick={close}>
      <div className="glass" role="dialog" aria-label={confirm.title} style={{ width: 420, padding: "26px 22px 18px", display: "flex", flexDirection: "column", gap: 10 }} onClick={(e) => e.stopPropagation()}>
        <div className="tag">{confirm.title}</div>
        {confirm.name && <div className="ellipsis" style={{ fontWeight: 700 }}>{confirm.name}</div>}
        <div className="muted">{confirm.text}</div>
        {confirm.check && (
          <button role="checkbox" aria-checked={checked} onClick={() => setChecked(!checked)} style={{ display: "flex", gap: 8, padding: 0, border: 0, background: "transparent", color: "var(--text)", fontSize: 12.5, textAlign: "left" }}>
            <span style={{ color: checked ? "var(--accent)" : "var(--muted)", fontWeight: 700 }}>{checked ? "[x]" : "[ ]"}</span>
            <span className={checked ? undefined : "muted"}>{confirm.check}</span>
          </button>
        )}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, marginTop: 6 }}>
          <button className="btn" autoFocus onClick={close}>keep</button>
          <button className="btn danger" onClick={() => { close(); confirm.run(checked); }}>{confirm.action}</button>
        </div>
      </div>
    </div>
  );
}

function Notice() {
  const notice = useStore((s) => s.notice);
  if (!notice) return null;
  return (
    <div className="glass" role="status" style={{ position: "absolute", left: "50%", bottom: 26, transform: "translateX(-50%)", zIndex: 30, maxWidth: 640, padding: "8px 14px", color: notice.color, background: "color-mix(in srgb, var(--bg) 90%, transparent)" }}>
      {notice.text}
    </div>
  );
}

function DropHint() {
  const dropping = useStore((s) => s.dropping);
  if (!dropping) return null;
  return (
    <div style={{ position: "absolute", inset: 14, zIndex: 25, display: "grid", placeItems: "center", border: "1px dashed var(--accent)", borderRadius: 14, background: "color-mix(in srgb, var(--bg-deep) 55%, transparent)", pointerEvents: "none" }}>
      <span style={{ color: "var(--accent)", fontWeight: 700 }}>drop .torrent files to send them to torbox</span>
    </div>
  );
}

export default function App() {
  const screen = useStore((s) => s.screen);
  const intro = useStore((s) => s.intro);
  const source = useStore((s) => s.source);
  const signedIn = useStore((s) => s.signedIn);
  const Screen = screens[screen];
  const ui = intro === "playing" ? "ui-wait" : intro === "leaving" ? "ui-in" : undefined;

  // The intro shows the page through a small opening (see window.ts). `settled` turns true once the opening
  // has grown to the whole window; only then do the native blur and the shadow come on.
  const closed = inTauri && intro === "playing";
  const [settled, setSettled] = useState(!closed);
  const shown = useRef(false);
  useEffect(() => {
    if (closed) return setSettled(false);
    const t = setTimeout(() => setSettled(true), GROW_MS + 40);
    return () => clearTimeout(t);
  }, [closed]);
  useEffect(() => {
    const ready = setChrome(settled);
    if (shown.current) return;
    shown.current = true;
    ready.then(showWindow, showWindow);
  }, [settled]);

  // The page rounds its own corners, except when it fills the screen. 8px is the radius Windows 11 gives
  // the window (round_corners in lib.rs), so the page and the native blur share one edge.
  const [maximized, setMaximized] = useState(false);
  useEffect(() => watchMaximized(setMaximized), []);
  const radius = maximized ? 0 : 8;

  // First run, or a cleared key: go to sign-in. The intro plays meanwhile.
  useEffect(() => {
    if (!inTauri) return;
    startLocal();
    if (sampleOnly) return;
    const set = useStore.getState().set;
    invoke<boolean>("has_key").then(
      (has) => set(has ? { signedIn: true } : { signedIn: false, screen: "signin" }),
      () => set({ signedIn: false, screen: "signin" }),
    );
  }, []);

  useEffect(() => {
    if (source === "account" && signedIn) return startPolling();
  }, [source, signedIn]);

  // A clicked magnet: link (checked in Rust) goes into the add bar. Nothing is sent until the user presses the button.
  useEffect(() => {
    if (!inTauri) return;
    const take = (prompt: string | null) => {
      if (!prompt) return;
      const { screen, set } = useStore.getState();
      set({ prompt, screen: screen === "signin" ? "signin" : "downloads" });
      notify("magnet link received · press send to torbox to add it", "var(--accent)");
    };
    invoke<string | null>("take_magnet").then(take, () => {});
    const off = listen<string>("magnet", (e) => take(e.payload));
    return () => {
      off.then((f) => f());
    };
  }, []);

  // Drag and drop anywhere: Tauri hands over file paths, Rust reads the files.
  useEffect(() => {
    if (!inTauri) return;
    const set = useStore.getState().set;
    const off = getCurrentWebview().onDragDropEvent((e) => {
      if (e.payload.type === "enter" || e.payload.type === "over") set({ dropping: true });
      else set({ dropping: false });
      if (e.payload.type === "drop") addFiles(e.payload.paths);
    });
    return () => {
      off.then((f) => f());
    };
  }, []);

  return (
    <div style={{ position: "relative", height: "100%", overflow: "hidden", clipPath: closed ? OPENING : `inset(0 0 round ${radius}px)`, transition: `clip-path ${GROW_MS}ms cubic-bezier(0.65, 0, 0.35, 1)` }}>
      <Wallpaper solid={!settled} />
      {intro !== "off" && <Intro />}
      <div className={ui} style={{ position: "relative", boxSizing: "border-box", height: "100%", padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
        <TopBar />
        <Screen />
      </div>
      <DropHint />
      <ConfirmBox />
      <Notice />
    </div>
  );
}
