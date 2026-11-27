const messages = {
  idle: ["( ˘ω˘ )", "waiting for magnets"],
  downloading: ["(๑>ᴗ<๑)", "nom nom, {n} files"],
  saving: ["(๑>ᴗ<๑)", "saving to disk"],
  fetching: ["(・ω・)ゞ", "torbox is fetching"],
  cached: ["(ﾉ´ヮ´)ﾉ*:･ﾟ✧", "instant"],
  doneRow: ["(ノ◕ヮ◕)ノ*:・゚✧", "all done"],
  doneMascot: ["(ノ◕ヮ◕)ノ", "all done"],
  error: ["(╥﹏╥)", "something broke"],
  sleeping: ["(－ω－)", "nothing to do, zzz"],
} as const;

export type StatusKey = keyof typeof messages;

// Kaomoji come back separately so callers can color them; with the toggle off it is empty.
export function status(key: StatusKey, kaomoji: boolean, n = 0) {
  const [kao, text] = messages[key];
  return {
    kao: kaomoji ? kao : "",
    text: text.replace("{n} files", n === 1 ? "1 file" : `${n} files`),
  };
}
