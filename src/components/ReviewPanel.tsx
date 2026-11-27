// Temporary switches for reviewing the look. Remove once the look is approved.
import { useEffect, useRef } from "react";
import { getCurrentWindow, Effect } from "@tauri-apps/api/window";
import { useStore, type MascotState, type NativeEffect, type Wallpaper } from "../store/store";

const inTauri = "__TAURI_INTERNALS__" in window;

function applyEffect(effect: NativeEffect) {
  if (!inTauri) return;
  const win = getCurrentWindow();
  if (effect === "none") win.clearEffects();
  else win.setEffects({ effects: [effect === "mica" ? Effect.Mica : Effect.Acrylic] });
}

function Choice<T extends string>({ label, options, value, onPick }: { label: string; options: T[]; value: T; onPick: (v: T) => void }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <span style={{ width: 70, color: "var(--cyan)" }}>{label}</span>
      {options.map((o) => (
        <button key={o} className={o === value ? "btn on" : "btn"} style={{ height: 24, padding: "0 8px" }} onClick={() => onPick(o)}>{o}</button>
      ))}
    </div>
  );
}

export function ReviewPanel() {
  const s = useStore();
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") useStore.getState().set({ review: !useStore.getState().review });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!s.review) return null;

  const pickWallpaper = (w: Wallpaper) => {
    s.set({ wallpaper: w });
    if (w === "image" && !s.imageUrl) file.current?.click();
  };

  return (
    <div className="glass" style={{ position: "absolute", right: 26, bottom: 26, zIndex: 10, padding: "22px 14px 12px", display: "flex", flexDirection: "column", gap: 6, fontSize: 12, background: "rgba(26, 27, 38, 0.9)" }}>
      <div className="tag">review · temporary · F2 hides</div>
      <Choice label="wallpaper" options={["scene", "image", "none"] as Wallpaper[]} value={s.wallpaper} onPick={pickWallpaper} />
      <Choice label="effect" options={["mica", "acrylic", "none"] as NativeEffect[]} value={s.effect} onPick={(e) => { s.set({ effect: e }); applyEffect(e); }} />
      <Choice label="mascot" options={["auto", "idle", "downloading", "done", "error", "sleeping"] as (MascotState | "auto")[]} value={s.mascot} onPick={(m) => s.set({ mascot: m })} />
      <Choice label="kaomoji" options={["on", "off"]} value={s.kaomoji ? "on" : "off"} onPick={(k) => s.set({ kaomoji: k === "on" })} />
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ width: 70, color: "var(--cyan)" }}>intro</span>
        <button className="btn" style={{ height: 24, padding: "0 8px" }} onClick={() => s.set({ intro: "playing" })}>replay intro</button>
      </div>
      <Choice label="data" options={["fixtures", "account"]} value={s.source} onPick={(v) => s.set(v === "fixtures" ? { source: v, screen: s.screen === "signin" ? "downloads" : s.screen } : { source: v, screen: s.signedIn ? s.screen : "signin" })} />
      <Choice label="screen" options={["app", "sign-in"]} value={s.screen === "signin" ? "sign-in" : "app"} onPick={(v) => s.set({ screen: v === "sign-in" ? "signin" : "downloads" })} />
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) s.set({ imageUrl: URL.createObjectURL(f), wallpaper: "image" });
        }}
      />
      {s.wallpaper === "image" && <button className="btn" style={{ height: 24, alignSelf: "flex-start" }} onClick={() => file.current?.click()}>pick another image</button>}
    </div>
  );
}
