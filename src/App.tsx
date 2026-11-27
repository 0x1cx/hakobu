import { Wallpaper } from "./components/Wallpaper";
import { TopBar } from "./components/TopBar";
import { ReviewPanel } from "./components/ReviewPanel";
import { Intro } from "./components/Intro";
import { Downloads } from "./screens/Downloads";
import { Add } from "./screens/Add";
import { Cloud } from "./screens/Cloud";
import { Settings } from "./screens/Settings";
import { SignIn } from "./screens/SignIn";
import { useStore } from "./store/store";

const screens = { downloads: Downloads, add: Add, cloud: Cloud, settings: Settings, signin: SignIn };

export default function App() {
  const screen = useStore((s) => s.screen);
  const intro = useStore((s) => s.intro);
  const Screen = screens[screen];
  const ui = intro === "playing" ? "ui-wait" : intro === "leaving" ? "ui-in" : undefined;
  return (
    <div style={{ position: "relative", height: "100%", overflow: "hidden" }}>
      <Wallpaper />
      {intro !== "off" && <Intro />}
      <div className={ui} style={{ position: "relative", boxSizing: "border-box", height: "100%", padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
        <TopBar />
        <Screen />
      </div>
      <ReviewPanel />
    </div>
  );
}
