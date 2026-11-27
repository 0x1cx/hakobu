use crate::downloader::Downloader;
use crate::settings::{Pick, Settings};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Instant;

/// A device sign-in in progress. Lives only in Rust: the UI sees the 6-digit code alone.
pub struct Device {
    pub id: u64,
    pub device_code: String,
    pub interval: u64,
    pub expires: Instant,
    pub page: String,
}

/// One journal line. Never holds a URL or the key.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Entry {
    pub at: u64,
    pub kind: String,
    pub text: String,
}

impl Entry {
    pub fn new(at: u64, kind: &str, text: &str) -> Self {
        Entry { at, kind: kind.into(), text: no_links(text) }
    }
}

/// Text for the journal, the state file and notifications: any word that looks like a link is
/// replaced, so a link an error message might carry is never kept or shown.
pub fn no_links(text: &str) -> String {
    text.split(' ').map(|w| if w.contains("://") { "[link]" } else { w }).collect::<Vec<_>>().join(" ")
}

pub const JOURNAL_LEN: usize = 200;

pub struct AppState {
    pub http: reqwest::Client,
    pub device: Mutex<Option<Device>>,
    pub next_device: Mutex<u64>,
    pub dl: Arc<Downloader>,
    pub settings: Mutex<Settings>,
    pub settings_file: PathBuf,
    pub state_file: PathBuf,
    /// The OS Downloads folder, used when no folder is set.
    pub default_dir: PathBuf,
    pub picks: Mutex<Vec<Pick>>,
    /// Newest first.
    pub journal: Mutex<VecDeque<Entry>>,
    /// The copied wallpaper image lives here, the only folder the asset protocol may read.
    pub wallpaper_dir: PathBuf,
    /// A checked magnet link the app was started with, until the UI takes it.
    pub magnet_in: Mutex<Option<String>>,
}

impl AppState {
    pub fn download_dir(&self) -> PathBuf {
        self.settings.lock().unwrap().download_dir.clone().unwrap_or_else(|| self.default_dir.clone())
    }

    /// Saves picks, downloads, today's byte count and the journal to the app state file.
    pub fn save(&self) {
        // The snapshot is taken inside the lock, so the newest one is always written last.
        static SAVING: Mutex<()> = Mutex::new(());
        let _one = SAVING.lock().unwrap_or_else(|e| e.into_inner());
        let saved = crate::settings::Saved { picks: self.picks.lock().unwrap().clone(), downloads: self.dl.records(), today: self.dl.today(), journal: self.journal.lock().unwrap().iter().cloned().collect() };
        crate::settings::save(&self.state_file, &saved);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_never_reach_the_journal() {
        assert_eq!(no_links("big.mkv failed: no download link: error sending request for https://cdn.example/f?token=abc"), "big.mkv failed: no download link: error sending request for [link]");
        assert_eq!(Entry::new(1, "warn", "see (http://x.example/a) now").text, "see [link] now");
        assert_eq!(no_links("plain text · 2 files"), "plain text · 2 files");
    }
}
