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

const sp = (n: number) => " ".repeat(n);
const stickerRow = `|${sp(6)}|${sp(19)}|${sp(6)}|`;

// 35 columns. The sticker's three inner rows stay empty: the name and the tag are laid over them in a bigger font.
function frame(state: MascotState, blink: boolean) {
  let [l, r, mouth, , mark] = faces[state];
  if (blink) [l, r] = ["-", "-"];
  return [
    `         /\\             /\\${mark}`,
    `        /  \\           /  \\`,
    `       / /\\ \\_________/ /\\ \\`,
    `      /                     \\`,
    `     |      ${l}         ${r}      |`,
    ` --- |  //       ${mouth}       //  | ---`,
    `      \\                     /`,
    `.-----(")-----------------(")-----.`,
    `|\\${sp(31)}/|`,
    `| '${"-".repeat(29)}' |`,
    `|${sp(6)}.${"-".repeat(19)}.${sp(6)}|`,
    stickerRow,
    stickerRow,
    stickerRow,
    `|${sp(6)}'${"-".repeat(19)}'${sp(6)}|`,
    `|  ^^${sp(17)}|| ||| | || |`,
    `'${"-".repeat(33)}'`,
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
    <div key={state} className="mascot">
      <pre>{frame(state, forced ?? blink)}</pre>
      <div className="mascot-label">
        <span>t o r b o x</span>
        <span>{faces[state][3]}</span>
      </div>
    </div>
  );
}
