import { AsciiBar } from "./AsciiBar";
import { status } from "../status";
import { fmtEta, fmtSize, totalSize } from "../format";
import type { QueueItem } from "../fixtures/fixtures";

const look = {
  saving: { glyph: "↓", color: "var(--cyan)" },
  paused: { glyph: "↓", color: "var(--muted)" },
  fetching: { glyph: "~", color: "var(--yellow)" },
  cached: { glyph: "*", color: "var(--accent)" },
  done: { glyph: "✓", color: "var(--green)" },
  error: { glyph: "!", color: "var(--red)" },
};

function details(item: QueueItem, kaomoji: boolean) {
  switch (item.state) {
    case "saving":
      return { pct: `${item.progress}%`, info: `${fmtSize(item.speed ?? 0)}/s · eta ${fmtEta(item.eta ?? 0)}`, status: status("saving", kaomoji) };
    case "paused":
      return { pct: `${item.progress}%`, info: "paused" };
    case "fetching":
      return { pct: `${item.progress}%`, info: `${item.seeds} seeds · cloud eta ${fmtEta(item.eta ?? 0)}`, status: status("fetching", kaomoji) };
    case "cached":
      return { pct: "cached", info: "ready on torbox", status: status("cached", kaomoji) };
    case "done":
      return { pct: "100%", info: `saved ${item.savedMinutesAgo} min ago`, status: status("doneRow", kaomoji) };
    case "error":
      return { pct: `${item.progress}%`, info: `${item.seeds} seeds · ${item.reason}`, status: status("error", kaomoji) };
  }
}

const buttons = {
  saving: ["pause"],
  paused: ["resume"],
  fetching: [],
  cached: ["get"],
  done: ["open"],
  error: ["retry"],
};

type Props = { item: QueueItem; selected: boolean; kaomoji: boolean; onSelect: () => void };

export function QueueRow({ item, selected, kaomoji, onSelect }: Props) {
  const { glyph, color } = look[item.state];
  const d = details(item, kaomoji);
  const size = fmtSize(totalSize(item.files));
  return (
    <div className={selected ? "row selected" : "row"} onClick={onSelect}>
      <span aria-hidden="true" style={{ width: 14, color, fontWeight: 700 }}>{glyph}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", gap: 12 }}>
          <span className="ellipsis" style={{ flex: 1, fontWeight: 700 }}>{item.name}</span>
          <span className="muted">{item.files.length > 1 ? `${item.files.length} files · ${size}` : size}</span>
        </div>
        <div className="ellipsis" style={{ marginTop: 4 }}>
          <AsciiBar pct={item.progress} color={color} />
          <span> {d.pct}</span>
          <span className="muted"> · {d.info}{d.status ? " · " : ""}</span>
          {d.status && <span style={{ color }}>{d.status.kao && `${d.status.kao} `}{d.status.text}</span>}
        </div>
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        {buttons[item.state].map((b) => (
          <button key={b} className={b === "get" ? "btn primary" : "btn"}>{b}</button>
        ))}
        <button className="btn danger">rm</button>
      </div>
    </div>
  );
}
