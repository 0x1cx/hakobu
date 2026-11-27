import { Tile } from "../components/Tile";
import { useStore } from "../store/store";
import { status } from "../status";
import { magnets } from "../fixtures/fixtures";

const sample = magnets.map((m) => `magnet:?xt=urn:btih:${m.hash}&dn=${m.name}`).join("\n");

export function Add() {
  const kaomoji = useStore((s) => s.kaomoji);
  const cached = status("cached", kaomoji);

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", gap: 12 }}>
      <div style={{ width: 372, flexShrink: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        <Tile tag=".torrent" style={{ flex: 1, minHeight: 0, padding: "22px 18px 16px", display: "flex" }}>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, border: "1px dashed rgba(192, 202, 245, 0.28)", borderRadius: 10, background: "rgba(15, 15, 26, 0.28)", textAlign: "center" }}>
            <pre className="mascot" style={{ fontSize: 12.5 }}>{"         |\n         v\n.-----------------.\n|   t o r b o x   |\n'-----------------'"}</pre>
            <span>drop .torrent files here</span>
            <span className="muted">or anywhere in the window · 10 MB max</span>
            <button className="btn">browse files</button>
          </div>
        </Tile>
        <Tile tag="options" style={{ padding: "22px 18px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 84, color: "var(--cyan)" }}>seed</span>
            <button className="btn on">auto</button>
            <button className="btn">seed</button>
            <button className="btn">don't seed</button>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 84, color: "var(--cyan)" }}>zip</span>
            <span style={{ color: "var(--muted)", fontWeight: 700, whiteSpace: "nowrap" }}>[ ]</span>
            <span className="muted">let torbox zip big folders</span>
          </div>
        </Tile>
      </div>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        <Tile tag="add · magnets" style={{ flex: 1, minHeight: 0, padding: "22px 14px 14px", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", gap: 10 }}>
            <span style={{ color: "var(--pink)" }}>hako</span>
            <span className="muted">~</span>
            <span style={{ color: "var(--accent)", fontWeight: 700 }}>❯</span>
            <span className="muted">one magnet link per line</span>
          </div>
          <textarea className="input scroll" aria-label="Magnet links" defaultValue={sample} spellCheck={false} style={{ flex: 1, minHeight: 0, height: "auto", padding: "10px 12px", resize: "none", lineHeight: 1.6 }} />
        </Tile>
        <Tile tag={`check · ${magnets.length} magnets`} style={{ flexShrink: 0, padding: "22px 14px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
          {magnets.map((m) => (
            <div key={m.hash} className="row">
              <span aria-hidden="true" style={{ width: 14, fontWeight: 700, color: m.cached ? "var(--accent)" : "var(--yellow)" }}>{m.cached ? "*" : "~"}</span>
              <span className="ellipsis" style={{ flex: 1, fontWeight: 700 }}>{m.name}</span>
              <span className="muted">{m.hash.slice(0, 8)}…</span>
              {m.cached ? (
                <span style={{ color: "var(--accent)" }}>{cached.kao && `${cached.kao} `}{cached.text}</span>
              ) : (
                <span style={{ color: "var(--yellow)" }}>not cached</span>
              )}
            </div>
          ))}
          <div className="dash" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: 10, marginTop: 2 }}>
            <span className="muted">2 instant · 1 will be fetched by torbox</span>
            <button className="btn primary" style={{ padding: "0 12px" }}>send 3 to torbox</button>
          </div>
        </Tile>
      </div>
    </div>
  );
}
