import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useStore } from "./store/store";
import { errorText, inTauri, notify, ready, type Torrent } from "./api";
import type { JournalKind } from "./fixtures/fixtures";

// Mirrors of the Rust types in src-tauri/src/downloader.rs, settings.rs, state.rs and commands.rs.
export type JobState = "queued" | "saving" | "paused" | "done" | "failed";
export type Job = {
  torrent_id: number;
  file_id: number;
  torrent_name: string;
  name: string;
  path: string;
  size: number;
  done: number;
  speed: number;
  state: JobState;
  error: string | null;
  done_at: number | null;
  connections: number;
};
export type Progress = { jobs: Job[]; today: number };
export type Entry = { at: number; kind: JournalKind; text: string };
export type Pick = { torrent_id: number; torrent_name: string; file_ids: number[] };
export type DlSettings = { download_dir: string; per_file: number; cap: number };
export type GetFile = { id: number; path: string; size: number; infected?: boolean };

const red = "var(--red)";

/** Loads the downloads, journal, picks and folder, then follows the downloader's events. */
export async function startLocal() {
  if (!inTauri) return;
  const set = useStore.getState().set;
  listen<Progress>("dl-progress", (e) => set({ jobs: e.payload.jobs, today: e.payload.today }));
  listen<Entry>("journal", (e) => set({ journal: [e.payload, ...useStore.getState().journal].slice(0, 200) }));
  const [p, journal, picks, dl] = await Promise.all([invoke<Progress>("downloads"), invoke<Entry[]>("journal"), invoke<Pick[]>("picks"), invoke<DlSettings>("settings")]);
  set({ jobs: p.jobs, today: p.today, journal, picks, dl });
}

function sample() {
  if (useStore.getState().source === "account") return false;
  notify("sample data: nothing happens on this pc", "var(--yellow)");
  return true;
}

async function run(cmd: string, args: Record<string, unknown>) {
  try {
    await invoke(cmd, args);
  } catch (e) {
    notify(errorText(e), red);
  }
}

/** Downloads files of a torrent that is ready on TorBox, after asking about any flagged as infected. */
export function getFiles(id: number, name: string, files: GetFile[]) {
  if (sample()) return;
  if (!files.length) return notify("pick at least one file", "var(--yellow)");
  const { set } = useStore.getState();
  const send = async () => {
    set({ picks: useStore.getState().picks.filter((p) => p.torrent_id !== id) });
    await run("get_files", { torrentId: id, torrentName: name, files: files.map((f) => ({ id: f.id, name: f.path, size: f.size })) });
  };
  const bad = files.filter((f) => f.infected);
  if (!bad.length) return send();
  set({
    confirm: {
      title: "flagged as infected",
      name: bad.length === 1 ? bad[0].path : `${bad.length} files`,
      text: "torbox marked this as infected. download it anyway?",
      action: "get anyway",
      run: send,
    },
  });
}

/** Keeps the picks; the download starts by itself once TorBox has the torrent ready. No ids means all files. */
export async function pickLater(id: number, name: string, fileIds: number[]) {
  if (sample()) return;
  const { set } = useStore.getState();
  try {
    await invoke("pick_later", { torrentId: id, torrentName: name, fileIds });
    set({ picks: [...useStore.getState().picks.filter((p) => p.torrent_id !== id), { torrent_id: id, torrent_name: name, file_ids: fileIds }] });
    notify("picks saved · the download starts when torbox has it ready", "var(--green)");
  } catch (e) {
    notify(errorText(e), red);
  }
}

/** Called after each poll: starts the picks of torrents that became ready. Files flagged infected are left out. */
export function checkPicks(torrents: Torrent[]) {
  const { picks, set } = useStore.getState();
  for (const p of picks) {
    const t = torrents.find((x) => x.id === p.torrent_id);
    if (!t || !ready(t)) continue;
    set({ picks: useStore.getState().picks.filter((x) => x.torrent_id !== p.torrent_id) });
    const files = t.files.filter((f) => !p.file_ids.length || p.file_ids.includes(f.id));
    const clean = files.filter((f) => !f.infected);
    if (clean.length < files.length) notify(`${t.name}: files flagged infected were left out, use get to fetch them`, "var(--yellow)");
    run("get_files", { torrentId: t.id, torrentName: t.name, files: clean.map((f) => ({ id: f.id, name: f.name, size: f.size })) });
  }
}

export const pauseTorrent = (id: number) => sample() || run("pause_torrent", { id });
export const resumeTorrent = (id: number) => sample() || run("resume_torrent", { id });
export const openDownload = (id: number) => sample() || run("open_download", { id });
export const removeLocal = (id: number, deleteFiles: boolean) => run("remove_local", { id, deleteFiles });

export async function changeDir() {
  if (!inTauri) return;
  try {
    useStore.getState().set({ dl: await invoke<DlSettings>("pick_download_dir") });
  } catch (e) {
    notify(errorText(e), red);
  }
}

export const openDir = () => inTauri && run("open_download_dir", {});

export async function setConnections(perFile: number, cap: number) {
  if (!inTauri) return;
  try {
    useStore.getState().set({ dl: await invoke<DlSettings>("set_connections", { perFile, cap }) });
  } catch (e) {
    notify(errorText(e), red);
  }
}
