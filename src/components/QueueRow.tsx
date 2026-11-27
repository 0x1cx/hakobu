import { AsciiBar } from "./AsciiBar";
import { status } from "../status";
import { fmtEta, fmtSize, totalSize } from "../format";
import type { QueueItem } from "../fixtures/fixtures";
import { call, errorText, notify, refresh } from "../api";
import { useStore } from "../store/store";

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
      // TorBox states other than plain downloading (metaDL, queued, paused...) are shown as they come.
      return { pct: `${item.progress}%`, info: `${item.seeds} seeds · ${item.reason && item.reason !== "downloading" ? item.reason : `cloud eta ${fmtEta(item.eta ?? 0)}`}`, status: status("fetching", kaomoji) };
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

type Props = { item: QueueItem; selected: boolean; kaomoji: boolean; live: boolean; onSelect: () => void };

// Remove from TorBox, after asking. Shared with the Cloud screen.
export function askRemove(id: number, name: string, live: boolean) {
  useStore.getState().set({
    confirm: {
      title: "remove from torbox?",
      name,
      text: "this deletes it from your torbox account.",
      action: "remove",
      run: async () => {
        if (!live) return notify("sample data: nothing was removed", "var(--yellow)");
        try {
          await call("control", { operation: "delete", id });
          notify(`removed ${name}`, "var(--green)");
        } catch (e) {
          notify(errorText(e), "var(--red)");
        }
        refresh();
      },
    },
  });
}

async function retry(id: number, live: boolean) {
  if (!live) return notify("sample data: nothing was sent", "var(--yellow)");
  try {
    await call("control", { operation: "reannounce", id });
    notify("asked torbox to look for peers again", "var(--green)");
  } catch (e) {
    notify(errorText(e), "var(--red)");
  }
  refresh();
}

export function QueueRow({ item, selected, kaomoji, live, onSelect }: Props) {
  const { glyph, color } = look[item.state];
  const d = details(item, kaomoji);
  const size = fmtSize(item.size ?? totalSize(item.files));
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
          <button key={b} className={b === "get" ? "btn primary" : "btn"} onClick={b === "retry" ? (e) => { e.stopPropagation(); retry(item.id, live); } : undefined}>{b}</button>
        ))}
        <button className="btn danger" onClick={(e) => { e.stopPropagation(); askRemove(item.id, item.name, live); }}>rm</button>
      </div>
    </div>
  );
}
