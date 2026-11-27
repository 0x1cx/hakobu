import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Mascot } from "./Mascot";
import { useStore } from "../store/store";

const NAME = "torbox-client";

// The startup lockup. Timings follow the plan; the CSS keyframes live in tokens.css.
export function Intro() {
  const set = useStore((s) => s.set);
  const row = useRef<HTMLDivElement>(null);
  const cat = useRef<HTMLDivElement>(null);
  const [blink, setBlink] = useState(false);

  // hako starts centered on her own, so shift the row by half the space the name takes.
  useLayoutEffect(() => {
    const measure = () => {
      if (row.current && cat.current) row.current.style.setProperty("--shift", `${(row.current.offsetWidth - cat.current.offsetWidth) / 2}px`);
    };
    measure();
    document.fonts.ready.then(measure);
  }, []);

  useEffect(() => {
    const timers = [
      setTimeout(() => setBlink(true), 2380),
      setTimeout(() => setBlink(false), 2540),
      setTimeout(() => set({ intro: "leaving" }), 2980),
      setTimeout(() => set({ intro: "off" }), 3500),
    ];
    const skip = () => set({ intro: "off" });
    window.addEventListener("pointerdown", skip);
    window.addEventListener("keydown", skip);
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
    };
  }, [set]);

  return (
    <div aria-hidden="true" style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none" }}>
      <div className="intro-exit">
        <div ref={row} className="intro-slide" style={{ display: "flex", alignItems: "center", gap: 28 }}>
          <div ref={cat} className="intro-cat">
            <Mascot state="idle" blink={blink} />
          </div>
          <div style={{ position: "relative", fontSize: 24, fontWeight: 700, letterSpacing: "0.08em", whiteSpace: "pre" }}>
            {[...NAME].map((ch, i) => (
              <span key={i} className="intro-letter" style={{ "--i": i } as CSSProperties}>{ch}</span>
            ))}
            <div className="intro-line" />
          </div>
        </div>
      </div>
    </div>
  );
}
