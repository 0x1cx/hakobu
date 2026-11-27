const CELLS = 20;

export function AsciiBar({ pct, color }: { pct: number; color: string }) {
  const filled = Math.round((pct / 100) * CELLS);
  return (
    <>
      <span style={{ color }}>{"█".repeat(filled)}</span>
      <span style={{ color: "var(--faint)" }}>{"░".repeat(CELLS - filled)}</span>
    </>
  );
}
