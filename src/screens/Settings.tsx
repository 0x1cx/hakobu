import { useRef, type ReactNode } from "react";
import { getCurrentWindow, Effect } from "@tauri-apps/api/window";
import { Tile } from "../components/Tile";
import { AsciiBar } from "../components/AsciiBar";
import { useStore, type MascotState, type NativeEffect, type Wallpaper } from "../store/store";
import { status } from "../status";
import { invoke } from "@tauri-apps/api/core";
import { errorText, inTauri, notify } from "../api";
import { changeDir, openDir, setConnections } from "../downloads";

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 28 }}>
      <span style={{ width: 84, flexShrink: 0, color: "var(--cyan)" }}>{label}</span>
      {children}
    </div>
  );
}

function Group({ tag, children }: { tag: string; children: ReactNode }) {
  return (
    <Tile tag={tag} style={{ padding: "22px 18px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
      {children}
    </Tile>
  );
}

function Check({ on, label, onToggle }: { on: boolean; label: string; onToggle?: () => void }) {
  return (
    <button role="checkbox" aria-checked={on} onClick={onToggle} style={{ display: "flex", gap: 8, padding: 0, border: 0, background: "transparent", color: "var(--text)", fontSize: 12.5, textAlign: "left" }}>
      <span style={{ color: on ? "var(--accent)" : "var(--muted)", fontWeight: 700 }}>{on ? "[x]" : "[ ]"}</span>
      <span className={on ? undefined : "muted"}>{label}</span>
    </button>
  );
}

function Choice<T extends string>({ options, value, onPick }: { options: [T, string][]; value: T; onPick: (v: T) => void }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {options.map(([v, label]) => (
        <button key={v} className={v === value ? "btn on" : "btn"} onClick={() => onPick(v)}>{label}</button>
      ))}
    </div>
  );
}

function applyEffect(effect: NativeEffect) {
  if (!inTauri) return;
  const win = getCurrentWindow();
  if (effect === "none") win.clearEffects();
  else win.setEffects({ effects: [effect === "mica" ? Effect.Mica : Effect.Acrylic] });
}

function Stepper({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <button className="btn" aria-label="Less" disabled={value <= min} onClick={() => onChange(value - 1)}>-</button>
      <span style={{ width: 28, textAlign: "center", fontWeight: 700 }}>{value}</span>
      <button className="btn" aria-label="More" disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
    </span>
  );
}

const accents = ["#c4a7ff", "#f7a8d0", "#7dcfff", "#9ece6a"];

export function Settings() {
  const kaomoji = useStore((s) => s.kaomoji);
  const introOn = useStore((s) => s.introOn);
  const signedIn = useStore((s) => s.signedIn);
  const set = useStore((s) => s.set);
  const wallpaper = useStore((s) => s.wallpaper);
  const imageUrl = useStore((s) => s.imageUrl);
  const effect = useStore((s) => s.effect);
  const source = useStore((s) => s.source);
  const mascot = useStore((s) => s.mascot);
  const file = useRef<HTMLInputElement>(null);
  const dl = useStore((s) => s.dl);
  const perFile = dl?.per_file ?? 8;
  const cap = dl?.cap ?? 16;

  const pickWallpaper = (w: Wallpaper) => {
    if (w === "image" && !imageUrl) return file.current?.click();
    set({ wallpaper: w });
  };

  const signOut = () =>
    set({
      confirm: {
        title: "sign out?",
        text: "this removes the key from this pc. the key itself keeps working until you reset it on the torbox settings page.",
        action: "sign out",
        run: async () => {
          try {
            if (inTauri) await invoke("clear_key");
            set({ signedIn: false, screen: "signin", torrents: [], me: null, added: [], api: null, loaded: false });
          } catch (e) {
            notify(errorText(e), "var(--red)");
          }
        },
      },
    });
  const sample = status("idle", true);

  return (
    <div className="scroll" style={{ flex: 1, minHeight: 0, margin: "0 -6px", padding: "10px 6px 4px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "24px 12px", alignItems: "start" }}>
        <Group tag="download folder">
          <div className="ellipsis" title={dl?.download_dir}>→ {dl?.download_dir ?? "Downloads"}</div>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn" onClick={changeDir}>change</button>
            <button className="btn" onClick={openDir}>open</button>
          </div>
        </Group>
        <Group tag="connections">
          <Line label="per file"><Stepper value={perFile} min={1} max={16} onChange={(v) => setConnections(v, cap)} /></Line>
          <Line label="total cap"><Stepper value={cap} min={1} max={64} onChange={(v) => setConnections(perFile, v)} /></Line>
          <span className="muted">files past the cap wait their turn · per file applies to new downloads</span>
        </Group>
        <Group tag="wallpaper">
          <Choice options={[["scene", "scene"], ["image", "own image"], ["none", "none"]]} value={wallpaper} onPick={pickWallpaper} />
          {wallpaper === "image" && <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => file.current?.click()}>pick another image</button>}
          <span className="muted">none shows the blurred desktop through the glass</span>
          <input
            ref={file}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) set({ imageUrl: URL.createObjectURL(f), wallpaper: "image" });
            }}
          />
        </Group>
        <Group tag="window effect">
          <Choice options={[["mica", "mica"], ["acrylic", "acrylic"], ["none", "none"]]} value={effect} onPick={(e) => { set({ effect: e }); applyEffect(e); }} />
          <span className="muted">acrylic blurs the windows behind and may lag while dragging</span>
        </Group>
        <Group tag="glass">
          <Line label="blur"><span><AsciiBar pct={50} color="var(--accent)" /> 20px</span></Line>
          <Line label="dim"><span><AsciiBar pct={30} color="var(--accent)" /> 30%</span></Line>
        </Group>
        <Group tag="startup intro">
          <Check on={introOn} label="play the intro at start" onToggle={() => set({ introOn: !introOn })} />
          <span className="muted">skipped when windows asks for reduced motion</span>
          <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => set({ intro: "playing" })}>replay intro</button>
        </Group>
        <Group tag="kaomoji">
          <Check on={kaomoji} label="kaomoji in status text" onToggle={() => set({ kaomoji: !kaomoji })} />
          <span className="muted">e.g. <span style={{ color: "var(--pink)" }}>{sample.kao}</span> {sample.text}</span>
        </Group>
        <Group tag="accent">
          <div style={{ display: "flex", gap: 8 }}>
            {accents.map((c, i) => (
              <button key={c} aria-label={`Accent ${c}`} style={{ width: 40, height: 24, borderRadius: 6, background: c, border: i === 0 ? "2px solid var(--text)" : "1px solid var(--line)" }} />
            ))}
          </div>
        </Group>
        <Group tag="theme">
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn on">tokyo night</button>
            <button className="btn">catppuccin mocha</button>
          </div>
        </Group>
        <Group tag="magnet links">
          <Check on={false} label="open magnet: links in this app" />
          <span className="muted">takes magnet: links away from any torrent app you have installed</span>
        </Group>
        <Group tag="account">
          <Line label="status">{signedIn === false ? <span className="muted">● not signed in</span> : <span style={{ color: "var(--green)" }}>● signed in</span>}</Line>
          <Line label="key"><span className="muted">kept in the windows credential store</span></Line>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn" onClick={() => set({ screen: "signin" })}>sign in again</button>
            <button className="btn danger" onClick={signOut}>sign out</button>
          </div>
        </Group>
        <Group tag="about">
          <Line label="app">torbox client 0.1.0</Line>
          <Line label="shell">tauri 2 + rust</Line>
          <span className="muted">unofficial client, not affiliated with TorBox</span>
          <span className="muted">source-available, free for noncommercial use</span>
        </Group>
        <Group tag="preview · temporary">
          <Line label="data"><Choice options={[["fixtures", "sample"], ["account", "account"]]} value={source} onPick={(v) => set(v === "account" && !signedIn ? { source: v, screen: "signin" } : { source: v })} /></Line>
          <Line label="mascot"><Choice options={(["auto", "idle", "downloading", "done", "error", "sleeping"] as (MascotState | "auto")[]).map((m) => [m, m])} value={mascot} onPick={(m) => set({ mascot: m })} /></Line>
          <span className="muted">sample data and a fixed mascot face, for looking at the design</span>
        </Group>
      </div>
    </div>
  );
}
