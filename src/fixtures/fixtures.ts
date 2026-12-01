// Hand-written sample data for the look. Titles are freely licensed; ids and hashes are made up.

export type RowState = "saving" | "paused" | "fetching" | "cached" | "done" | "error";

/** `path` is the full name from TorBox, folders included; `name` is what the files tile shows. */
export type TorrentFile = { id?: number; name: string; path?: string; size: number; picked: boolean; infected?: boolean };

export type QueueItem = {
  id: number;
  name: string;
  state: RowState;
  progress: number;
  files: TorrentFile[];
  size?: number;
  speed?: number;
  eta?: number;
  seeds?: number;
  savedMinutesAgo?: number;
  reason?: string;
  /** The row is about a download on this pc, not about TorBox. */
  local?: boolean;
  /** Ready on TorBox, so its files can be downloaded now. */
  ready?: boolean;
};

const KB = 1024;
const MB = KB * 1024;
const GB = MB * 1024;

export const queue: QueueItem[] = [
  {
    id: 101,
    name: "archlinux-2026.11.01-x86_64.iso",
    state: "saving",
    progress: 64,
    speed: 52.4 * MB,
    eta: 9,
    files: [{ name: "archlinux-2026.11.01-x86_64.iso", size: 1.3 * GB, picked: true }],
  },
  {
    id: 102,
    name: "tears-of-steel-1080p",
    state: "fetching",
    progress: 31,
    seeds: 38,
    eta: 260,
    files: [
      { name: "tears_of_steel_1080p.mov", size: 6.6 * GB, picked: true },
      { name: "subs/en.srt", size: 48 * KB, picked: true },
      { name: "subs/es.srt", size: 51 * KB, picked: false },
      { name: "poster.png", size: 2.1 * MB, picked: false },
      { name: "readme.txt", size: 2 * KB, picked: false },
    ],
  },
  {
    id: 103,
    name: "debian-13.2.0-amd64-netinst.iso",
    state: "paused",
    progress: 42,
    files: [{ name: "debian-13.2.0-amd64-netinst.iso", size: 754 * MB, picked: true }],
  },
  {
    id: 104,
    name: "fedora-workstation-live-x86_64.iso",
    state: "cached",
    progress: 100,
    files: [{ name: "fedora-workstation-live-x86_64.iso", size: 2.4 * GB, picked: true }],
  },
  {
    id: 105,
    name: "Sintel.2010.4K.mkv",
    state: "done",
    progress: 100,
    savedMinutesAgo: 4,
    files: [{ name: "Sintel.2010.4K.mkv", size: 2.0 * GB, picked: true }],
  },
  {
    id: 106,
    name: "nixos-gnome-x86_64-linux.iso",
    state: "error",
    progress: 8,
    seeds: 0,
    reason: "stalled",
    files: [{ name: "nixos-gnome-x86_64-linux.iso", size: 3.1 * GB, picked: true }],
  },
];

export type JournalKind = "add" | "cache" | "done" | "warn" | "update";

export const journal: { time: string; kind: JournalKind; text: string }[] = [
  { time: "19:31:02", kind: "done", text: "Sintel.2010.4K.mkv saved to Downloads\\torbox" },
  { time: "19:30:41", kind: "cache", text: "fedora iso was already cached, ready instantly" },
  { time: "19:29:17", kind: "add", text: "archlinux-2026.11.01-x86_64.iso sent to torbox" },
  { time: "19:28:55", kind: "warn", text: "nixos iso stalled with 0 seeds, retrying in 5 min" },
  { time: "19:20:08", kind: "add", text: "tears-of-steel-1080p sent to torbox" },
];

export const account = {
  plan: "standard",
  expiresInDays: 23,
  savedToday: 2.0 * GB,
};

export type CloudItem = { id: number; name: string; size: number; added: string; cached: boolean; progress: number };

export const cloud: CloudItem[] = [
  { id: 101, name: "archlinux-2026.11.01-x86_64.iso", size: 1.3 * GB, added: "2026-11-26", cached: true, progress: 100 },
  { id: 102, name: "tears-of-steel-1080p", size: 6.6 * GB, added: "2026-11-26", cached: false, progress: 31 },
  { id: 103, name: "debian-13.2.0-amd64-netinst.iso", size: 754 * MB, added: "2026-11-25", cached: true, progress: 100 },
  { id: 104, name: "fedora-workstation-live-x86_64.iso", size: 2.4 * GB, added: "2026-11-25", cached: true, progress: 100 },
  { id: 105, name: "Sintel.2010.4K.mkv", size: 2.0 * GB, added: "2026-11-24", cached: true, progress: 100 },
  { id: 106, name: "nixos-gnome-x86_64-linux.iso", size: 3.1 * GB, added: "2026-11-24", cached: false, progress: 8 },
  { id: 107, name: "big-buck-bunny-1080p", size: 885 * MB, added: "2026-11-20", cached: true, progress: 100 },
  { id: 108, name: "elephants-dream-1080p", size: 1.1 * GB, added: "2026-11-18", cached: true, progress: 100 },
  { id: 109, name: "cosmos-laundromat-2k", size: 3.4 * GB, added: "2026-11-12", cached: true, progress: 100 },
];

export const magnets = [
  { hash: "c0ffee00c0ffee00c0ffee00c0ffee00c0ffee01", name: "big-buck-bunny-1080p", cached: true },
  { hash: "c0ffee00c0ffee00c0ffee00c0ffee00c0ffee02", name: "spring-2019-4k", cached: true },
  { hash: "c0ffee00c0ffee00c0ffee00c0ffee00c0ffee03", name: "agent-327-operation-barbershop", cached: false },
];
