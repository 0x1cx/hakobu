import { Tile } from "../components/Tile";
import { Mascot } from "../components/Mascot";
import { FilesTile } from "../components/FilesTile";
import { PromptTile } from "../components/PromptTile";
import { QueueRow } from "../components/QueueRow";
import { Journal } from "../components/Journal";
import { useEffect, useState } from "react";
import { useStore, type MascotState } from "../store/store";
import { status, type StatusKey } from "../status";
import { fmtSize, totalSize } from "../format";
import { useData } from "../api";

const swatches = ["--red", "--orange", "--yellow", "--green", "--cyan", "--blue", "--accent", "--pink"];

const mascotStatus: Record<MascotState, StatusKey> = {
  idle: "idle",
  downloading: "downloading",
  done: "doneMascot",
  error: "error",
  sleeping: "sleeping",
};

const SLEEP_AFTER = 5 * 60 * 1000;
// shortcut: only counted while this tile is on screen; activity on other tabs is seen once the tile is back.
let lastBusy = Date.now();

// hako falls asleep after 5 minutes with nothing saving or fetching.
function useAsleep(busy: boolean) {
  const [, wake] = useState(0);
  if (busy) lastBusy = Date.now();
  const left = lastBusy + SLEEP_AFTER - Date.now();
  useEffect(() => {
    if (busy || left <= 0) return;
    const t = setTimeout(() => wake((n) => n + 1), left);
    return () => clearTimeout(t);
  }, [busy, left > 0]);
  return !busy && left <= 0;
}

function MascotTile() {
  const kaomoji = useStore((s) => s.kaomoji);
  const { queue, cloud, plan, expires, savedToday } = useData();
  const saving = queue.filter((q) => q.state === "saving").length;
  const fetching = queue.filter((q) => q.state === "fetching").length;
  const asleep = useAsleep(saving + fetching > 0);
  const has = (s: string) => queue.some((q) => q.state === s);
  const state: MascotState = saving ? "downloading" : has("error") ? "error" : asleep ? "sleeping" : has("done") ? "done" : "idle";
  const line = status(mascotStatus[state], kaomoji, saving);

  const stats = [
    ["plan", plan],
    ["expires", expires],
    ["cloud", `${fmtSize(totalSize(cloud))} on torbox`],
    ["active", `${saving} downloading, ${fetching} fetching`],
    ["today", `${fmtSize(savedToday)} saved to disk`],
    ["shell", "tauri 2 + rust"],
  ];

  return (
    <Tile tag="hako@torbox" style={{ padding: "22px 18px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "center" }}>
        <Mascot state={state} />
      </div>
      <div style={{ textAlign: "center" }}>
        <span className="muted">[ {state} ] </span>
        {line.kao && <span style={{ color: "var(--accent)" }}>{line.kao} </span>}
        <span>{line.text}</span>
      </div>
      <div className="dash" />
      <div style={{ display: "grid", gridTemplateColumns: "84px minmax(0, 1fr)", rowGap: 4 }}>
        {stats.map(([k, v]) => (
          <div key={k} style={{ display: "contents" }}>
            <span style={{ color: "var(--cyan)" }}>{k}</span>
            <span>{v}</span>
          </div>
        ))}
      </div>
      <div aria-hidden="true" style={{ display: "flex", gap: 6 }}>
        {swatches.map((c) => (
          <div key={c} style={{ width: 26, height: 14, borderRadius: 4, background: `var(${c})` }} />
        ))}
      </div>
    </Tile>
  );
}

export function Downloads() {
  const selectedId = useStore((s) => s.selectedId);
  const kaomoji = useStore((s) => s.kaomoji);
  const set = useStore((s) => s.set);
  const { live, queue } = useData();
  const selected = queue.find((q) => q.id === selectedId) ?? queue[0];
  const total = queue.reduce((sum, q) => sum + (q.size ?? totalSize(q.files)), 0);

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", gap: 12 }}>
      <div style={{ width: 372, flexShrink: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        <MascotTile />
        {selected ? (
          <FilesTile key={selected.id} item={selected} />
        ) : (
          <Tile tag="files" style={{ flex: 1, minHeight: 0, padding: "22px 18px 16px" }}>
            <span className="muted">pick a torrent in the queue to see its files</span>
          </Tile>
        )}
      </div>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        <PromptTile />
        <Tile tag={`queue · ${queue.length}`} style={{ flex: 1, minHeight: 0, padding: "22px 14px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="scroll" style={{ minHeight: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            {queue.map((q) => (
              <QueueRow key={q.id} item={q} selected={q.id === selected?.id} kaomoji={kaomoji} live={live} onSelect={() => set({ selectedId: q.id })} />
            ))}
            {!queue.length && <span className="muted" style={{ padding: "4px 4px" }}>nothing torbox is fetching right now · ready items are on the cloud tab</span>}
          </div>
          <div className="muted" style={{ marginTop: "auto", display: "flex", justifyContent: "space-between", gap: 12, fontSize: 12, padding: "0 4px" }}>
            <span>{queue.length} items · {fmtSize(total)} total</span>
            <span className="ellipsis">↓ downloading · ~ fetching · * cached · ✓ done · ! error</span>
          </div>
        </Tile>
        <Journal />
      </div>
    </div>
  );
}
