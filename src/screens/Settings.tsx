import { useEffect, useState, type ReactNode } from "react";
import { Tile } from "../components/Tile";
import { AsciiBar } from "../components/AsciiBar";
import { lookDefaults, useStore, type Accent, type Theme, type Wallpaper } from "../store/store";
import { status } from "../status";
import { invoke } from "@tauri-apps/api/core";
import { errorText, inTauri, notify } from "../api";
import { changeDir, openDir, setConnections } from "../downloads";
import { accentColor, fromView, wallpaperMode, type SettingsView } from "../look";
import { hues, themes } from "../themes";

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
function Slider({ label, value, min = 0, max, unit = "", off = false, onChange }: { label: string; value: number; min?: number; max: number; unit?: string; off?: boolean; onChange: (v: number) => void }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 8, opacity: off ? 0.45 : undefined }}>
      <span className="slider">
        <AsciiBar pct={((value - min) / (max - min)) * 100} color="var(--accent)" />
        <input type="range" aria-label={label} min={min} max={max} step={1} value={value} disabled={off} style={off ? { cursor: "default" } : undefined} onChange={(e) => onChange(Number(e.target.value))} />
      </span>
      <span style={{ width: 40 }}>{value}{unit}</span>
    </span>
  );
}

// Accent swatch rows. "theme" offers the theme's own hues by name, so they follow the theme; the rest are fixed colors.
const palettes: Record<string, string[]> = {
  pastel: ["#c4a7ff", "#f9c6e0", "#a8e0ff", "#bfe6a8", "#f5dfa8", "#ffc9a8", "#ffb3c0", "#b3c8ff"],
  vivid: ["#8b5cf6", "#ec4899", "#06b6d4", "#22c55e", "#eab308", "#f97316", "#ef4444", "#3b82f6"],
  neon: ["#b026ff", "#ff2bd6", "#00f0ff", "#39ff14", "#faff00", "#ff7a00", "#ff1744", "#2979ff"],
  mono: ["#ffffff", "#d4d4d8", "#a1a1aa", "#71717a"],
};

const swatch = (color: string, on: boolean) => ({ width: 22, height: 22, padding: 0, borderRadius: "50%", border: "1px solid var(--line)", background: color, flexShrink: 0, boxShadow: on ? "0 0 0 2px var(--bg), 0 0 0 4px var(--text)" : undefined });

function AccentPicker({ theme, accent, onPick }: { theme: Theme; accent: Accent; onPick: (a: Accent) => void }) {
  const color = accentColor(theme, accent);
  const fixed = accent.startsWith("#");
  const [palette, setPalette] = useState(() => (fixed && Object.keys(palettes).find((p) => palettes[p].includes(accent))) || "theme");
  const [hex, setHex] = useState(color);
  useEffect(() => setHex(color), [color]);
  const row: string[] = palette === "theme" ? [...hues] : palettes[palette];
  // The custom swatch shows a picked color that is in no row, or a rainbow until there is one.
  const custom = fixed && !Object.values(palettes).some((p) => p.includes(accent));
  const typed = (v: string) => {
    setHex(v);
    const h = v.startsWith("#") ? v : `#${v}`;
    if (/^#[0-9a-f]{6}$/i.test(h)) onPick(h.toLowerCase());
  };
  return (
    <>
      <Choice options={(["theme", ...Object.keys(palettes)]).map((p) => [p, p] as [string, string])} value={palette} onPick={setPalette} />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "4px 2px" }}>
        {row.map((c) => (
          <button key={c} aria-label={`accent ${c}`} aria-pressed={c === accent} title={c} onClick={() => onPick(c)} style={swatch(palette === "theme" ? accentColor(theme, c) : c, c === accent)} />
        ))}
        {/* A native color input laid invisibly over a swatch, like the range input over the ASCII bar. */}
        <span className="slider" style={{ ...swatch(custom ? accent : "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)", custom), boxSizing: "border-box" }} title="any color">
          <input type="color" aria-label="pick any accent color" value={color} onChange={(e) => onPick(e.target.value.toLowerCase())} />
        </span>
      </div>
      <Line label="hex">
        <input className="input" aria-label="accent hex color" value={hex} maxLength={7} spellCheck={false} onChange={(e) => typed(e.target.value.trim())} style={{ height: 28, width: 96 }} />
        <span className="muted">{fixed ? "stays when the theme changes" : "follows the theme"}</span>
      </Line>
    </>
  );
}

function ThemeGrid({ theme, accent, onPick }: { theme: Theme; accent: Accent; onPick: (t: Theme) => void }) {
  return (
    <div className="scroll" style={{ height: 264, margin: "0 -6px", padding: "4px 6px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(112px, 1fr))", gap: 8 }}>
        {Object.entries(themes).map(([id, { name, colors: c }]) => (
          // Each card is drawn in its own theme's colors, so the literal colors here come from the theme data.
          <button key={id} aria-pressed={id === theme} onClick={() => onPick(id)} style={{ display: "flex", flexDirection: "column", gap: 5, padding: "8px 9px", borderRadius: 9, textAlign: "left", fontSize: 11, background: c.bg, color: c.text, border: id === theme ? "1px solid var(--accent)" : `1px solid color-mix(in srgb, ${c.text} 16%, transparent)`, boxShadow: id === theme ? "0 0 0 1px var(--accent)" : undefined }}>
            <span className="ellipsis" style={{ width: "100%" }}><span style={{ color: accentColor(id, accent) }}>❯</span> <span style={{ color: c.muted }}>hako</span></span>
            <span style={{ height: 4, width: "60%", borderRadius: 2, background: accentColor(id, accent) }} />
            <span style={{ display: "flex", gap: 3 }}>
              {(["red", "yellow", "green", "cyan", "blue", "pink"] as const).map((h) => <span key={h} style={{ width: 7, height: 7, borderRadius: 4, background: c[h] }} />)}
            </span>
            <span style={{ lineHeight: 1.25, minHeight: "2.5em" }}>{id === theme ? "● " : ""}{name}</span>
          </button>
        ))}
      </div>
    </div>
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
    else if (cmd === "set_behavior") set({ closeToTray: v.closeToTray, notifications: v.notifications, checkUpdates: v.checkUpdates });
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
  const checkUpdates = useStore((s) => s.checkUpdates);
  const [updateText, setUpdateText] = useState("");
  const dl = useStore((s) => s.dl);
  // A slider drag passes many values and each set_connections call writes settings.json, so only the
  // value it rests on is sent. Until Rust answers, the slider shows the dragged value.
  const [draft, setDraft] = useState<[number, number] | null>(null);
  useEffect(() => {
    if (!draft) return;
    const t = setTimeout(() => setConnections(...draft).finally(() => setDraft((d) => (d === draft ? null : d))), 300);
    return () => clearTimeout(t);
  }, [draft]);
  const [perFile, cap] = draft ?? [dl?.per_file ?? 8, dl?.cap ?? 16];
  const mode = wallpaperMode(wallpaper, effect, effects);
  // The panel blur only shows over the scene or an image; over the desktop or the plain base color it changes nothing.
  const blurOff = mode === "none" || (mode === "image" && !imageUrl);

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
  const resetLook = () =>
    set({
      confirm: {
        title: "reset the look?",
        text: "theme, accent, wallpaper, window effect, blur and dim go back to the defaults. a picked image stays in the app folder.",
        action: "reset",
        run: () => set({ ...lookDefaults }),
      },
    });
  const checkNow = async () => {
    if (!inTauri) return notify("this needs the app window", "var(--yellow)");
    setUpdateText("checking…");
    try {
      setUpdateText(await invoke<string>("check_update"));
    } catch (e) {
      setUpdateText(errorText(e));
    }
  };
  const sample = status("idle", true);

  return (
    <div className="scroll" style={{ flex: 1, minHeight: 0, margin: "0 -6px", padding: "10px 6px 4px" }}>
      {/* Three columns that each stack their own tiles, so a short tile leaves no hole beside a tall one. */}
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        <div style={column}>
        <Group tag="theme">
          <ThemeGrid theme={theme} accent={accent} onPick={(t) => set({ theme: t })} />
        </Group>
        <Group tag="accent">
          <AccentPicker theme={theme} accent={accent} onPick={(a) => set({ accent: a })} />
        </Group>
        <Group tag="background">
          <Line label="wallpaper"><Choice options={[["scene", "scene"], ["image", "own image"], ["none", "none"]]} value={wallpaper} onPick={pickWallpaper} /></Line>
          {wallpaper === "image" && <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => settingsCall("pick_wallpaper")}>pick another image</button>}
          <Line label="effect"><Choice options={[["mica", "mica"], ["acrylic", "acrylic"], ["none", "none"]]} value={effect} off={(["mica", "acrylic"] as const).filter((e) => !effects[e])} onPick={(e) => set({ effect: e })} /></Line>
          <span className="muted">wallpaper none shows the blurred desktop through the effect · a picked image is copied into the app folder</span>
          <span className="muted">{effects.mica ? "acrylic blurs the windows behind and may lag while dragging" : "mica needs windows 11; without an effect the scene shows instead of a clear window"}</span>
        </Group>
        <Group tag="glass">
          <Line label="blur"><Slider label="panel blur" value={blur} max={40} unit="px" off={blurOff} onChange={(v) => set({ blur: v })} /></Line>
          <Line label="dim"><Slider label="wallpaper dim" value={dim} max={80} unit="%" onChange={(v) => set({ dim: v })} /></Line>
          <span className="muted">{blurOff ? "blur needs the scene or an image behind the panels" : "blur is for the panels; windows fixes the strength of the native one"}</span>
          <button className="btn" style={{ alignSelf: "flex-start" }} onClick={resetLook}>reset look</button>
        </Group>
        </div>
        <div style={column}>
        <Group tag="download folder">
          <div className="ellipsis" title={dl?.download_dir}>→ {dl?.download_dir ?? "Downloads"}</div>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn" onClick={changeDir}>change</button>
            <button className="btn" onClick={openDir}>open</button>
          </div>
        </Group>
        <Group tag="connections">
          <Line label="per file"><Slider label="connections per file" value={perFile} min={1} max={16} onChange={(v) => setDraft([v, cap])} /></Line>
          <Line label="total cap"><Slider label="connections in total" value={cap} min={1} max={32} onChange={(v) => setDraft([perFile, v])} /></Line>
          <span className="muted">files past the cap wait their turn · per file applies to new downloads</span>
        </Group>
        <Group tag="magnet links">
          <Check on={magnetHandler} label="open magnet: links in this app" onToggle={() => settingsCall("set_magnet_handler", { on: !magnetHandler })} />
          <span className="muted">takes magnet: links away from any torrent app you have installed · turning it off gives them back</span>
          {magnetHandler && (
            <>
              <span className="muted">if links still open another app, pick hakobu for magnet in windows default apps</span>
              <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => inTauri && invoke("open_default_apps").catch((e) => notify(errorText(e), "var(--red)"))}>windows default apps</button>
            </>
          )}
        </Group>
        </div>
        <div style={column}>
        <Group tag="closing the window">
          <Choice options={[["tray", "keep downloading in the tray"], ["quit", "always quit"]]} value={closeToTray ? "tray" : "quit"} onPick={(v) => settingsCall("set_behavior", { closeToTray: v === "tray", notifications, checkUpdates })} />
          <span className="muted">with nothing downloading, closing always quits · the tray icon shows the speed and can pause, resume or quit</span>
        </Group>
        <Group tag="notifications">
          <Check on={notifications} label="notify when a torrent is saved or a download fails" onToggle={() => settingsCall("set_behavior", { closeToTray, notifications: !notifications, checkUpdates })} />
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
        <Group tag="account">
          <Line label="status">{signedIn ? <span style={{ color: "var(--green)" }}>● signed in</span> : <span className="muted">{signedIn === false ? "● not signed in" : "● not checked, sample data"}</span>}</Line>
          <Line label="key"><span className="muted">kept in the windows credential store</span></Line>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn" onClick={() => set({ screen: "signin" })}>sign in again</button>
            <button className="btn danger" onClick={signOut}>sign out</button>
          </div>
        </Group>
        <Group tag="updates">
          <Check on={checkUpdates} label="check for updates" onToggle={() => settingsCall("set_behavior", { closeToTray, notifications, checkUpdates: !checkUpdates })} />
          <span className="muted">asks github at start and every few hours · installs at start when nothing downloads, else only tells</span>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button className="btn" onClick={checkNow}>check now</button>
            <span className="muted">{updateText}</span>
          </div>
        </Group>
        <Group tag="about">
          <Line label="app">hakobu 0.3.0</Line>
          <Line label="shell">tauri 2 + rust</Line>
          <span className="muted">unofficial client, not affiliated with TorBox</span>
          <span className="muted">source-available, free for noncommercial use</span>
        </Group>
        </div>
      </div>
    </div>
  );
}
