import type { ReactNode } from "react";
import { Tile } from "../components/Tile";
import { AsciiBar } from "../components/AsciiBar";
import { useStore, type Wallpaper } from "../store/store";
import { status } from "../status";
import { invoke } from "@tauri-apps/api/core";
import { errorText, inTauri, notify } from "../api";
import { changeDir, openDir, setConnections } from "../downloads";
import { accentColor, accentNames, fromView, themeNames, type SettingsView } from "../look";

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 28 }}>
      <span style={{ width: 84, flexShrink: 0, color: "var(--cyan)" }}>{label}</span>
      {children}
    </div>
  );
}

// The gap leaves room for the tag that sits on each tile's top border.
const column = { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 24 } as const;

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

function Choice<T extends string>({ options, value, onPick, off = [] }: { options: [T, string][]; value: T; onPick: (v: T) => void; off?: T[] }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {options.map(([v, label]) => (
        <button key={v} className={v === value ? "btn on" : "btn"} disabled={off.includes(v)} style={off.includes(v) ? { opacity: 0.45, cursor: "default" } : undefined} onClick={() => onPick(v)}>{label}</button>
      ))}
    </div>
  );
}

// The ASCII bar is the slider; an invisible range input on top of it takes the mouse and the arrow keys.
function Slider({ label, value, max, unit, onChange }: { label: string; value: number; max: number; unit: string; onChange: (v: number) => void }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span className="slider">
        <AsciiBar pct={(value / max) * 100} color="var(--accent)" />
        <input type="range" aria-label={label} min={0} max={max} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      </span>
      <span style={{ width: 40 }}>{value}{unit}</span>
    </span>
  );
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

// Commands that change a setting in Rust and answer with all the settings. Only the fields the
// command changed are taken, so a look change that is still waiting to be saved is not undone.
async function settingsCall(cmd: "pick_wallpaper" | "set_magnet_handler" | "set_behavior", args?: Record<string, unknown>) {
  if (!inTauri) return notify("this needs the app window", "var(--yellow)");
  try {
    const v = fromView(await invoke<SettingsView>(cmd, args));
    const { imageUrl, set } = useStore.getState();
    if (cmd === "set_magnet_handler") set({ magnetHandler: v.magnetHandler });
    else if (cmd === "set_behavior") set({ closeToTray: v.closeToTray, notifications: v.notifications });
    else if (v.imageUrl !== imageUrl) set({ imageUrl: v.imageUrl, wallpaper: "image" });
  } catch (e) {
    notify(errorText(e), "var(--red)");
  }
}

export function Settings() {
  const kaomoji = useStore((s) => s.kaomoji);
  const introOn = useStore((s) => s.introOn);
  const signedIn = useStore((s) => s.signedIn);
  const set = useStore((s) => s.set);
  const wallpaper = useStore((s) => s.wallpaper);
  const imageUrl = useStore((s) => s.imageUrl);
  const effect = useStore((s) => s.effect);
  const effects = useStore((s) => s.effects);
  const blur = useStore((s) => s.blur);
  const dim = useStore((s) => s.dim);
  const theme = useStore((s) => s.theme);
  const accent = useStore((s) => s.accent);
  const magnetHandler = useStore((s) => s.magnetHandler);
  const closeToTray = useStore((s) => s.closeToTray);
  const notifications = useStore((s) => s.notifications);
  const dl = useStore((s) => s.dl);
  const perFile = dl?.per_file ?? 16;
  const cap = dl?.cap ?? 64;

  const pickWallpaper = (w: Wallpaper) => {
    if (w === "image" && !imageUrl) return settingsCall("pick_wallpaper");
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
      {/* Three columns that each stack their own tiles, so a short tile leaves no hole beside a tall one. */}
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        <div style={column}>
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
        <Group tag="magnet links">
          <Check on={magnetHandler} label="open magnet: links in this app" onToggle={() => settingsCall("set_magnet_handler", { on: !magnetHandler })} />
          <span className="muted">takes magnet: links away from any torrent app you have installed · turning it off gives them back</span>
          {magnetHandler && (
            <>
              <span className="muted">if links still open another app, pick torbox client for magnet in windows default apps</span>
              <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => inTauri && invoke("open_default_apps").catch((e) => notify(errorText(e), "var(--red)"))}>windows default apps</button>
            </>
          )}
        </Group>
        <Group tag="account">
          <Line label="status">{signedIn ? <span style={{ color: "var(--green)" }}>● signed in</span> : <span className="muted">{signedIn === false ? "● not signed in" : "● not checked, sample data"}</span>}</Line>
          <Line label="key"><span className="muted">kept in the windows credential store</span></Line>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn" onClick={() => set({ screen: "signin" })}>sign in again</button>
            <button className="btn danger" onClick={signOut}>sign out</button>
          </div>
        </Group>
        </div>
        <div style={column}>
        <Group tag="wallpaper">
          <Choice options={[["scene", "scene"], ["image", "own image"], ["none", "none"]]} value={wallpaper} onPick={pickWallpaper} />
          {wallpaper === "image" && <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => settingsCall("pick_wallpaper")}>pick another image</button>}
          <span className="muted">none shows the blurred desktop through the glass · a picked image is copied into the app folder</span>
        </Group>
        <Group tag="window effect">
          <Choice options={[["mica", "mica"], ["acrylic", "acrylic"], ["none", "none"]]} value={effect} off={(["mica", "acrylic"] as const).filter((e) => !effects[e])} onPick={(e) => set({ effect: e })} />
          <span className="muted">{effects.mica ? "acrylic blurs the windows behind and may lag while dragging" : "mica needs windows 11; without an effect the scene shows instead of a clear window"}</span>
        </Group>
        <Group tag="glass">
          <Line label="blur"><Slider label="Panel blur" value={blur} max={40} unit="px" onChange={(v) => set({ blur: v })} /></Line>
          <Line label="dim"><Slider label="Wallpaper dim" value={dim} max={80} unit="%" onChange={(v) => set({ dim: v })} /></Line>
          <span className="muted">blur is for the panels; windows fixes the strength of the native one</span>
        </Group>
        <Group tag="accent">
          <div style={{ display: "flex", gap: 8 }}>
            {accentNames.map((a) => (
              <button key={a} aria-label={`Accent ${a}`} aria-pressed={a === accent} onClick={() => set({ accent: a })} style={{ width: 40, height: 24, borderRadius: 6, background: accentColor(theme, a), border: a === accent ? "2px solid var(--text)" : "1px solid var(--line)" }} />
            ))}
          </div>
        </Group>
        <Group tag="theme">
          <Choice options={themeNames} value={theme} onPick={(t) => set({ theme: t })} />
        </Group>
        </div>
        <div style={column}>
        <Group tag="closing the window">
          <Choice options={[["tray", "keep downloading in the tray"], ["quit", "always quit"]]} value={closeToTray ? "tray" : "quit"} onPick={(v) => settingsCall("set_behavior", { closeToTray: v === "tray", notifications })} />
          <span className="muted">with nothing downloading, closing always quits · the tray icon shows the speed and can pause, resume or quit</span>
        </Group>
        <Group tag="notifications">
          <Check on={notifications} label="notify when a torrent is saved or a download fails" onToggle={() => settingsCall("set_behavior", { closeToTray, notifications: !notifications })} />
          <span className="muted">not while the window is in front</span>
        </Group>
        <Group tag="startup intro">
          <Check on={introOn} label="play the intro at start" onToggle={() => set({ introOn: !introOn })} />
          <span className="muted">skipped when windows asks for reduced motion</span>
          <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => set({ intro: "playing" })}>replay intro</button>
        </Group>
        <Group tag="kaomoji">
          <Check on={kaomoji} label="kaomoji in status text" onToggle={() => set({ kaomoji: !kaomoji })} />
          <span className="muted">e.g. <span style={{ color: "var(--accent)" }}>{sample.kao}</span> {sample.text}</span>
        </Group>
        <Group tag="about">
          <Line label="app">torbox client 0.1.0</Line>
          <Line label="shell">tauri 2 + rust</Line>
          <span className="muted">unofficial client, not affiliated with TorBox</span>
          <span className="muted">source-available, free for noncommercial use</span>
        </Group>
        </div>
      </div>
    </div>
  );
}
