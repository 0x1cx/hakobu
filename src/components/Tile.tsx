import type { CSSProperties, ReactNode } from "react";

export function Tile({ tag, style, children }: { tag?: string; style?: CSSProperties; children: ReactNode }) {
  return (
    <div className="glass" style={style}>
      {tag && <div className="tag">{tag}</div>}
      {children}
    </div>
  );
}
