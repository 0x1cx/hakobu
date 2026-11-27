import { useStore } from "../store/store";
import { effectWorks } from "../look";

// The default scene: an original sunset over a small town. Drawn on a 1280x800 canvas and cropped to fill.
function Scene() {
  return (
    <svg aria-hidden="true" viewBox="0 0 1280 800" preserveAspectRatio="xMidYMid slice" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#16162e" />
          <stop offset=".4" stopColor="#3b2a6b" />
          <stop offset=".7" stopColor="#a8549a" />
          <stop offset=".9" stopColor="#f08aa6" />
          <stop offset="1" stopColor="#e79a8a" />
        </linearGradient>
        <linearGradient id="sun" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe29a" />
          <stop offset="1" stopColor="#ff7eb6" />
        </linearGradient>
        <mask id="sun-cuts">
          <rect width="1280" height="800" fill="#fff" />
          <rect x="560" y="520" width="400" height="5" fill="#000" />
          <rect x="560" y="548" width="400" height="8" fill="#000" />
          <rect x="560" y="580" width="400" height="11" fill="#000" />
          <rect x="560" y="616" width="400" height="14" fill="#000" />
          <rect x="560" y="656" width="400" height="18" fill="#000" />
        </mask>
      </defs>
      <rect width="1280" height="800" fill="url(#sky)" />
      <g fill="#fff" opacity=".85">
        <circle cx="90" cy="70" r="1.5" />
        <circle cx="260" cy="130" r="1.1" />
        <circle cx="470" cy="60" r="1.5" />
        <circle cx="640" cy="150" r="1.1" />
        <circle cx="860" cy="90" r="1.5" />
        <circle cx="1050" cy="170" r="1.1" />
        <circle cx="1200" cy="60" r="1.5" />
        <circle cx="380" cy="230" r="1.2" />
        <circle cx="1130" cy="270" r="1.2" />
      </g>
      <circle cx="760" cy="540" r="170" fill="url(#sun)" mask="url(#sun-cuts)" />
      <g fill="#f7b6d2" opacity=".32">
        <ellipse cx="240" cy="470" rx="190" ry="34" />
        <ellipse cx="330" cy="444" rx="110" ry="30" />
        <ellipse cx="1090" cy="410" rx="210" ry="36" />
        <ellipse cx="1010" cy="384" rx="110" ry="30" />
      </g>
      <path d="M0 800 L0 700 L70 700 L70 672 L150 672 L150 712 L250 712 L250 684 L300 660 L350 684 L350 720 L470 720 L470 690 L560 690 L560 726 L700 726 L700 696 L780 696 L780 668 L850 668 L850 716 L980 716 L980 688 L1030 664 L1080 688 L1080 722 L1190 722 L1190 694 L1280 694 L1280 800 Z" fill="#1a1430" />
      <g stroke="#1a1430" strokeWidth="5" strokeLinecap="round" fill="none">
        <path d="M196 360 V800" />
        <path d="M150 392 H242" />
        <path d="M162 424 H230" />
        <path d="M1120 430 V800" />
        <path d="M1086 456 H1154" />
      </g>
      <g stroke="#1a1430" strokeWidth="1.6" fill="none">
        <path d="M0 372 Q80 410 150 392" />
        <path d="M242 392 Q660 520 1086 456" />
        <path d="M230 424 Q660 548 1086 468" />
        <path d="M1154 456 Q1220 478 1280 452" />
      </g>
      <g fill="#ffe29a" opacity=".9">
        <rect x="92" y="684" width="6" height="8" />
        <rect x="286" y="694" width="6" height="8" />
        <rect x="500" y="702" width="6" height="8" />
        <rect x="804" y="682" width="6" height="8" />
        <rect x="1016" y="698" width="6" height="8" />
        <rect x="1220" y="706" width="6" height="8" />
      </g>
    </svg>
  );
}

// `solid` paints the base color even when the desktop should show through: during the intro the native blur is off.
// shortcut: with wallpaper "none" the base color is swapped for the blur in one step when the intro ends, add a fade if that pop bothers.
export function Wallpaper({ solid }: { solid: boolean }) {
  const chosen = useStore((s) => s.wallpaper);
  const imageUrl = useStore((s) => s.imageUrl);
  const effect = useStore((s) => s.effect);
  const effects = useStore((s) => s.effects);
  // An effect this Windows cannot draw would leave a clear hole, so the scene shows instead.
  const mode = chosen === "none" && effect !== "none" && !effectWorks(effect, effects) ? "scene" : chosen;
  // With no wallpaper and no window effect the window would be a clear hole, so paint the base color.
  return (
    <>
      {(mode !== "none" || effect === "none" || solid) && (
        <div style={{ position: "absolute", inset: 0, background: "var(--base)" }}>
          {mode === "scene" && <Scene />}
          {mode === "image" && imageUrl && <img src={imageUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
        </div>
      )}
      <div style={{ position: "absolute", inset: 0, background: "var(--dim)" }} />
    </>
  );
}
