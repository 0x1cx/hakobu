import { useState } from "react";
import { Tile } from "./Tile";
import { fmtSize, totalSize } from "../format";
import type { QueueItem, TorrentFile } from "../fixtures/fixtures";
import { useStore } from "../store/store";
import { getFiles, pickLater } from "../downloads";

const keyOf = (f: TorrentFile) => String(f.id ?? f.name);

export function FilesTile({ item }: { item: QueueItem }) {
  const pick = useStore((s) => s.picks.find((p) => p.torrent_id === item.id));
  const dir = useStore((s) => (s.source === "account" ? s.dl?.download_dir : undefined));
  // Kept as the files left out, so files TorBox lists later start out picked.
  const [off, setOff] = useState(() => new Set(item.files.filter((f) => (pick?.file_ids.length ? f.id == null || !pick.file_ids.includes(f.id) : !f.picked)).map(keyOf)));
  const chosen = item.files.filter((f) => !off.has(keyOf(f)));
  const ready = item.ready ?? (item.state !== "fetching" && item.state !== "error");
  const toggle = (k: string) => setOff((s) => (s.has(k) ? new Set([...s].filter((x) => x !== k)) : new Set([...s, k])));

  const get = () => {
    const files = chosen.flatMap((f) => (f.id == null ? [] : [{ id: f.id, path: f.path ?? f.name, size: f.size, infected: f.infected }]));
    if (ready) getFiles(item.id, item.name, files);
    else pickLater(item.id, item.name, chosen.length === item.files.length ? [] : files.map((f) => f.id));
  };

  return (
    <Tile tag={`files · ${item.name}`} style={{ flex: 1, minHeight: 0, padding: "22px 18px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
      <div className="scroll" style={{ display: "flex", flexDirection: "column", gap: 6, minHeight: 0 }}>
        {item.files.map((f) => {
          const on = !off.has(keyOf(f));
          return (
            <div key={keyOf(f)} style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button
                role="checkbox"
                aria-checked={on}
                aria-label={`Include ${f.name}`}
                onClick={() => toggle(keyOf(f))}
                style={{ height: 26, padding: "0 4px", border: 0, background: "transparent", color: on ? "var(--accent)" : "var(--muted)", fontSize: 12.5, fontWeight: 700 }}
              >
                {on ? "[x]" : "[ ]"}
              </button>
              <span className="ellipsis" style={{ flex: 1, color: on ? "var(--text)" : "var(--muted)" }}>{f.name}</span>
              {f.infected && <span style={{ color: "var(--red)" }} title="torbox flagged this file as infected">! infected</span>}
              <span className="muted">{fmtSize(f.size)}</span>
            </div>
          );
        })}
        {!item.files.length && <span className="muted">torbox has not listed the files yet</span>}
      </div>
      {pick && !ready && <div className="muted">picks saved · starts by itself when torbox is ready</div>}
      <div className="ellipsis muted" style={{ marginTop: "auto" }} title={dir}>→ {dir ?? `Downloads\\torbox\\${item.name}`}</div>
      <div className="dash" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, paddingTop: 10 }}>
        <span className="muted">{chosen.length} of {item.files.length} files · {fmtSize(totalSize(chosen))}</span>
        <button className="btn primary" style={{ padding: "0 12px" }} onClick={get}>{ready ? "get" : "get when ready"}</button>
      </div>
    </Tile>
  );
}
