import { useEffect, useState } from "react";
import { call, errorText, markAdded, notify, refresh, useData, type Added, type MagnetCheck } from "../api";
import { useStore } from "../store/store";
import { status } from "../status";

export function PromptTile() {
  const { live } = useData();
  const kaomoji = useStore((s) => s.kaomoji);
  const text = useStore((s) => s.prompt);
  const setText = (prompt: string) => useStore.getState().set({ prompt });
  const [check, setCheck] = useState<MagnetCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const magnet = text.trim();

  // Show the cached state before adding.
  useEffect(() => {
    setCheck(null);
    if (!live || !magnet.toLowerCase().startsWith("magnet:")) return;
    const t = setTimeout(() => call<MagnetCheck[]>("check_magnets", { magnets: [magnet] }).then((r) => setCheck(r[0]), () => {}), 400);
    return () => clearTimeout(t);
  }, [live, magnet]);

  const send = async () => {
    if (!live) return notify("sample data: switch to the account under settings · preview to add magnets", "var(--yellow)");
    if (!magnet) return;
    const { seed, zip } = useStore.getState();
    setBusy(true);
    try {
      markAdded(await call<Added>("add_magnet", { magnet, seed, allowZip: zip }));
      notify(check?.cached ? "sent to torbox · ready instantly" : "sent to torbox", "var(--green)");
      setText("");
      refresh();
    } catch (e) {
      notify(errorText(e), "var(--red)");
    }
    setBusy(false);
  };

  const cached = status("cached", kaomoji);
  return (
    <div className="glass" style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 10, padding: "9px 10px 9px 16px" }}>
      <span style={{ color: "var(--accent)" }}>hako</span>
      <span className="muted">~</span>
      <span style={{ color: "var(--accent)", fontWeight: 700 }}>❯</span>
      <input
        className="input"
        type="text"
        aria-label="Magnet link"
        placeholder="paste a magnet link, or drop a .torrent anywhere"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && send()}
        spellCheck={false}
        style={{ flex: 1, minWidth: 0 }}
      />
      {check && !check.hash && <span style={{ color: "var(--red)", whiteSpace: "nowrap" }}>not a magnet link</span>}
      {check?.hash && check.cached && <span style={{ color: "var(--accent)", whiteSpace: "nowrap" }}>* {cached.kao && `${cached.kao} `}{cached.text}</span>}
      {check?.hash && !check.cached && <span style={{ color: "var(--yellow)", whiteSpace: "nowrap" }}>~ not cached</span>}
      <button className="btn primary" disabled={busy} onClick={send} style={{ height: 38, padding: "0 16px", borderRadius: 9, fontSize: 12.5 }}>send to torbox</button>
    </div>
  );
}
