import { invoke } from "@tauri-apps/api/core";
import { useStore } from "./store/store";
import * as fx from "./fixtures/fixtures";
import type { CloudItem, QueueItem, RowState } from "./fixtures/fixtures";
import { checkPicks, type Job } from "./downloads";

export const inTauri = "__TAURI_INTERNALS__" in window;

// Mirrors of the Rust types in src-tauri/src/api.rs and commands.rs.
export type ApiError = { code: string | null; detail: string; status: number; retry_after: number | null };
export type TorrentFile = { id: number; name: string; short_name: string; size: number; infected: boolean; zipped: boolean };
export type Torrent = {
  id: number;
  name: string;
  hash: string;
  size: number;
  progress: number;
  download_state: string;
  download_speed: number;
  eta: number;
  seeds: number;
  peers: number;
  cached: boolean;
  download_finished: boolean;
  download_present: boolean;
  created_at: string;
  files: TorrentFile[];
};
export type Me = { plan: number; premium_expires_at: string | null };
export type MagnetCheck = { hash: string | null; name: string | null; cached: boolean };
export type Added = { torrent_id: number | null; hash: string | null };
export type SignInCode = { code: string; url: string; expires_in: number };

function toError(e: unknown): ApiError {
  if (e && typeof e === "object" && "detail" in e) return e as ApiError;
  return { code: "LOCAL", detail: String(e), status: 0, retry_after: null };
}

let backoffUntil = 0;

// Every API command goes through here, so the api light, 429 back-off and lost sign-in are handled once.
export async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const set = useStore.getState().set;
  try {
    const result = await invoke<T>(cmd, args);
    set({ api: { ok: true, detail: "last call to the TorBox API worked" } });
    return result;
  } catch (e) {
    const err = toError(e);
    if (err.status === 429) backoffUntil = Date.now() + (err.retry_after ?? 60) * 1000;
    if (err.status === 401) set({ signedIn: false, screen: "signin" });
    if (err.code !== "LOCAL" && err.code !== "CANCELLED") set({ api: { ok: false, detail: err.detail } });
    throw err;
  }
}

let noticeTimer = 0;
export function notify(text: string, color = "var(--text)") {
  clearTimeout(noticeTimer);
  useStore.getState().set({ notice: { text, color } });
  noticeTimer = window.setTimeout(() => useStore.getState().set({ notice: null }), 4500);
}

export const ready = (t: Torrent) => t.download_finished && t.download_present;

// Polling: 30 s while TorBox is still fetching, else 60 s. TorBox's cached list can be 10 minutes old and its
// docs ask to bypass the cache sparingly, so a fresh list is asked for only on the first look, a look the user
// caused (an action or coming back to the window), and while TorBox is fetching or has not listed a new torrent yet.
// A torrent added in this session that is ready the first time the list shows it came from the cache.
const seen = new Set<number>();
function noteCached(torrents: Torrent[]) {
  for (const id of useStore.getState().added) {
    const t = torrents.find((x) => x.id === id);
    if (!t || seen.has(id)) continue;
    seen.add(id);
    if (t.cached || ready(t)) invoke("note_cached", { name: plain(t.name) }).catch(() => {});
  }
}

let timer = 0;
let active = false;
let running = false;
let again = false;
let fresh = true;

async function tick() {
  clearTimeout(timer);
  if (running) {
    again = true;
    return;
  }
  if (Date.now() < backoffUntil) {
    timer = window.setTimeout(tick, backoffUntil - Date.now());
    return;
  }
  running = true;
  let delay = 60000;
  const bypass = fresh;
  fresh = false;
  try {
    const torrents = await call<Torrent[]>("list_torrents", { bypass });
    useStore.getState().set({ torrents, loaded: true });
    checkPicks(torrents);
    noteCached(torrents);
    const fetching = torrents.some((t) => !t.download_finished) && !document.hidden;
    // TorBox asked for 15 to 30 s between fresh lists; faster can get the key throttled.
    if (fetching) delay = 30000;
    // TorBox can take a few seconds to list a torrent it was just sent. Without this the next look would be far away.
    const missing = useStore.getState().added.some((id) => !torrents.some((t) => t.id === id));
    const expecting = missing && Date.now() < expectUntil;
    if (expecting) delay = 5000;
    // ||= keeps a refresh() that came in during this look.
    fresh ||= fetching || expecting;
  } catch (e) {
    fresh ||= bypass;
    delay = toError(e).status === 429 ? backoffUntil - Date.now() : 30000;
  }
  running = false;
  if (!active) return;
  if (again && Date.now() >= backoffUntil) delay = 0;
  again = false;
  timer = window.setTimeout(tick, delay);
}

const onVisible = () => {
  if (!document.hidden) refresh();
};

export function startPolling() {
  active = true;
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("focus", onVisible);
  tick();
  call<Me>("me").then((me) => useStore.getState().set({ me }), () => {});
  return () => {
    active = false;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("focus", onVisible);
  };
}

/** Refresh once now, e.g. right after add, delete or reannounce. */
export function refresh() {
  fresh = true;
  if (active) tick();
}

export async function addFiles(paths: string[]) {
  const { seed, zip, source } = useStore.getState();
  if (source !== "account") return notify("sample data: sign in under settings · account to add files", "var(--yellow)");
  const files = paths.filter((p) => p.toLowerCase().endsWith(".torrent"));
  if (!files.length) return notify("only .torrent files can be added", "var(--red)");
  let sent = 0;
  for (const path of files) {
    try {
      const r = await call<Added>("add_torrent_file", { path, seed, allowZip: zip });
      markAdded(r);
      sent++;
    } catch (e) {
      notify(toError(e).detail, "var(--red)");
    }
  }
  if (sent) notify(sent === 1 ? "sent 1 torrent to torbox" : `sent ${sent} torrents to torbox`, "var(--green)");
  refresh();
}

// How long the list is checked every 5 s for a torrent that was just sent.
let expectUntil = 0;

export function markAdded(r: Added) {
  if (r.torrent_id == null) return;
  expectUntil = Date.now() + 60000;
  useStore.getState().set({ added: [...useStore.getState().added, r.torrent_id] });
}

export function errorText(e: unknown) {
  return toError(e).detail;
}

// Turning API data into the shapes the existing components draw.

function pct(t: Torrent) {
  return Math.round(Math.min(100, t.progress <= 1 ? t.progress * 100 : t.progress));
}

function rowState(t: Torrent): RowState {
  if (ready(t)) return "cached";
  const s = t.download_state.toLowerCase();
  return s.includes("stalled") || s.includes("error") || s === "missingfiles" ? "error" : "fetching";
}

// TorBox sends some names with HTML entities in them (&#039;, &rsquo;). A textarea decodes entities without parsing tags.
const decoder = document.createElement("textarea");
function plain(s: string) {
  if (!s.includes("&")) return s;
  decoder.innerHTML = s;
  return decoder.value;
}

function toQueueItem(t: Torrent): QueueItem {
  const prefix = `${t.name}/`;
  return {
    id: t.id,
    name: plain(t.name),
    state: rowState(t),
    progress: ready(t) ? 100 : pct(t),
    size: t.size,
    seeds: t.seeds,
    eta: Math.round(t.eta),
    reason: t.download_state,
    ready: ready(t),
    files: t.files.map((f) => ({ id: f.id, name: plain(f.name.startsWith(prefix) ? f.name.slice(prefix.length) : f.name), path: f.name, size: f.size, picked: true, infected: f.infected })),
  };
}

// A torrent with downloads on this pc: its row shows the local state instead of the TorBox one.
function localRow(id: number, name: string, jobs: Job[], t?: Torrent): QueueItem {
  const sum = (f: (j: Job) => number) => jobs.reduce((n, j) => n + f(j), 0);
  const size = sum((j) => j.size);
  const done = sum((j) => j.done);
  const speed = sum((j) => j.speed);
  const active = jobs.filter((j) => j.state === "queued" || j.state === "saving");
  const failed = jobs.find((j) => j.state === "failed");
  const state: RowState = active.length ? "saving" : failed ? "error" : jobs.some((j) => j.state === "paused") ? "paused" : "done";
  const base = t ? toQueueItem(t) : { id, name, files: jobs.map((j) => ({ id: j.file_id, name: j.name, path: j.name, size: j.size, picked: true })) };
  const doneAt = Math.max(...jobs.map((j) => j.done_at ?? 0));
  return {
    ...base,
    state,
    local: true,
    ready: true,
    size,
    progress: state === "done" ? 100 : size ? Math.floor((done * 100) / size) : 0,
    speed,
    eta: speed > 0 ? Math.round((size - done) / speed) : 0,
    savedMinutesAgo: Math.max(0, Math.round((Date.now() - doneAt) / 60000)),
    reason: failed?.error ?? (active.length && active.every((j) => j.state === "queued") ? "waiting its turn" : undefined),
  };
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

const plans = ["free", "essential", "pro", "standard"];

function expiresText(at: string | null | undefined) {
  const ms = at ? Date.parse(at) - Date.now() : NaN;
  if (Number.isNaN(ms)) return "no premium";
  const days = Math.ceil(ms / 86400000);
  return days < 0 ? "expired" : days === 1 ? "in 1 day" : `in ${days} days`;
}

/** The data every screen draws: the fixtures, or the signed-in account. */
export function useData() {
  const source = useStore((s) => s.source);
  const torrents = useStore((s) => s.torrents);
  const me = useStore((s) => s.me);
  const added = useStore((s) => s.added);
  const jobs = useStore((s) => s.jobs);
  const today = useStore((s) => s.today);
  const entries = useStore((s) => s.journal);
  if (source === "fixtures") {
    return { live: false, queue: fx.queue, cloud: fx.cloud, journal: fx.journal, plan: fx.account.plan, expires: `in ${fx.account.expiresInDays} days`, savedToday: fx.account.savedToday };
  }
  // The queue shows what TorBox is still fetching, what was added in this session, and what has downloads on this pc.
  const local = new Map<number, Job[]>();
  for (const j of jobs) local.set(j.torrent_id, [...(local.get(j.torrent_id) ?? []), j]);
  const queue = torrents.flatMap((t) => (local.has(t.id) ? [localRow(t.id, t.name, local.get(t.id)!, t)] : !ready(t) || added.includes(t.id) ? [toQueueItem(t)] : []));
  for (const [id, js] of local) if (!torrents.some((t) => t.id === id)) queue.push(localRow(id, plain(js[0].torrent_name), js));
  const journal = entries.map((e) => ({ time: clock(e.at), kind: e.kind, text: e.text }));
  const cloud: CloudItem[] = torrents.map((t) => ({ id: t.id, name: plain(t.name), size: t.size, added: t.created_at.slice(0, 10), cached: ready(t), progress: ready(t) ? 100 : pct(t) }));
  return { live: true, queue, cloud, journal, plan: me ? plans[me.plan] ?? `plan ${me.plan}` : "…", expires: me ? expiresText(me.premium_expires_at) : "…", savedToday: today };
}
