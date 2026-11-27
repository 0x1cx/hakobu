import { AsciiBar } from "./AsciiBar";
import { status } from "../status";
import { fmtEta, fmtSize, totalSize } from "../format";
import type { QueueItem } from "../fixtures/fixtures";
import { call, errorText, notify, refresh } from "../api";
import { useStore } from "../store/store";
import { getFiles, openDownload, pauseTorrent, removeLocal, resumeTorrent } from "../downloads";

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
      return { pct: `${item.progress}%`, info: item.reason ?? `${fmtSize(item.speed ?? 0)}/s · eta ${item.speed ? fmtEta(item.eta ?? 0) : "…"}`, status: status("saving", kaomoji) };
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
      return { pct: `${item.progress}%`, info: item.local ? item.reason : `${item.seeds} seeds · ${item.reason}`, status: status("error", kaomoji) };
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

// rm on a queue row with downloads on this pc removes them from the pc, and only on request from TorBox too.
function askRemoveLocal(id: number, name: string, live: boolean) {
  useStore.getState().set({
    confirm: {
      title: "remove from this pc?",
      name,
      text: "this stops its downloads and deletes its downloaded files on this pc. it stays on your torbox account.",
      action: "remove",
      check: "also remove it from my torbox account",
      run: async (fromAccount) => {
        if (!live) return notify("sample data: nothing was removed", "var(--yellow)");
        await removeLocal(id, true);
        try {
          if (fromAccount) await call("control", { operation: "delete", id });
          notify(fromAccount ? `removed ${name} from this pc and from torbox` : `removed ${name} from this pc`, "var(--green)");
        } catch (e) {
          notify(errorText(e), "var(--red)");
        }
        refresh();
      },
    },
  });
}

// Remove from TorBox, after asking: for rows with nothing on this pc, and for the Cloud screen, where rm means the
// account. There it also stops the downloads on this pc and offers to delete their files.
export function askRemove(id: number, name: string, live: boolean, local = false, cloud = false) {
  if (local && !cloud) return askRemoveLocal(id, name, live);
  useStore.getState().set({
    confirm: {
      title: "remove from torbox?",
      name,
      text: local ? "this deletes it from your torbox account and stops its downloads on this pc." : "this deletes it from your torbox account.",
      action: "remove",
      check: local ? "also delete the downloaded files on this pc" : undefined,
      run: async (deleteFiles) => {
        if (!live) return notify("sample data: nothing was removed", "var(--yellow)");
        if (local) await removeLocal(id, deleteFiles);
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

// Retry restarts a failed download on this pc, or asks TorBox to look for peers again.
async function retry(item: QueueItem, live: boolean) {
  if (item.local) return resumeTorrent(item.id);
  const id = item.id;
  if (!live) return notify("sample data: nothing was sent", "var(--yellow)");
  try {
    await call("control", { operation: "reannounce", id });
    notify("asked torbox to look for peers again", "var(--green)");
  } catch (e) {
    notify(errorText(e), "var(--red)");
  }
  refresh();
}

const actions: Record<string, (item: QueueItem, live: boolean) => void> = {
  pause: (item) => pauseTorrent(item.id),
  resume: (item) => resumeTorrent(item.id),
  open: (item) => openDownload(item.id),
  retry,
  get: (item) => getFiles(item.id, item.name, item.files.flatMap((f) => (f.id == null ? [] : [{ id: f.id, path: f.path ?? f.name, size: f.size }]))),
};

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
          <button key={b} className={b === "get" ? "btn primary" : "btn"} onClick={(e) => { e.stopPropagation(); actions[b](item, live); }}>{b}</button>
        ))}
        <button className="btn danger" onClick={(e) => { e.stopPropagation(); askRemove(item.id, item.name, live, item.local); }}>rm</button>
      </div>
    </div>
  );
}
