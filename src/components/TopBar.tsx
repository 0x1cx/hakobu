import type { ReactNode } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useStore, type Screen } from "../store/store";
import { fmtSize } from "../format";
import { useData } from "../api";

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

const tabs: { id: Screen; icon: ReactNode }[] = [
  { id: "downloads", icon: <path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14" /> },
  { id: "add", icon: <path d="M12 5v14M5 12h14" /> },
  { id: "cloud", icon: <path d="M7 18a4 4 0 010-8 5 5 0 019.6 1.5A3.5 3.5 0 0117 18H7z" /> },
  { id: "settings", icon: <><path d="M4 7h9m4 0h3M4 17h3m4 0h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></> },
];

export function TopBar() {
  const screen = useStore((s) => s.screen);
  const set = useStore((s) => s.set);
  const api = useStore((s) => s.api);
  const { live, queue } = useData();
  // Green after a call that worked, red after one that failed, with the API's detail as the tooltip.
  const light = !live ? { color: "var(--green)", text: "api ok", title: "sample data, no calls are made" } : !api ? { color: "var(--muted)", text: "api …", title: "no call yet" } : { color: api.ok ? "var(--green)" : "var(--red)", text: api.ok ? "api ok" : "api error", title: api.detail };
  const speed = queue.filter((q) => q.state === "saving").reduce((sum, q) => sum + (q.speed ?? 0), 0);

  return (
    <div className="glass" data-tauri-drag-region="deep" style={{ height: 44, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 8px" }}>
      <nav style={{ display: "flex", gap: 6, visibility: screen === "signin" ? "hidden" : "visible" }}>
        {tabs.map((t) => {
          const active = t.id === screen;
          return (
            <button
              key={t.id}
              className="nav"
              aria-current={active ? "page" : undefined}
              onClick={() => set({ screen: t.id })}
              style={active ? { border: 0, background: "var(--accent)", color: "var(--on-accent)", fontWeight: 700 } : undefined}
            >
              <Icon>{t.icon}</Icon>
              <span>{t.id}</span>
            </button>
          );
        })}
      </nav>
      {/* Centered on the bar itself, so the hidden nav on the sign-in screen does not push it aside. */}
      <div style={{ position: "absolute", left: "50%", transform: "translateX(-50%)", pointerEvents: "none", fontWeight: 700, letterSpacing: "0.08em", whiteSpace: "nowrap" }}>
        torbox-client <span className="muted" style={{ fontWeight: 400 }}>· {screen === "signin" ? "sign in" : screen}</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        {screen !== "signin" && (
          <>
            <span style={{ color: "var(--cyan)" }}>↓ {fmtSize(speed)}/s</span>
            <span style={{ color: light.color }} title={light.title}>● {light.text}</span>
          </>
        )}
        <div style={{ display: "flex", gap: 4 }}>
          <button className="win" aria-label="Minimize" onClick={() => getCurrentWindow().minimize()}>
            <Icon><path d="M5 12h14" /></Icon>
          </button>
          <button className="win" aria-label="Maximize" onClick={() => getCurrentWindow().toggleMaximize()}>
            <Icon><rect x="5" y="5" width="14" height="14" rx="2" /></Icon>
          </button>
          <button className="win" aria-label="Close" style={{ color: "var(--red)" }} onClick={() => getCurrentWindow().close()}>
            <Icon><path d="M6 6l12 12M18 6L6 18" /></Icon>
          </button>
        </div>
      </div>
    </div>
  );
}
