import type { ReactNode } from "react";
import { Tile } from "../components/Tile";
import { AsciiBar } from "../components/AsciiBar";
import { useStore } from "../store/store";
import { status } from "../status";
import { invoke } from "@tauri-apps/api/core";
import { errorText, inTauri, notify } from "../api";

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

function Check({ on, label }: { on: boolean; label: string }) {
  return (
    <span style={{ display: "flex", gap: 8 }}>
      <span style={{ color: on ? "var(--accent)" : "var(--muted)", fontWeight: 700 }}>{on ? "[x]" : "[ ]"}</span>
      <span className={on ? undefined : "muted"}>{label}</span>
    </span>
  );
}

function Stepper({ value }: { value: number }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <button className="btn" aria-label="Less">-</button>
      <span style={{ width: 28, textAlign: "center", fontWeight: 700 }}>{value}</span>
      <button className="btn" aria-label="More">+</button>
    </span>
  );
}

const accents = ["#c4a7ff", "#f7a8d0", "#7dcfff", "#9ece6a"];

export function Settings() {
  const kaomoji = useStore((s) => s.kaomoji);
  const introOn = useStore((s) => s.introOn);
  const signedIn = useStore((s) => s.signedIn);
  const set = useStore((s) => s.set);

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
          <div className="ellipsis">→ Downloads\torbox</div>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn">change</button>
            <button className="btn">open</button>
          </div>
        </Group>
        <Group tag="connections">
          <Line label="per file"><Stepper value={8} /></Line>
          <Line label="total cap"><Stepper value={16} /></Line>
          <span className="muted">files past the cap wait their turn</span>
        </Group>
        <Group tag="wallpaper">
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn on">scene</button>
            <button className="btn">own image</button>
            <button className="btn">none</button>
          </div>
          <span className="muted">none shows the blurred desktop through the glass</span>
        </Group>
        <Group tag="glass">
          <Line label="blur"><span><AsciiBar pct={50} color="var(--accent)" /> 20px</span></Line>
          <Line label="dim"><span><AsciiBar pct={30} color="var(--accent)" /> 30%</span></Line>
        </Group>
        <Group tag="startup intro">
          <Check on={introOn} label="play the intro at start" />
          <span className="muted">skipped when windows asks for reduced motion</span>
        </Group>
        <Group tag="kaomoji">
          <Check on={kaomoji} label="kaomoji in status text" />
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
      </div>
    </div>
  );
}
