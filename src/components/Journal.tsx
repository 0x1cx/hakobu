import { Tile } from "./Tile";
import { useData } from "../api";

const kindColor = { add: "var(--cyan)", cache: "var(--accent)", done: "var(--green)", warn: "var(--red)", update: "var(--blue)" };

export function Journal() {
  const { journal } = useData();
  return (
    <Tile tag="journal" style={{ flexShrink: 0, padding: "20px 16px 12px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "70px 52px minmax(0, 1fr)", rowGap: 3, fontSize: 12 }}>
        {journal.slice(0, 4).map((e) => (
          <div key={e.time + e.text} style={{ display: "contents" }}>
            <span className="muted">{e.time}</span>
            <span style={{ color: kindColor[e.kind] }}>{e.kind}</span>
            <span className="ellipsis">{e.text}</span>
          </div>
        ))}
        {!journal.length && <span className="muted" style={{ gridColumn: "1 / -1" }}>no events yet</span>}
      </div>
    </Tile>
  );
}
