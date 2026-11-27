import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { Wallpaper } from "./components/Wallpaper";
import { TopBar } from "./components/TopBar";
import { Intro } from "./components/Intro";
import { Downloads } from "./screens/Downloads";
import { Add } from "./screens/Add";
import { Cloud } from "./screens/Cloud";
import { Settings } from "./screens/Settings";
import { SignIn } from "./screens/SignIn";
import { useStore } from "./store/store";
import { addFiles, inTauri, startPolling } from "./api";
import { growWindow, showWindow, shrinkWindow } from "./window";

const screens = { downloads: Downloads, add: Add, cloud: Cloud, settings: Settings, signin: SignIn };

function ConfirmBox() {
  const confirm = useStore((s) => s.confirm);
  const set = useStore((s) => s.set);
  if (!confirm) return null;
  const close = () => set({ confirm: null });
  return (
    <div style={{ position: "absolute", inset: 0, zIndex: 20, display: "grid", placeItems: "center", background: "rgba(15, 15, 26, 0.45)" }} onClick={close}>
      <div className="glass" role="dialog" aria-label={confirm.title} style={{ width: 420, padding: "26px 22px 18px", display: "flex", flexDirection: "column", gap: 10 }} onClick={(e) => e.stopPropagation()}>
        <div className="tag">{confirm.title}</div>
        {confirm.name && <div className="ellipsis" style={{ fontWeight: 700 }}>{confirm.name}</div>}
        <div className="muted">{confirm.text}</div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, marginTop: 6 }}>
          <button className="btn" autoFocus onClick={close}>keep</button>
          <button className="btn danger" onClick={() => { close(); confirm.run(); }}>{confirm.action}</button>
        </div>
      </div>
    </div>
  );
}

function Notice() {
  const notice = useStore((s) => s.notice);
  if (!notice) return null;
  return (
    <div className="glass" role="status" style={{ position: "absolute", left: "50%", bottom: 26, transform: "translateX(-50%)", zIndex: 30, maxWidth: 640, padding: "8px 14px", color: notice.color, background: "rgba(26, 27, 38, 0.9)" }}>
      {notice.text}
    </div>
  );
}

function DropHint() {
  const dropping = useStore((s) => s.dropping);
  if (!dropping) return null;
  return (
    <div style={{ position: "absolute", inset: 14, zIndex: 25, display: "grid", placeItems: "center", border: "1px dashed var(--accent)", borderRadius: 14, background: "rgba(15, 15, 26, 0.55)", pointerEvents: "none" }}>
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

  // The intro plays in a small window; it grows to full size when the intro ends or is skipped.
  const shown = useRef(false);
  const small = useRef(false);
  useEffect(() => {
    if (!shown.current) {
      shown.current = true;
      small.current = intro === "playing";
      showWindow(small.current);
    } else if (intro === "playing" && !small.current) {
      small.current = true;
      shrinkWindow();
    } else if (intro !== "playing" && small.current) {
      small.current = false;
      growWindow();
    }
  }, [intro]);

  // First run, or a cleared key: go to sign-in. The intro plays meanwhile.
  useEffect(() => {
    if (!inTauri) return;
    const set = useStore.getState().set;
    invoke<boolean>("has_key").then(
      (has) => set(has ? { signedIn: true } : { signedIn: false, screen: "signin" }),
      () => set({ signedIn: false, screen: "signin" }),
    );
  }, []);

  useEffect(() => {
    if (source === "account" && signedIn) return startPolling();
  }, [source, signedIn]);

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
    <div style={{ position: "relative", height: "100%", overflow: "hidden" }}>
      <Wallpaper />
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
