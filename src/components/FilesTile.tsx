import { useState } from "react";
import { Tile } from "./Tile";
import { fmtSize, totalSize } from "../format";
import type { QueueItem } from "../fixtures/fixtures";

export function FilesTile({ item }: { item: QueueItem }) {
  const [picked, setPicked] = useState(() => item.files.map((f) => f.picked));
  const chosen = item.files.filter((_, i) => picked[i]);
  const ready = item.state !== "fetching" && item.state !== "error";

  return (
    <Tile tag={`files · ${item.name}`} style={{ flex: 1, minHeight: 0, padding: "22px 18px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
      <div className="scroll" style={{ display: "flex", flexDirection: "column", gap: 6, minHeight: 0 }}>
        {item.files.map((f, i) => (
          <div key={f.name} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              role="checkbox"
              aria-checked={picked[i]}
              aria-label={`Include ${f.name}`}
              onClick={() => setPicked(picked.map((p, j) => (j === i ? !p : p)))}
              style={{ height: 26, padding: "0 4px", border: 0, background: "transparent", color: picked[i] ? "var(--accent)" : "var(--muted)", fontSize: 12.5, fontWeight: 700 }}
            >
              {picked[i] ? "[x]" : "[ ]"}
            </button>
            <span className="ellipsis" style={{ flex: 1, color: picked[i] ? "var(--text)" : "var(--muted)" }}>{f.name}</span>
            <span className="muted">{fmtSize(f.size)}</span>
          </div>
        ))}
      </div>
      <div className="ellipsis muted" style={{ marginTop: "auto" }}>→ Downloads\torbox\{item.name}</div>
      <div className="dash" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, paddingTop: 10 }}>
        <span className="muted">{chosen.length} of {item.files.length} files · {fmtSize(totalSize(chosen))}</span>
        <button className="btn primary" style={{ padding: "0 12px" }}>{ready ? "get" : "get when ready"}</button>
      </div>
    </Tile>
  );
}
