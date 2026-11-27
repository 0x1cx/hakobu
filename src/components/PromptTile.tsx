export function PromptTile() {
  return (
    <div className="glass" style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 10, padding: "9px 10px 9px 16px" }}>
      <span style={{ color: "var(--pink)" }}>hako</span>
      <span className="muted">~</span>
      <span style={{ color: "var(--accent)", fontWeight: 700 }}>❯</span>
      <input className="input" type="text" aria-label="Magnet link" placeholder="paste a magnet link, or drop a .torrent anywhere" style={{ flex: 1, minWidth: 0 }} />
      <button className="btn primary" style={{ height: 38, padding: "0 16px", borderRadius: 9, fontSize: 12.5 }}>send to torbox</button>
    </div>
  );
}
