import { Tile } from "../components/Tile";
import { AsciiBar } from "../components/AsciiBar";
import { useStore } from "../store/store";
import { status } from "../status";
import { fmtSize, totalSize } from "../format";
import { useState } from "react";
import { useData } from "../api";
import { askRemove } from "../components/QueueRow";
import { getFiles } from "../downloads";

// Get on a cloud row downloads every file of that torrent.
function getAll(id: number, name: string) {
  const t = useStore.getState().torrents.find((x) => x.id === id);
  getFiles(id, name, (t?.files ?? []).map((f) => ({ id: f.id, path: f.name, size: f.size, infected: f.infected })));
}

const columns = "14px minmax(0, 1fr) 80px 96px 200px 92px";

export function Cloud() {
  const kaomoji = useStore((s) => s.kaomoji);
  const cached = status("cached", kaomoji);
  const { live, cloud: all } = useData();
  const jobs = useStore((s) => s.jobs);
  const [filter, setFilter] = useState("");
  const cloud = all.filter((c) => c.name.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="glass" style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 10, padding: "9px 10px 9px 16px" }}>
        <span style={{ color: "var(--pink)" }}>hako</span>
        <span className="muted">~</span>
        <span style={{ color: "var(--accent)", fontWeight: 700 }}>❯</span>
        <input className="input" type="text" aria-label="Filter" placeholder="filter by name" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
        <span className="muted" style={{ padding: "0 6px" }}>{all.length} items · {fmtSize(totalSize(all))} on torbox</span>
      </div>
      <Tile tag={`cloud · ${cloud.length}`} style={{ flex: 1, minHeight: 0, padding: "22px 14px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="muted" style={{ display: "grid", gridTemplateColumns: columns, gap: 12, padding: "0 13px", fontSize: 12 }}>
          <span />
          <span>name</span>
          <span style={{ textAlign: "right" }}>size</span>
          <span>added</span>
          <span>state</span>
          <span />
        </div>
        <div className="scroll" style={{ minHeight: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {cloud.map((c) => (
            <div key={c.id} className="row" style={{ display: "grid", gridTemplateColumns: columns }}>
              <span aria-hidden="true" style={{ fontWeight: 700, color: c.cached ? "var(--accent)" : "var(--yellow)" }}>{c.cached ? "*" : "~"}</span>
              <span className="ellipsis" style={{ fontWeight: 700 }}>{c.name}</span>
              <span className="muted" style={{ textAlign: "right" }}>{fmtSize(c.size)}</span>
              <span className="muted">{c.added}</span>
              {c.cached ? (
                <span className="ellipsis" style={{ color: "var(--accent)" }}>{cached.kao && `${cached.kao} `}{cached.text}</span>
              ) : (
                <span className="ellipsis">
                  <AsciiBar pct={c.progress} color="var(--yellow)" />
                  <span> {c.progress}%</span>
                </span>
              )}
              <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                <button className={c.cached ? "btn primary" : "btn"} disabled={!c.cached} style={c.cached ? undefined : { opacity: 0.45, cursor: "default" }} onClick={() => getAll(c.id, c.name)}>get</button>
                <button className="btn danger" onClick={() => askRemove(c.id, c.name, live, live && jobs.some((j) => j.torrent_id === c.id))}>rm</button>
              </div>
            </div>
          ))}
          {!cloud.length && <span className="muted" style={{ padding: "0 4px" }}>{all.length ? "nothing matches the filter" : "nothing on torbox yet"}</span>}
        </div>
        <div className="muted" style={{ marginTop: "auto", display: "flex", justifyContent: "space-between", fontSize: 12, padding: "0 4px" }}>
          <span>{cloud.filter((c) => c.cached).length} ready · {cloud.filter((c) => !c.cached).length} fetching</span>
          <span>* ready on torbox · ~ torbox is fetching</span>
        </div>
      </Tile>
    </div>
  );
}
