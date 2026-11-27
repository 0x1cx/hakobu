import { useEffect, useState } from "react";
import type { MascotState } from "../store/store";

// eyes, mouth, box tag, mark after the ears
const faces: Record<MascotState, [string, string, string, string, string]> = {
  idle: ["o", "o", "w", "[ ... ]", ""],
  downloading: [">", "<", "w", "[ >>> ]", ""],
  done: ["^", "^", "v", "[ ok! ]", "  *"],
  error: [";", ";", "~", "[ ?!? ]", ""],
  sleeping: ["-", "-", ".", "[ zzz ]", "  z Z"],
};

function frame(state: MascotState, blink: boolean) {
  let [l, r, mouth, tag, mark] = faces[state];
  if (blink) [l, r] = ["-", "-"];
  return [
    `      /\\     /\\${mark}`,
    `     /  \\___/  \\`,
    `    (   ${l}   ${r}   )`,
    `    (     ${mouth}     )`,
    ` .--(")-------(")--.`,
    ` |   t o r b o x   |`,
    ` |     ${tag}     |`,
    ` '-----------------'`,
  ].join("\n");
}

export function Mascot({ state }: { state: MascotState }) {
  const [blink, setBlink] = useState(false);

  useEffect(() => {
    if (state !== "idle") return;
    let timer = 0;
    const loop = () => {
      timer = window.setTimeout(() => {
        setBlink(true);
        timer = window.setTimeout(() => {
          setBlink(false);
          loop();
        }, 160);
      }, 2500 + Math.random() * 4000);
    };
    loop();
    return () => {
      clearTimeout(timer);
      setBlink(false);
    };
  }, [state]);

  return (
    <pre key={state} className="mascot">
      {frame(state, blink)}
    </pre>
  );
}
