import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Tile } from "../components/Tile";
import { useStore } from "../store/store";
import { status } from "../status";
import { magnets } from "../fixtures/fixtures";
import { addFiles, call, errorText, markAdded, notify, refresh, useData, type Added, type MagnetCheck } from "../api";

const sample = magnets.map((m) => `magnet:?xt=urn:btih:${m.hash}&dn=${m.name}`).join("\n");
const seeds = [[1, "auto"], [2, "seed"], [3, "don't seed"]] as const;

export function Add() {
  const { live } = useData();
  const kaomoji = useStore((s) => s.kaomoji);
  const seed = useStore((s) => s.seed);
  const zip = useStore((s) => s.zip);
  const set = useStore((s) => s.set);
  const [text, setText] = useState(live ? "" : sample);
  const [checks, setChecks] = useState<MagnetCheck[]>([]);
  const [busy, setBusy] = useState(false);
  const cached = status("cached", kaomoji);
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const key = lines.join("\n");

  useEffect(() => {
    if (!live) return;
    if (!key) return setChecks([]);
    const t = setTimeout(() => call<MagnetCheck[]>("check_magnets", { magnets: key.split("\n") }).then(setChecks, () => {}), 400);
    return () => clearTimeout(t);
  }, [live, key]);

  const rows = live ? checks : magnets.map((m) => ({ hash: m.hash, name: m.name, cached: m.cached }));
  const valid = rows.filter((r) => r.hash);
  const instant = valid.filter((r) => r.cached).length;

  const sendAll = async () => {
    if (!live) return notify("sample data: switch to the account under settings · preview to add magnets", "var(--yellow)");
    setBusy(true);
    const failed: string[] = [];
    let sent = 0;
    for (const magnet of lines) {
      try {
        markAdded(await call<Added>("add_magnet", { magnet, seed, allowZip: zip }));
        sent++;
      } catch (e) {
        failed.push(magnet);
        notify(errorText(e), "var(--red)");
      }
    }
    // Lines that went through leave the box; the ones that failed stay for another try.
    setText(failed.join("\n"));
    if (sent && !failed.length) notify(sent === 1 ? "sent 1 magnet to torbox" : `sent ${sent} magnets to torbox`, "var(--green)");
    setBusy(false);
    refresh();
  };

  const browse = async () => {
    if (!live) return notify("sample data: switch to the account under settings · preview to add files", "var(--yellow)");
    addFiles(await invoke<string[]>("pick_torrents"));
  };

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", gap: 12 }}>
      <div style={{ width: 372, flexShrink: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        <Tile tag=".torrent" style={{ flex: 1, minHeight: 0, padding: "22px 18px 16px", display: "flex" }}>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, border: "1px dashed color-mix(in srgb, var(--text) 28%, transparent)", borderRadius: 10, background: "color-mix(in srgb, var(--bg-deep) 28%, transparent)", textAlign: "center" }}>
            <pre className="mascot" style={{ fontSize: 12.5 }}>{"         |\n         v\n.-----------------.\n|   t o r b o x   |\n'-----------------'"}</pre>
            <span>drop .torrent files here</span>
            <span className="muted">or anywhere in the window · 10 MB max</span>
            <button className="btn" onClick={browse}>browse files</button>
          </div>
        </Tile>
        <Tile tag="options" style={{ padding: "22px 18px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 84, color: "var(--cyan)" }}>seed</span>
            {seeds.map(([v, label]) => (
              <button key={v} className={seed === v ? "btn on" : "btn"} onClick={() => set({ seed: v })}>{label}</button>
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 84, color: "var(--cyan)" }}>zip</span>
            <button role="checkbox" aria-checked={zip} onClick={() => set({ zip: !zip })} style={{ display: "flex", gap: 8, padding: 0, border: 0, background: "transparent", fontSize: 12.5 }}>
              <span style={{ color: zip ? "var(--accent)" : "var(--muted)", fontWeight: 700, whiteSpace: "nowrap" }}>{zip ? "[x]" : "[ ]"}</span>
              <span className={zip ? undefined : "muted"} style={zip ? { color: "var(--text)" } : undefined}>let torbox zip big folders</span>
            </button>
          </div>
        </Tile>
      </div>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        <Tile tag="add · magnets" style={{ flex: 1, minHeight: 0, padding: "22px 14px 14px", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", gap: 10 }}>
            <span style={{ color: "var(--accent)" }}>hako</span>
            <span className="muted">~</span>
            <span style={{ color: "var(--accent)", fontWeight: 700 }}>❯</span>
            <span className="muted">one magnet link per line</span>
          </div>
          <textarea className="input scroll" aria-label="Magnet links" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} style={{ flex: 1, minHeight: 0, height: "auto", padding: "10px 12px", resize: "none", lineHeight: 1.6 }} />
        </Tile>
        <Tile tag={`check · ${rows.length} ${rows.length === 1 ? "magnet" : "magnets"}`} style={{ flexShrink: 0, padding: "22px 14px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="scroll" style={{ maxHeight: 220, display: "flex", flexDirection: "column", gap: 8 }}>
            {rows.map((m, i) => (
              <div key={i} className="row">
                <span aria-hidden="true" style={{ width: 14, fontWeight: 700, color: !m.hash ? "var(--red)" : m.cached ? "var(--accent)" : "var(--yellow)" }}>{!m.hash ? "!" : m.cached ? "*" : "~"}</span>
                <span className="ellipsis" style={{ flex: 1, fontWeight: 700 }}>{m.name ?? (m.hash ? m.hash : "line " + (i + 1))}</span>
                {m.hash && <span className="muted">{m.hash.slice(0, 8)}…</span>}
                {!m.hash ? (
                  <span style={{ color: "var(--red)" }}>not a magnet link</span>
                ) : m.cached ? (
                  <span style={{ color: "var(--accent)" }}>{cached.kao && `${cached.kao} `}{cached.text}</span>
                ) : (
                  <span style={{ color: "var(--yellow)" }}>not cached</span>
                )}
              </div>
            ))}
            {!rows.length && <span className="muted">paste magnet links above to check them</span>}
          </div>
          <div className="dash" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: 10, marginTop: 2 }}>
            <span className="muted">{instant} instant · {valid.length - instant} will be fetched by torbox</span>
            <button className="btn primary" disabled={busy || !valid.length} style={{ padding: "0 12px", opacity: valid.length ? 1 : 0.45 }} onClick={sendAll}>send {valid.length} to torbox</button>
          </div>
        </Tile>
      </div>
    </div>
  );
}
