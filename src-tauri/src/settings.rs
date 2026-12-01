// Settings and the app state file, both JSON in the app config folder. Neither ever holds
// the key or a URL.

use crate::downloader::{MAX_CAP, MAX_PER_FILE, Record};
use crate::handler::Registration;
use crate::state::Entry;
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::path::{Path, PathBuf};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// None means the OS Downloads folder.
    pub download_dir: Option<PathBuf>,
    pub per_file: usize,
    pub cap: usize,
    pub look: Look,
    pub magnet_handler: bool,
    /// Kept while the handler is on, so turning it off can put back what was there before.
    pub magnet_registration: Option<Registration>,
    /// Closing the window while something downloads keeps the app in the tray. Off: closing always quits.
    pub close_to_tray: bool,
    /// System notifications when a torrent's files are all saved or one fails.
    pub notifications: bool,
    /// Update checks at start and every few hours.
    pub check_updates: bool,
    /// The version that ran last, so the first start after an update can say so.
    pub last_version: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { download_dir: None, per_file: 8, cap: 16, look: Look::default(), magnet_handler: false, magnet_registration: None, close_to_tray: true, notifications: true, check_updates: true, last_version: None }
    }
}

/// How the window looks. The UI owns these values and maps unknown ones to its defaults.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Look {
    /// `scene`, `image` or `none`.
    pub wallpaper: String,
    /// File name of the copied image in the wallpaper folder of the app data dir.
    pub image: Option<String>,
    /// `mica`, `acrylic` or `none`.
    pub effect: String,
    /// Panel blur in px.
    pub blur: u32,
    /// Dim overlay strength in percent.
    pub dim: u32,
    /// A theme id from `src/themes.ts`, such as `tokyo-night`. The UI maps an unknown one to its default.
    pub theme: String,
    /// A theme hue name (`violet`, `pink`, `cyan`, `blue`, `green`, `yellow`, `orange`, `red`), which follows the theme, or a `#rrggbb` color, which stays fixed. The UI checks it.
    pub accent: String,
    pub kaomoji: bool,
    pub intro: bool,
}

impl Default for Look {
    fn default() -> Self {
        Look { wallpaper: "scene".into(), image: None, effect: "mica".into(), blur: 20, dim: 30, theme: "tokyo-night".into(), accent: "violet".into(), kaomoji: true, intro: true }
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

/// What survives a restart besides the settings: picks, downloads, today's byte count, and the journal (newest first).
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Saved {
    pub picks: Vec<Pick>,
    pub downloads: Vec<Record>,
    pub today: (String, u64),
    pub journal: Vec<Entry>,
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
        let s = Settings { per_file: 0, cap: usize::MAX, ..Default::default() }.clamped();
        assert_eq!((s.per_file, s.cap), (1, MAX_CAP));
        let s = Settings { per_file: 1000, cap: 0, ..Default::default() }.clamped();
        assert_eq!((s.per_file, s.cap), (MAX_PER_FILE, 1));
    }

    #[test]
    fn saves_from_many_threads_leave_a_whole_file() {
        let dir = std::env::temp_dir().join(format!("hakobu-test-save-{}", std::process::id()));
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

    fn temp(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("hakobu-settings-{name}-{}", std::process::id())).join("settings.json")
    }

    #[test]
    fn round_trip() {
        let path = temp("round");
        let mut s = Settings::default();
        s.cap = 24;
        s.look.theme = "catppuccin-mocha".into();
        s.look.blur = 8;
        s.magnet_handler = true;
        s.magnet_registration = Some(Registration { previous: None, command: "\"app.exe\" \"%1\"".into() });
        s.close_to_tray = false;
        s.notifications = false;
        save(&path, &s);
        let back: Settings = load(&path);
        assert_eq!(back.cap, 24);
        assert_eq!(back.look, s.look);
        assert!(back.magnet_handler);
        assert_eq!(back.magnet_registration, s.magnet_registration);
        assert!(!back.close_to_tray && !back.notifications);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn journal_survives_a_restart() {
        let path = temp("journal").with_file_name("state.json");
        let journal: Vec<Entry> = (0..3).map(|i| Entry::new(i, "done", &format!("file {i} saved"))).collect();
        save(&path, &Saved { journal, ..Default::default() });
        let back: Saved = load(&path);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
        assert_eq!(back.journal.iter().map(|e| (e.at, e.kind.as_str(), e.text.as_str())).collect::<Vec<_>>(), [(0, "done", "file 0 saved"), (1, "done", "file 1 saved"), (2, "done", "file 2 saved")]);
    }

    #[test]
    fn missing_and_unknown_fields() {
        let path = temp("fields");
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        // A file from an older version, plus a field from a newer one.
        std::fs::write(&path, r#"{"per_file":4,"look":{"theme":"catppuccin-mocha","later":1},"later":{"x":true}}"#).unwrap();
        let s: Settings = load(&path);
        assert_eq!((s.per_file, s.cap), (4, 16));
        assert_eq!(s.look.theme, "catppuccin-mocha");
        assert_eq!(s.look.wallpaper, "scene");
        assert!(s.look.kaomoji && s.look.intro);
        assert!(!s.magnet_handler);
        assert!(s.magnet_registration.is_none());
        assert!(s.close_to_tray && s.notifications);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn broken_file_gives_defaults() {
        let path = temp("broken");
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, b"{not json").unwrap();
        let s: Settings = load(&path);
        assert_eq!(s.look, Look::default());
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }
}
