// Ranged multi-connection downloads with a sidecar for resume (PLAN.md section 3, Downloader).
//
// Download links carry a secret, so no URL is ever logged, stored, put in an event, or
// returned. reqwest errors pass through `without_url()` before their text is used.

use crate::api::ApiError;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::future::Future;
use std::io::SeekFrom;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncSeekExt, AsyncWriteExt};
use tokio::sync::{Semaphore, mpsc};
use tokio::task::{JoinHandle, JoinSet};
use tokio_util::sync::CancellationToken;

pub type LinkFuture = Pin<Box<dyn Future<Output = Result<String, ApiError>> + Send>>;
/// Gets a fresh link for (torrent id, file id): `requestdl` in the app, a local server in the tests.
pub type Links = Arc<dyn Fn(i64, i64) -> LinkFuture + Send + Sync>;

/// Bytes gathered in memory before each write, so a written chunk is always counted whole.
const WRITE_BUF: usize = if cfg!(test) { 64 << 10 } else { 1 << 20 };
const RETRIES: u32 = 3;

pub struct Config {
    pub per_file: usize,
    pub min_segment: u64,
    pub backoff: Duration,
}

impl Default for Config {
    fn default() -> Self {
        Config { per_file: 8, min_segment: 8 << 20, backoff: Duration::from_secs(1) }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    Queued,
    Saving,
    Paused,
    Done,
    Failed,
}

/// What the app keeps across restarts for each download. It holds no URL.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Record {
    pub torrent_id: i64,
    pub file_id: i64,
    pub torrent_name: String,
    pub name: String,
    /// The final file. Until it is done the data is in `<path>.part`.
    pub path: PathBuf,
    pub size: u64,
    pub state: State,
    pub error: Option<String>,
    pub done_at: Option<u64>,
}

/// One download as the UI draws it.
#[derive(Clone, Debug, Serialize)]
pub struct View {
    pub torrent_id: i64,
    pub file_id: i64,
    pub torrent_name: String,
    pub name: String,
    pub path: String,
    pub size: u64,
    pub done: u64,
    pub speed: f64,
    pub state: State,
    pub error: Option<String>,
    pub done_at: Option<u64>,
    pub connections: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Segment {
    pub start: u64,
    /// Exclusive.
    pub end: u64,
    pub done: u64,
}

/// `<name>.part.json`: enough to pick up where a download stopped. Never a URL.
#[derive(Debug, Serialize, Deserialize)]
struct Sidecar {
    torrent_id: i64,
    file_id: i64,
    size: u64,
    validator: Option<String>,
    segments: Vec<Segment>,
}

#[derive(Debug)]
pub enum Event {
    /// A journal line: kind (`add`, `cache`, `done`, `warn`) and text.
    Journal(&'static str, String),
    /// A download changed state, so the records are worth saving.
    Changed,
}

type Key = (i64, i64);

struct Job {
    rec: Record,
    done: Arc<AtomicU64>,
    connections: usize,
    cancel: Option<CancellationToken>,
    task: Option<JoinHandle<()>>,
    running: bool,
    run: u64,
    samples: VecDeque<(Instant, u64)>,
}

enum Stop {
    Cancelled,
    Failed(String),
}

enum Attempt {
    Cancelled,
    Expired,
    Other(String),
}

pub struct Downloader {
    http: reqwest::Client,
    links: Links,
    per_file: AtomicU64,
    min_segment: u64,
    backoff: Duration,
    sem: Arc<Semaphore>,
    cap: Mutex<usize>,
    jobs: Mutex<HashMap<Key, Job>>,
    events: mpsc::UnboundedSender<Event>,
    today: Mutex<(String, u64)>,
}

/// Splits a file into segments of at least `min` bytes, at most `max` of them.
pub fn split(size: u64, max: usize, min: u64) -> Vec<Segment> {
    let n = (size / min.max(1)).clamp(1, max.max(1) as u64);
    let len = size / n;
    (0..n).map(|i| Segment { start: i * len, end: if i == n - 1 { size } else { (i + 1) * len }, done: 0 }).collect()
}

pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

pub fn local_day() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

/// The local date of a time in milliseconds since 1970.
pub fn day_of(ms: u64) -> String {
    use chrono::TimeZone;
    chrono::Local.timestamp_millis_opt(ms as i64).single().map(|t| t.format("%Y-%m-%d").to_string()).unwrap_or_default()
}

fn with_ext(path: &Path, ext: &str) -> PathBuf {
    let mut s = path.as_os_str().to_owned();
    s.push(ext);
    PathBuf::from(s)
}

fn part_of(path: &Path) -> PathBuf {
    with_ext(path, ".part")
}

fn sidecar_of(path: &Path) -> PathBuf {
    with_ext(path, ".part.json")
}

/// `name.ext`, then `name (1).ext`, `name (2).ext`... until `taken` says no.
fn free_name(path: &Path, taken: impl Fn(&Path) -> bool) -> PathBuf {
    if !taken(path) {
        return path.to_path_buf();
    }
    let stem = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let ext = path.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    (1..).map(|i| path.with_file_name(format!("{stem} ({i}){ext}"))).find(|p| !taken(p)).unwrap()
}

fn read_sidecar(path: &Path) -> Option<Sidecar> {
    serde_json::from_slice(&std::fs::read(sidecar_of(path)).ok()?).ok()
}

fn file_name(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

fn net(e: reqwest::Error) -> String {
    e.without_url().to_string()
}

/// The result of `Range: bytes=0-0`.
struct Probe {
    ranged: bool,
    size: Option<u64>,
    validator: Option<String>,
}

/// The link shared by the segments of one file. `link_gen` goes up with each fresh link, so
/// segments that all see the old link expire at once ask for only one new link.
struct Link {
    url: tokio::sync::Mutex<(String, u32)>,
}

/// One running file: what its segment tasks share.
struct Run {
    key: Key,
    part: PathBuf,
    ranged: bool,
    link: Link,
    segments: Vec<(u64, u64, AtomicU64)>,
    done: Arc<AtomicU64>,
    cancel: CancellationToken,
}

impl Downloader {
    pub fn new(links: Links, cfg: Config, cap: usize, events: mpsc::UnboundedSender<Event>) -> Arc<Self> {
        let builder = reqwest::Client::builder()
            // HTTP/1 only, so 8 ranges are 8 real connections. No auth header is ever set on this client.
            .http1_only()
            .user_agent(concat!("TorBoxClient/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(Duration::from_secs(20))
            .read_timeout(Duration::from_secs(30));
        // The tests talk to 127.0.0.1, which a system proxy must not intercept.
        let builder = if cfg!(test) { builder.no_proxy() } else { builder };
        Arc::new(Downloader {
            http: builder.build().expect("download client"),
            links,
            per_file: AtomicU64::new(cfg.per_file.max(1) as u64),
            min_segment: cfg.min_segment,
            backoff: cfg.backoff,
            sem: Arc::new(Semaphore::new(cap.max(1))),
            cap: Mutex::new(cap.max(1)),
            jobs: Mutex::new(HashMap::new()),
            events,
            today: Mutex::new((local_day(), 0)),
        })
    }

    pub fn set_per_file(&self, n: usize) {
        self.per_file.store(n.max(1) as u64, Ordering::Relaxed);
    }

    /// Changes the global connection cap. Lowering it takes effect as running connections finish.
    pub fn set_cap(&self, n: usize) {
        let n = n.max(1);
        let old = std::mem::replace(&mut *self.cap.lock().unwrap(), n);
        if n > old {
            self.sem.add_permits(n - old);
        } else if n < old {
            let sem = self.sem.clone();
            tokio::spawn(async move {
                if let Ok(p) = sem.acquire_many_owned((old - n) as u32).await {
                    p.forget();
                }
            });
        }
    }

    pub fn note(&self, kind: &'static str, text: String) {
        let _ = self.events.send(Event::Journal(kind, text));
    }

    fn changed(&self) {
        let _ = self.events.send(Event::Changed);
    }

    /// Bytes written to disk since local midnight. `restore_today` seeds it after a restart.
    pub fn today(&self) -> (String, u64) {
        let mut t = self.today.lock().unwrap();
        let day = local_day();
        if t.0 != day {
            *t = (day, 0);
        }
        t.clone()
    }

    pub fn restore_today(&self, day: &str, bytes: u64) {
        let mut t = self.today.lock().unwrap();
        if t.0 == day {
            t.1 += bytes;
        }
    }

    fn count_today(&self, n: u64) {
        let mut t = self.today.lock().unwrap();
        let day = local_day();
        if t.0 != day {
            *t = (day, 0);
        }
        t.1 += n;
    }

    /// Puts saved downloads back after a restart. Unfinished ones come back paused.
    pub fn restore(&self, records: Vec<Record>) {
        let mut jobs = self.jobs.lock().unwrap();
        for mut rec in records {
            if matches!(rec.state, State::Queued | State::Saving) {
                rec.state = State::Paused;
            }
            let done = match rec.state {
                State::Done => rec.size,
                _ => read_sidecar(&rec.path).map(|s| s.segments.iter().map(|g| g.done).sum()).unwrap_or(0),
            };
            let key = (rec.torrent_id, rec.file_id);
            jobs.insert(key, Job { rec, done: Arc::new(AtomicU64::new(done)), connections: 0, cancel: None, task: None, running: false, run: 0, samples: VecDeque::new() });
        }
    }

    pub fn records(&self) -> Vec<Record> {
        self.jobs.lock().unwrap().values().map(|j| j.rec.clone()).collect()
    }

    pub fn any_active(&self) -> bool {
        self.jobs.lock().unwrap().values().any(|j| matches!(j.rec.state, State::Queued | State::Saving))
    }

    pub fn views(&self) -> Vec<View> {
        let now = Instant::now();
        let mut jobs = self.jobs.lock().unwrap();
        let mut out: Vec<View> = jobs
            .values_mut()
            .map(|j| {
                let done = j.done.load(Ordering::Relaxed);
                // Speed is the average over about the last 3 seconds of samples.
                let mut speed = 0.0;
                if j.rec.state == State::Saving {
                    j.samples.push_back((now, done));
                    while j.samples.len() > 2 && now.duration_since(j.samples[0].0) > Duration::from_secs(3) {
                        j.samples.pop_front();
                    }
                    let (t0, d0) = j.samples[0];
                    let secs = now.duration_since(t0).as_secs_f64();
                    if secs > 0.2 {
                        speed = done.saturating_sub(d0) as f64 / secs;
                    }
                } else {
                    j.samples.clear();
                }
                View {
                    torrent_id: j.rec.torrent_id,
                    file_id: j.rec.file_id,
                    torrent_name: j.rec.torrent_name.clone(),
                    name: j.rec.name.clone(),
                    path: j.rec.path.to_string_lossy().into_owned(),
                    size: j.rec.size,
                    done,
                    speed,
                    state: j.rec.state,
                    error: j.rec.error.clone(),
                    done_at: j.rec.done_at,
                    connections: j.connections,
                }
            })
            .collect();
        out.sort_by_key(|v| (v.torrent_id, v.file_id));
        out
    }

    /// Starts a file, or resumes it if it is already known and not running. `path` is the
    /// safe target path (see paths.rs); a free name is chosen next to it if it is taken.
    pub async fn add(self: &Arc<Self>, torrent_id: i64, torrent_name: &str, file_id: i64, name: &str, path: PathBuf, size: u64) {
        let key = (torrent_id, file_id);
        let known = self.jobs.lock().unwrap().get(&key).map(|j| j.rec.state);
        match known {
            Some(State::Queued | State::Saving) => return,
            Some(State::Paused | State::Failed) => return self.resume(torrent_id, file_id).await,
            _ => {}
        }
        {
            let mut jobs = self.jobs.lock().unwrap();
            let busy: Vec<PathBuf> = jobs.values().filter(|j| j.rec.state != State::Done).map(|j| j.rec.path.clone()).collect();
            // A part file left from an earlier run of this same file is picked up again.
            let ours = read_sidecar(&path).is_some_and(|s| s.torrent_id == torrent_id && s.file_id == file_id);
            let path = if ours && !path.exists() { path } else { free_name(&path, |p| p.exists() || part_of(p).exists() || busy.iter().any(|b| b == p)) };
            let rec = Record { torrent_id, file_id, torrent_name: torrent_name.into(), name: name.into(), path, size, state: State::Queued, error: None, done_at: None };
            jobs.insert(key, Job { rec, done: Arc::new(AtomicU64::new(0)), connections: 0, cancel: None, task: None, running: false, run: 0, samples: VecDeque::new() });
        }
        self.start(key);
    }

    fn start(self: &Arc<Self>, key: Key) {
        let mut jobs = self.jobs.lock().unwrap();
        let Some(job) = jobs.get_mut(&key) else { return };
        if job.running {
            return;
        }
        job.running = true;
        let cancel = CancellationToken::new();
        job.cancel = Some(cancel.clone());
        job.rec.state = State::Queued;
        job.rec.error = None;
        job.run += 1;
        let run = job.run;
        let me = self.clone();
        job.task = Some(tokio::spawn(async move {
            let result = me.fetch(key, &cancel).await;
            me.finish(key, run, result);
        }));
        drop(jobs);
        self.changed();
    }

    fn finish(&self, key: Key, run: u64, result: Result<(), Stop>) {
        let mut jobs = self.jobs.lock().unwrap();
        let Some(job) = jobs.get_mut(&key) else { return };
        if job.run != run {
            return;
        }
        job.running = false;
        job.cancel = None;
        match result {
            Ok(()) => job.rec.state = State::Done,
            Err(Stop::Cancelled) => {
                if job.rec.state != State::Done {
                    job.rec.state = State::Paused;
                }
            }
            Err(Stop::Failed(why)) => {
                job.rec.state = State::Failed;
                let _ = self.events.send(Event::Journal("warn", format!("{} failed: {why}", job.rec.name)));
                job.rec.error = Some(why);
            }
        }
        drop(jobs);
        self.changed();
    }

    /// Local pause: stops the connections and keeps the part file and its sidecar.
    pub fn pause(&self, torrent_id: i64, file_id: i64) {
        let mut jobs = self.jobs.lock().unwrap();
        if let Some(job) = jobs.get_mut(&(torrent_id, file_id)) {
            if matches!(job.rec.state, State::Queued | State::Saving) {
                job.rec.state = State::Paused;
                if let Some(c) = &job.cancel {
                    c.cancel();
                }
            }
        }
        drop(jobs);
        self.changed();
    }

    /// Resume after a pause, a failure, or a restart. Waits for a stopping run to let go of the file first.
    pub async fn resume(self: &Arc<Self>, torrent_id: i64, file_id: i64) {
        let key = (torrent_id, file_id);
        loop {
            let running = match self.jobs.lock().unwrap().get(&key) {
                Some(j) if matches!(j.rec.state, State::Paused | State::Failed) => j.running,
                _ => return,
            };
            if !running {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        self.start(key);
    }

    /// Forgets a download. With `delete_files`, also deletes its part file, sidecar and finished file.
    pub async fn remove(&self, torrent_id: i64, file_id: i64, delete_files: bool) {
        let job = self.jobs.lock().unwrap().remove(&(torrent_id, file_id));
        let Some(mut job) = job else { return };
        if let Some(c) = &job.cancel {
            c.cancel();
        }
        if let Some(t) = job.task.take() {
            let _ = t.await;
        }
        if delete_files {
            let _ = std::fs::remove_file(part_of(&job.rec.path));
            let _ = std::fs::remove_file(sidecar_of(&job.rec.path));
            if job.rec.state == State::Done {
                let _ = std::fs::remove_file(&job.rec.path);
            }
        }
        self.changed();
    }

    pub fn keys_for(&self, torrent_id: i64) -> Vec<i64> {
        self.jobs.lock().unwrap().keys().filter(|k| k.0 == torrent_id).map(|k| k.1).collect()
    }

    async fn link(&self, key: Key) -> Result<String, Stop> {
        (self.links)(key.0, key.1).await.map_err(|e| Stop::Failed(format!("no download link: {}", e.detail)))
    }

    async fn backoff(&self, failures: u32, cancel: &CancellationToken) -> Result<(), Stop> {
        let wait = self.backoff * 2u32.pow(failures.saturating_sub(1).min(5));
        tokio::select! {
            _ = tokio::time::sleep(wait) => Ok(()),
            _ = cancel.cancelled() => Err(Stop::Cancelled),
        }
    }

    async fn probe(&self, url: &str, cancel: &CancellationToken) -> Result<Probe, Attempt> {
        let req = self.http.get(url).header(reqwest::header::RANGE, "bytes=0-0");
        let res = tokio::select! {
            r = req.send() => r.map_err(|e| Attempt::Other(net(e)))?,
            _ = cancel.cancelled() => return Err(Attempt::Cancelled),
        };
        let status = res.status().as_u16();
        let header = |n: reqwest::header::HeaderName| res.headers().get(n).and_then(|v| v.to_str().ok()).map(str::to_string);
        let validator = header(reqwest::header::ETAG).or_else(|| header(reqwest::header::LAST_MODIFIED));
        match status {
            401 | 403 | 410 => Err(Attempt::Expired),
            206 => {
                // `Content-Range: bytes 0-0/<total>` gives the size.
                let size = header(reqwest::header::CONTENT_RANGE).and_then(|r| r.rsplit('/').next().and_then(|t| t.trim().parse::<u64>().ok()));
                match size {
                    Some(s) if s > 0 => Ok(Probe { ranged: true, size: Some(s), validator }),
                    _ => Ok(Probe { ranged: false, size: None, validator }),
                }
            }
            200 | 416 => Ok(Probe { ranged: false, size: if status == 200 { res.content_length() } else { None }, validator }),
            _ => Err(Attempt::Other(format!("the server answered {status}"))),
        }
    }

    async fn fetch(self: &Arc<Self>, key: Key, cancel: &CancellationToken) -> Result<(), Stop> {
        let (path, name, size_hint) = {
            let jobs = self.jobs.lock().unwrap();
            let j = jobs.get(&key).ok_or(Stop::Cancelled)?;
            (j.rec.path.clone(), j.rec.name.clone(), j.rec.size)
        };
        let part = part_of(&path);

        // Get a link and probe it, as one connection under the global cap.
        let mut url = self.link(key).await?;
        let mut link_gen = 0;
        let probe = {
            let _permit = tokio::select! {
                p = self.sem.clone().acquire_owned() => p.map_err(|_| Stop::Cancelled)?,
                _ = cancel.cancelled() => return Err(Stop::Cancelled),
            };
            let mut failures = 0;
            let mut refreshed = false;
            loop {
                match self.probe(&url, cancel).await {
                    Ok(p) => break p,
                    Err(Attempt::Cancelled) => return Err(Stop::Cancelled),
                    Err(Attempt::Expired) if !refreshed => {
                        refreshed = true;
                        url = self.link(key).await?;
                        link_gen += 1;
                    }
                    Err(Attempt::Expired) => return Err(Stop::Failed("the download link was refused".into())),
                    Err(Attempt::Other(why)) => {
                        failures += 1;
                        if failures > RETRIES {
                            return Err(Stop::Failed(why));
                        }
                        self.backoff(failures, cancel).await?;
                    }
                }
            }
        };

        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|_| Stop::Failed("could not create the folder".into()))?;
        }
        let size = probe.size.unwrap_or(size_hint);
        let old = read_sidecar(&path);
        let had_part = old.is_some();
        let fits = |s: &Sidecar| probe.ranged && s.torrent_id == key.0 && s.file_id == key.1 && s.size == size && s.validator == probe.validator && std::fs::metadata(&part).is_ok_and(|m| m.len() == size);
        let segments = match old.filter(fits) {
            Some(s) => s.segments,
            None => {
                if had_part && probe.ranged {
                    self.note("warn", format!("{name} changed on the server or its part file did not match, starting it over"));
                }
                let f = std::fs::File::create(&part).map_err(|_| Stop::Failed("could not create the part file".into()))?;
                if probe.ranged {
                    f.set_len(size).map_err(|_| Stop::Failed("not enough room for the file".into()))?;
                    split(size, self.per_file.load(Ordering::Relaxed) as usize, self.min_segment)
                } else {
                    // shortcut: the size is unknown here, so the single segment is open-ended.
                    vec![Segment { start: 0, end: u64::MAX, done: 0 }]
                }
            }
        };

        let run = Arc::new(Run {
            key,
            part: part.clone(),
            ranged: probe.ranged,
            link: Link { url: tokio::sync::Mutex::new((url, link_gen)) },
            segments: segments.iter().map(|s| (s.start, s.end, AtomicU64::new(s.done))).collect(),
            done: Arc::new(AtomicU64::new(segments.iter().map(|s| s.done).sum())),
            cancel: cancel.child_token(),
        });
        let n = segments.len();
        {
            let mut jobs = self.jobs.lock().unwrap();
            let j = jobs.get_mut(&key).ok_or(Stop::Cancelled)?;
            if j.rec.state != State::Queued {
                return Err(Stop::Cancelled);
            }
            j.rec.state = State::Saving;
            j.rec.size = size;
            j.connections = n;
            j.done = run.done.clone();
        }
        self.changed();
        if probe.ranged {
            self.note("add", format!("saving {name} · {} · {n} {}", size_text(size), if n == 1 { "connection" } else { "connections" }));
        } else {
            self.note("warn", format!("{name}: the server did not honor ranges, so one connection and no resume"));
        }
        let sidecar = |run: &Run| Sidecar {
            torrent_id: key.0,
            file_id: key.1,
            size,
            validator: probe.validator.clone(),
            segments: run.segments.iter().map(|(s, e, d)| Segment { start: *s, end: *e, done: d.load(Ordering::Relaxed) }).collect(),
        };
        let write_sidecar = |run: &Run| {
            // Written next to it and renamed over it, so a crash never leaves half a sidecar.
            let tmp = with_ext(&path, ".part.json.tmp");
            if std::fs::write(&tmp, serde_json::to_vec(&sidecar(run)).unwrap_or_default()).is_ok() {
                let _ = std::fs::rename(&tmp, sidecar_of(&path));
            }
        };
        write_sidecar(&run);

        let mut set = JoinSet::new();
        for i in 0..n {
            let me = self.clone();
            let run = run.clone();
            set.spawn(async move { me.segment(&run, i).await });
        }
        let mut result = Ok(());
        let mut tick = tokio::time::interval(Duration::from_secs(1));
        loop {
            tokio::select! {
                r = set.join_next() => match r {
                    None => break,
                    Some(Ok(Ok(()))) => {}
                    Some(Ok(Err(stop))) => {
                        if result.is_ok() {
                            result = Err(stop);
                            run.cancel.cancel();
                        }
                    }
                    Some(Err(_)) => {
                        if result.is_ok() {
                            result = Err(Stop::Failed("a download task stopped unexpectedly".into()));
                            run.cancel.cancel();
                        }
                    }
                },
                _ = tick.tick() => write_sidecar(&run),
            }
        }
        write_sidecar(&run);
        if cancel.is_cancelled() {
            return Err(Stop::Cancelled);
        }
        result?;

        let got = run.done.load(Ordering::Relaxed);
        let len = std::fs::metadata(&part).map(|m| m.len()).unwrap_or(0);
        if probe.ranged && (got != size || len != size) {
            return Err(Stop::Failed(format!("size check failed: {got} of {size} bytes")));
        }
        if !probe.ranged {
            if let Some(expected) = probe.size {
                if got != expected {
                    return Err(Stop::Failed(format!("size check failed: {got} of {expected} bytes")));
                }
            }
            std::fs::OpenOptions::new().write(true).open(&part).and_then(|f| f.set_len(got)).map_err(|_| Stop::Failed("could not finish the part file".into()))?;
        }
        // Never overwrite: a file that appeared meanwhile keeps its name and this one gets ` (1)`.
        let target = free_name(&path, |p| p.exists());
        std::fs::rename(&part, &target).map_err(|_| Stop::Failed("could not rename the finished file".into()))?;
        let _ = std::fs::remove_file(sidecar_of(&path));
        {
            let mut jobs = self.jobs.lock().unwrap();
            if let Some(j) = jobs.get_mut(&key) {
                j.rec.path = target.clone();
                j.rec.size = got;
                j.rec.done_at = Some(now_ms());
            }
        }
        let how = if probe.ranged { format!(" · {n} {}", if n == 1 { "connection" } else { "connections" }) } else { " · one connection".into() };
        self.note("done", format!("{} saved{how}", file_name(&target)));
        Ok(())
    }

    /// One connection: fetches segment `i` from where it stopped, with retries.
    async fn segment(&self, run: &Run, i: usize) -> Result<(), Stop> {
        let (start, end, done) = (&run.segments[i].0, &run.segments[i].1, &run.segments[i].2);
        let _permit = tokio::select! {
            p = self.sem.clone().acquire_owned() => p.map_err(|_| Stop::Cancelled)?,
            _ = run.cancel.cancelled() => return Err(Stop::Cancelled),
        };
        let mut failures = 0;
        let mut refreshed = false;
        loop {
            if !run.ranged {
                // Without ranges every attempt starts at byte 0.
                run.done.fetch_sub(done.swap(0, Ordering::Relaxed), Ordering::Relaxed);
            }
            let from = start + done.load(Ordering::Relaxed);
            if run.ranged && from >= *end {
                return Ok(());
            }
            let (url, link_gen) = run.link.url.lock().await.clone();
            let before = done.load(Ordering::Relaxed);
            match self.stream(run, i, &url, from).await {
                Ok(()) if !run.ranged || start + done.load(Ordering::Relaxed) >= *end => return Ok(()),
                Ok(()) => failures = if done.load(Ordering::Relaxed) > before { 1 } else { failures + 1 },
                Err(Attempt::Cancelled) => return Err(Stop::Cancelled),
                Err(Attempt::Expired) if !refreshed => {
                    refreshed = true;
                    let mut link = run.link.url.lock().await;
                    if link.1 == link_gen {
                        *link = (self.link(run.key).await?, link_gen + 1);
                    }
                    continue;
                }
                Err(Attempt::Expired) => return Err(Stop::Failed("the download link was refused".into())),
                Err(Attempt::Other(why)) => {
                    // Progress means the connection worked for a while, so the count starts over.
                    failures = if done.load(Ordering::Relaxed) > before { 1 } else { failures + 1 };
                    if failures > RETRIES {
                        return Err(Stop::Failed(why));
                    }
                }
            }
            if failures > RETRIES {
                return Err(Stop::Failed("the server kept closing the connection early".into()));
            }
            tokio::select! {
                _ = tokio::time::sleep(self.backoff * 2u32.pow(failures.saturating_sub(1).min(5))) => {}
                _ = run.cancel.cancelled() => return Err(Stop::Cancelled),
            }
        }
    }

    async fn stream(&self, run: &Run, i: usize, url: &str, from: u64) -> Result<(), Attempt> {
        let (_, end, done) = (&run.segments[i].0, run.segments[i].1, &run.segments[i].2);
        let mut req = self.http.get(url);
        if run.ranged {
            req = req.header(reqwest::header::RANGE, format!("bytes={from}-{}", end - 1));
        }
        let mut res = tokio::select! {
            r = req.send() => r.map_err(|e| Attempt::Other(net(e)))?,
            _ = run.cancel.cancelled() => return Err(Attempt::Cancelled),
        };
        let status = res.status().as_u16();
        if matches!(status, 401 | 403 | 410) {
            return Err(Attempt::Expired);
        }
        if run.ranged {
            let range = res.headers().get(reqwest::header::CONTENT_RANGE).and_then(|v| v.to_str().ok()).unwrap_or("");
            if status != 206 || !range.starts_with(&format!("bytes {from}-")) {
                return Err(Attempt::Other(format!("the server answered {status} to a range request")));
            }
        } else if status != 200 {
            return Err(Attempt::Other(format!("the server answered {status}")));
        }
        let mut file = tokio::fs::OpenOptions::new().write(true).open(&run.part).await.map_err(|_| Attempt::Other("could not open the part file".into()))?;
        file.seek(SeekFrom::Start(from)).await.map_err(|_| Attempt::Other("could not seek in the part file".into()))?;
        let mut buf: Vec<u8> = Vec::with_capacity(WRITE_BUF);
        let mut left = end - from;
        loop {
            let chunk = tokio::select! {
                c = res.chunk() => c,
                _ = run.cancel.cancelled() => {
                    self.write(run, &mut file, &mut buf, done).await?;
                    return Err(Attempt::Cancelled);
                }
            };
            match chunk {
                Ok(Some(bytes)) => {
                    let take = (bytes.len() as u64).min(left) as usize;
                    buf.extend_from_slice(&bytes[..take]);
                    left -= take as u64;
                    if buf.len() >= WRITE_BUF || left == 0 {
                        self.write(run, &mut file, &mut buf, done).await?;
                    }
                    if left == 0 {
                        return Ok(());
                    }
                }
                Ok(None) => return self.write(run, &mut file, &mut buf, done).await,
                Err(e) => {
                    self.write(run, &mut file, &mut buf, done).await?;
                    return Err(Attempt::Other(net(e)));
                }
            }
        }
    }

    /// Writes and flushes the buffer, then counts it, so the sidecar never claims unwritten bytes.
    async fn write(&self, run: &Run, file: &mut tokio::fs::File, buf: &mut Vec<u8>, done: &AtomicU64) -> Result<(), Attempt> {
        if buf.is_empty() {
            return Ok(());
        }
        file.write_all(buf).await.map_err(|_| Attempt::Other("could not write to the disk".into()))?;
        file.flush().await.map_err(|_| Attempt::Other("could not write to the disk".into()))?;
        let n = buf.len() as u64;
        done.fetch_add(n, Ordering::Relaxed);
        run.done.fetch_add(n, Ordering::Relaxed);
        self.count_today(n);
        buf.clear();
        Ok(())
    }
}

pub fn size_text(bytes: u64) -> String {
    let units = ["B", "KB", "MB", "GB", "TB"];
    let mut v = bytes as f64;
    let mut i = 0;
    while v >= 1024.0 && i < units.len() - 1 {
        v /= 1024.0;
        i += 1;
    }
    if i < 2 || v >= 100.0 { format!("{} {}", v.round(), units[i]) } else { format!("{v:.1} {}", units[i]) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;
    use std::sync::atomic::AtomicUsize;
    use tokio::io::AsyncReadExt;
    use tokio::net::{TcpListener, TcpStream};

    const KB: u64 = 1024;

    #[test]
    fn split_respects_min_and_max() {
        let mb = 1 << 20;
        assert_eq!(split(100 * mb, 8, 8 * mb).len(), 8);
        assert_eq!(split(20 * mb, 8, 8 * mb).len(), 2);
        assert_eq!(split(5 * mb, 8, 8 * mb), vec![Segment { start: 0, end: 5 * mb, done: 0 }]);
        assert_eq!(split(1, 8, 8 * mb).len(), 1);
        for (size, max) in [(100 * mb + 7, 8), (17 * mb, 8), (64 * mb - 1, 3), (999_999_999, 16)] {
            let s = split(size, max, 8 * mb);
            assert!(s.len() <= max);
            assert_eq!(s[0].start, 0);
            assert_eq!(s.last().unwrap().end, size);
            assert!(s.windows(2).all(|w| w[0].end == w[1].start));
            assert!(s.len() == 1 || s.iter().all(|g| g.end - g.start >= 8 * mb));
        }
    }

    #[test]
    fn free_names() {
        let taken = ["a/x.iso", "a/x (1).iso"];
        let got = free_name(Path::new("a/x.iso"), |p| taken.iter().any(|t| Path::new(t) == p));
        assert_eq!(got, Path::new("a/x (2).iso"));
        assert_eq!(free_name(Path::new("a/readme"), |p| p == Path::new("a/readme")), Path::new("a/readme (1)"));
    }

    /// A tiny HTTP/1.1 file server on 127.0.0.1. Each link is `/f/<n>`, where `n` counts the links handed out.
    struct Server {
        data: Vec<u8>,
        ranges: bool,
        etag: Mutex<String>,
        /// Links that answer 410 to everything except the probe.
        expired: Mutex<HashSet<String>>,
        fail: bool,
        slow: bool,
        active: AtomicUsize,
        max_active: AtomicUsize,
    }

    impl Server {
        fn new(data: Vec<u8>) -> Self {
            Server { data, ranges: true, etag: Mutex::new("\"v1\"".into()), expired: Mutex::new(HashSet::new()), fail: false, slow: false, active: AtomicUsize::new(0), max_active: AtomicUsize::new(0) }
        }
    }

    async fn serve(srv: Arc<Server>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            while let Ok((sock, _)) = listener.accept().await {
                let srv = srv.clone();
                tokio::spawn(async move {
                    let _ = answer(&srv, sock).await;
                });
            }
        });
        format!("http://{addr}")
    }

    async fn answer(srv: &Server, mut sock: TcpStream) -> std::io::Result<()> {
        let mut head = Vec::new();
        let mut byte = [0u8; 1];
        while !head.ends_with(b"\r\n\r\n") {
            if sock.read(&mut byte).await? == 0 {
                return Ok(());
            }
            head.push(byte[0]);
        }
        // Counted from a full request on, so a connection opened ahead of time is not a download.
        let now = srv.active.fetch_add(1, Ordering::SeqCst) + 1;
        srv.max_active.fetch_max(now, Ordering::SeqCst);
        let result = respond(srv, &mut sock, &head).await;
        srv.active.fetch_sub(1, Ordering::SeqCst);
        result
    }

    async fn respond(srv: &Server, sock: &mut TcpStream, head: &[u8]) -> std::io::Result<()> {
        let head = String::from_utf8_lossy(head).to_string();
        assert!(!head.to_ascii_lowercase().contains("authorization"), "the download client sent an auth header");
        let path = head.split_whitespace().nth(1).unwrap_or("").to_string();
        let range = head.lines().find_map(|l| l.to_ascii_lowercase().strip_prefix("range: bytes=").map(str::to_string));
        let probe = range.as_deref() == Some("0-0");
        let etag = srv.etag.lock().unwrap().clone();
        let total = srv.data.len() as u64;
        let expired = srv.expired.lock().unwrap().contains(&path);
        let (status, body, extra) = if expired && !probe {
            ("410 Gone", &srv.data[..0], String::new())
        } else if srv.fail && !probe {
            ("500 Internal Server Error", &srv.data[..0], String::new())
        } else if let (true, Some(r)) = (srv.ranges, &range) {
            let (a, b) = r.split_once('-').unwrap();
            let a: u64 = a.parse().unwrap();
            let b: u64 = b.parse::<u64>().unwrap_or(total - 1).min(total - 1);
            ("206 Partial Content", &srv.data[a as usize..=b as usize], format!("Content-Range: bytes {a}-{b}/{total}\r\n"))
        } else {
            ("200 OK", &srv.data[..], String::new())
        };
        let head = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nETag: {etag}\r\n{extra}Connection: close\r\n\r\n", body.len());
        sock.write_all(head.as_bytes()).await?;
        for chunk in body.chunks(16 * KB as usize) {
            if srv.slow && !probe {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
            sock.write_all(chunk).await?;
        }
        sock.shutdown().await
    }

    /// Hands out `<base>/f/0`, `<base>/f/1`... and counts the calls.
    fn links(base: String, calls: Arc<AtomicUsize>) -> Links {
        Arc::new(move |_, _| {
            let n = calls.fetch_add(1, Ordering::SeqCst);
            let url = format!("{base}/f/{n}");
            Box::pin(async move { Ok(url) })
        })
    }

    struct Temp(PathBuf);

    impl Temp {
        fn new(name: &str) -> Self {
            let p = std::env::temp_dir().join(format!("torbox-client-test-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&p);
            std::fs::create_dir_all(&p).unwrap();
            Temp(p)
        }
    }

    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn data(len: u64) -> Vec<u8> {
        (0..len).map(|i| (i * 31 % 251) as u8).collect()
    }

    fn cfg(per_file: usize) -> Config {
        Config { per_file, min_segment: 256 * KB, backoff: Duration::from_millis(5) }
    }

    struct Rig {
        dl: Arc<Downloader>,
        rx: mpsc::UnboundedReceiver<Event>,
        lines: Vec<(&'static str, String)>,
    }

    fn rig(base: &str, calls: &Arc<AtomicUsize>, cfg: Config, cap: usize) -> Rig {
        let (tx, rx) = mpsc::unbounded_channel();
        Rig { dl: Downloader::new(links(base.into(), calls.clone()), cfg, cap, tx), rx, lines: Vec::new() }
    }

    impl Rig {
        async fn wait(&mut self, what: &str, f: impl Fn(&[View]) -> bool) {
            let until = Instant::now() + Duration::from_secs(30);
            while !f(&self.dl.views()) {
                assert!(Instant::now() < until, "timed out waiting for {what}: {:?}", self.dl.views());
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
            while let Ok(e) = self.rx.try_recv() {
                if let Event::Journal(k, t) = e {
                    assert!(!t.contains("http") && !t.contains("127.0.0.1"), "a journal line holds an address: {t}");
                    self.lines.push((k, t));
                }
            }
        }

        fn has(&self, kind: &str, text: &str) -> bool {
            self.lines.iter().any(|(k, t)| *k == kind && t.contains(text))
        }
    }

    fn all(state: State) -> impl Fn(&[View]) -> bool {
        move |v| !v.is_empty() && v.iter().all(|j| j.state == state)
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn multi_connection_bytes_match() {
        let tmp = Temp::new("multi");
        let src = data(2048 * KB + 123);
        let base = serve(Arc::new(Server::new(src.clone()))).await;
        let calls = Arc::new(AtomicUsize::new(0));
        let mut r = rig(&base, &calls, cfg(8), 16);
        r.dl.add(1, "t", 10, "f.bin", tmp.0.join("f.bin"), 0).await;
        r.wait("done", all(State::Done)).await;
        assert_eq!(std::fs::read(tmp.0.join("f.bin")).unwrap(), src);
        assert!(!tmp.0.join("f.bin.part").exists() && !tmp.0.join("f.bin.part.json").exists());
        assert_eq!(r.dl.views()[0].connections, 8);
        assert!(r.has("add", "8 connections") && r.has("done", "8 connections"), "{:?}", r.lines);
        assert_eq!(calls.load(Ordering::SeqCst), 1);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn pause_and_resume() {
        let tmp = Temp::new("pause");
        let src = data(4096 * KB);
        let base = serve(Arc::new(Server { slow: true, ..Server::new(src.clone()) })).await;
        let calls = Arc::new(AtomicUsize::new(0));
        let mut r = rig(&base, &calls, cfg(4), 16);
        r.dl.add(1, "t", 10, "f.bin", tmp.0.join("f.bin"), 0).await;
        r.wait("some bytes", |v| v[0].done > 0).await;
        r.dl.pause(1, 10);
        let dl = r.dl.clone();
        r.wait("paused and stopped", move |_| !still_running(&dl)).await;
        let side = std::fs::read_to_string(tmp.0.join("f.bin.part.json")).unwrap();
        assert!(!side.contains("http"));
        let saved: Sidecar = serde_json::from_str(&side).unwrap();
        let done: u64 = saved.segments.iter().map(|s| s.done).sum();
        assert!(done > 0 && done < src.len() as u64, "{done}");
        assert_eq!(done, r.dl.views()[0].done);
        r.dl.resume(1, 10).await;
        r.wait("done", all(State::Done)).await;
        assert_eq!(std::fs::read(tmp.0.join("f.bin")).unwrap(), src);
        assert_eq!(calls.load(Ordering::SeqCst), 2, "resume asks for a fresh link");
    }

    /// True while some download task is still running, even if it is already marked paused.
    fn still_running(dl: &Downloader) -> bool {
        dl.jobs.lock().unwrap().values().any(|j| j.running)
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn resume_after_restart() {
        let tmp = Temp::new("restart");
        let src = data(4096 * KB);
        let base = serve(Arc::new(Server { slow: true, ..Server::new(src.clone()) })).await;
        let calls = Arc::new(AtomicUsize::new(0));
        let mut r = rig(&base, &calls, cfg(4), 16);
        r.dl.add(1, "t", 10, "sub/f.bin", tmp.0.join("sub").join("f.bin"), 0).await;
        r.wait("some bytes", |v| v[0].done > 512 * KB).await;
        r.dl.pause(1, 10);
        let dl = r.dl.clone();
        r.wait("paused and stopped", move |_| !still_running(&dl)).await;
        let records = r.dl.records();
        let before = r.dl.views()[0].done;
        drop(r);

        // A new downloader, as after an app restart, rebuilt from the saved records and the sidecar.
        let mut r = rig(&base, &calls, cfg(4), 16);
        r.dl.restore(records);
        assert_eq!(r.dl.views()[0].state, State::Paused);
        assert_eq!(r.dl.views()[0].done, before);
        r.dl.resume(1, 10).await;
        r.wait("done", all(State::Done)).await;
        assert_eq!(std::fs::read(tmp.0.join("sub").join("f.bin")).unwrap(), src);
        assert!(!r.has("warn", "starting it over"), "{:?}", r.lines);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn changed_validator_starts_over() {
        let tmp = Temp::new("validator");
        let src = data(4096 * KB);
        let srv = Arc::new(Server { slow: true, ..Server::new(src.clone()) });
        let base = serve(srv.clone()).await;
        let calls = Arc::new(AtomicUsize::new(0));
        let mut r = rig(&base, &calls, cfg(4), 16);
        r.dl.add(1, "t", 10, "f.bin", tmp.0.join("f.bin"), 0).await;
        r.wait("some bytes", |v| v[0].done > 0).await;
        r.dl.pause(1, 10);
        let dl = r.dl.clone();
        r.wait("paused and stopped", move |_| !still_running(&dl)).await;
        *srv.etag.lock().unwrap() = "\"v2\"".into();
        r.dl.resume(1, 10).await;
        r.wait("done", all(State::Done)).await;
        assert!(r.has("warn", "starting it over"), "{:?}", r.lines);
        assert_eq!(std::fs::read(tmp.0.join("f.bin")).unwrap(), src);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn no_range_support_uses_one_connection() {
        let tmp = Temp::new("norange");
        let src = data(1024 * KB + 5);
        let base = serve(Arc::new(Server { ranges: false, ..Server::new(src.clone()) })).await;
        let calls = Arc::new(AtomicUsize::new(0));
        let mut r = rig(&base, &calls, cfg(8), 16);
        r.dl.add(1, "t", 10, "f.bin", tmp.0.join("f.bin"), src.len() as u64).await;
        r.wait("done", all(State::Done)).await;
        assert_eq!(std::fs::read(tmp.0.join("f.bin")).unwrap(), src);
        assert_eq!(r.dl.views()[0].connections, 1);
        assert!(r.has("warn", "did not honor ranges"), "{:?}", r.lines);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn expired_link_gets_one_fresh_link() {
        let tmp = Temp::new("expired");
        let src = data(2048 * KB);
        let srv = Arc::new(Server::new(src.clone()));
        srv.expired.lock().unwrap().insert("/f/0".into());
        let base = serve(srv).await;
        let calls = Arc::new(AtomicUsize::new(0));
        let mut r = rig(&base, &calls, cfg(8), 16);
        r.dl.add(1, "t", 10, "f.bin", tmp.0.join("f.bin"), 0).await;
        r.wait("done", all(State::Done)).await;
        assert_eq!(std::fs::read(tmp.0.join("f.bin")).unwrap(), src);
        assert_eq!(calls.load(Ordering::SeqCst), 2, "8 segments saw the expired link, one fresh link was asked for");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn repeated_failures_end_in_failed() {
        let tmp = Temp::new("fail");
        let base = serve(Arc::new(Server { fail: true, ..Server::new(data(1024 * KB)) })).await;
        let calls = Arc::new(AtomicUsize::new(0));
        let mut r = rig(&base, &calls, cfg(2), 16);
        r.dl.add(1, "t", 10, "f.bin", tmp.0.join("f.bin"), 0).await;
        r.wait("failed", all(State::Failed)).await;
        let v = &r.dl.views()[0];
        assert!(v.error.as_deref().unwrap().contains("500"), "{:?}", v.error);
        assert!(r.has("warn", "f.bin failed"));
        assert!(!tmp.0.join("f.bin").exists());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn global_cap_is_never_exceeded() {
        let tmp = Temp::new("cap");
        let src = data(2048 * KB);
        let srv = Arc::new(Server { slow: true, ..Server::new(src.clone()) });
        let base = serve(srv.clone()).await;
        let calls = Arc::new(AtomicUsize::new(0));
        let mut r = rig(&base, &calls, cfg(4), 5);
        for id in 0..3 {
            r.dl.add(1, "t", id, "f.bin", tmp.0.join(format!("f{id}.bin")), 0).await;
        }
        r.wait("all done", |v| v.len() == 3 && v.iter().all(|j| j.state == State::Done)).await;
        let max = srv.max_active.load(Ordering::SeqCst);
        assert!(max <= 5 && max >= 4, "max connections {max}");
        for id in 0..3 {
            assert_eq!(std::fs::read(tmp.0.join(format!("f{id}.bin"))).unwrap(), src);
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn existing_file_is_not_overwritten() {
        let tmp = Temp::new("exists");
        let src = data(512 * KB);
        std::fs::write(tmp.0.join("f.bin"), b"keep me").unwrap();
        let base = serve(Arc::new(Server::new(src.clone()))).await;
        let calls = Arc::new(AtomicUsize::new(0));
        let mut r = rig(&base, &calls, cfg(2), 16);
        r.dl.add(1, "t", 10, "f.bin", tmp.0.join("f.bin"), 0).await;
        r.wait("done", all(State::Done)).await;
        assert_eq!(std::fs::read(tmp.0.join("f.bin")).unwrap(), b"keep me");
        assert_eq!(std::fs::read(tmp.0.join("f (1).bin")).unwrap(), src);
        assert!(r.has("done", "f (1).bin saved"), "{:?}", r.lines);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn remove_can_delete_the_part_file() {
        let tmp = Temp::new("remove");
        let base = serve(Arc::new(Server { slow: true, ..Server::new(data(4096 * KB)) })).await;
        let calls = Arc::new(AtomicUsize::new(0));
        let mut r = rig(&base, &calls, cfg(4), 16);
        r.dl.add(1, "t", 10, "f.bin", tmp.0.join("f.bin"), 0).await;
        r.wait("some bytes", |v| v[0].done > 0).await;
        r.dl.remove(1, 10, true).await;
        assert!(r.dl.views().is_empty());
        assert!(!tmp.0.join("f.bin.part").exists() && !tmp.0.join("f.bin.part.json").exists());
    }
}
