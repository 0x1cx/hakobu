// Settings and the app state file, both JSON in the app config folder. Neither ever holds
// the key or a URL.

use crate::downloader::{MAX_CAP, MAX_PER_FILE, Record};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::path::{Path, PathBuf};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// None means the OS Downloads folder.
    pub download_dir: Option<PathBuf>,
    pub per_file: usize,
    pub cap: usize,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { download_dir: None, per_file: 8, cap: 16 }
    }
}

impl Settings {
    /// The limits `set_connections` uses, for a hand-edited or damaged file.
    pub fn clamped(mut self) -> Self {
        self.per_file = self.per_file.clamp(1, MAX_PER_FILE);
        self.cap = self.cap.clamp(1, MAX_CAP);
        self
    }
}

/// Files picked on a torrent TorBox is still fetching. No file ids means all files.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Pick {
    pub torrent_id: i64,
    pub torrent_name: String,
    pub file_ids: Vec<i64>,
}

/// What survives a restart besides the settings: picks, downloads, and today's byte count.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Saved {
    pub picks: Vec<Pick>,
    pub downloads: Vec<Record>,
    pub today: (String, u64),
}

pub fn load<T: DeserializeOwned + Default>(path: &Path) -> T {
    std::fs::read(path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// Written next to the file and renamed over it, so a crash never leaves half a file. One save
/// at a time, since saves from two threads would share the temp file.
pub fn save<T: Serialize>(path: &Path, value: &T) {
    static SAVING: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _one = SAVING.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let tmp = path.with_extension("json.tmp");
    if let Ok(bytes) = serde_json::to_vec_pretty(value) {
        if std::fs::write(&tmp, bytes).is_ok() {
            let _ = std::fs::rename(&tmp, path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_limits_on_load() {
        let s = Settings { download_dir: None, per_file: 0, cap: usize::MAX }.clamped();
        assert_eq!((s.per_file, s.cap), (1, MAX_CAP));
        let s = Settings { download_dir: None, per_file: 1000, cap: 0 }.clamped();
        assert_eq!((s.per_file, s.cap), (MAX_PER_FILE, 1));
    }

    #[test]
    fn saves_from_many_threads_leave_a_whole_file() {
        let dir = std::env::temp_dir().join(format!("torbox-client-test-save-{}", std::process::id()));
        let path = dir.join("state.json");
        let threads: Vec<_> = (0..8)
            .map(|i| {
                let path = path.clone();
                std::thread::spawn(move || {
                    for n in 0..40 {
                        save(&path, &Saved { today: (format!("day {i}"), n), ..Default::default() });
                    }
                })
            })
            .collect();
        threads.into_iter().for_each(|t| t.join().unwrap());
        let saved: Result<Saved, _> = serde_json::from_slice(&std::fs::read(&path).unwrap());
        let tmp_left = path.with_extension("json.tmp").exists();
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(saved.unwrap().today.1, 39);
        assert!(!tmp_left);
    }
}
