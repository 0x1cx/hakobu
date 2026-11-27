// Settings and the app state file, both JSON in the app config folder. Neither ever holds
// the key or a URL.

use crate::downloader::Record;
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

/// Written next to the file and renamed over it, so a crash never leaves half a file.
pub fn save<T: Serialize>(path: &Path, value: &T) {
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
