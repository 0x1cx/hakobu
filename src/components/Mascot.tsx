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

// Pass blink to drive the blink from outside; otherwise idle blinks now and then by itself.
export function Mascot({ state, blink: forced }: { state: MascotState; blink?: boolean }) {
  const [blink, setBlink] = useState(false);

  useEffect(() => {
    if (state !== "idle" || forced !== undefined) return;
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
  }, [state, forced !== undefined]);

  return (
    <pre key={state} className="mascot">
      {frame(state, forced ?? blink)}
    </pre>
  );
}
