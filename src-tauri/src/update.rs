// Updates from the GitHub releases. The endpoint and the public key come from the updater section
// of tauri.conf.json. Debug builds never check, so a dev copy never replaces itself.

use crate::api::ApiError;
use crate::state::AppState;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

const EVERY: Duration = Duration::from_secs(4 * 60 * 60);
/// The latest.json entry for the bare exe. The setup build uses the plugin's default, `windows-x86_64`.
const PORTABLE: &str = "windows-x86_64-portable";

/// A note the UI has not taken yet, for one that came before the page listened.
static NOTE: Mutex<Option<String>> = Mutex::new(None);
/// Versions already told about in this run.
static TOLD: Mutex<Vec<String>> = Mutex::new(Vec::new());

#[derive(Debug, PartialEq)]
pub enum Act {
    Install,
    Tell,
    Nothing,
}

/// At start with nothing downloading the update installs. Otherwise the user is told, once per version.
pub fn decide(at_start: bool, downloading: bool, told: bool) -> Act {
    match (at_start && !downloading, told) {
        (true, _) => Act::Install,
        (false, false) => Act::Tell,
        (false, true) => Act::Nothing,
    }
}

fn available(version: &str) -> String {
    format!("version {version} is available · restart to update")
}

/// An installed copy has the NSIS uninstaller next to its exe. The portable build is the bare exe.
pub fn portable(exe: &Path) -> bool {
    !exe.with_file_name("uninstall.exe").exists()
}

fn old_exe(exe: &Path) -> PathBuf {
    exe.with_extension("old.exe")
}

/// Puts `bytes` in place of the exe, which stays as `<name>.old.exe` until the next start. A running
/// exe can be renamed but not overwritten. On any failure the old exe is back in its place.
pub fn swap(exe: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let new = exe.with_extension("new.exe");
    let old = old_exe(exe);
    let _ = std::fs::remove_file(&old);
    let undo = |e| {
        let _ = std::fs::remove_file(&new);
        Err(e)
    };
    if let Err(e) = std::fs::write(&new, bytes) {
        return undo(e);
    }
    if let Err(e) = std::fs::rename(exe, &old) {
        return undo(e);
    }
    if let Err(e) = std::fs::rename(&new, exe) {
        let _ = std::fs::rename(&old, exe);
        return undo(e);
    }
    Ok(())
}

/// Deletes the exe a portable update left behind. The old process may still be exiting, so it tries for a while.
fn remove_old(exe: PathBuf) {
    std::thread::spawn(move || {
        let old = old_exe(&exe);
        for _ in 0..20 {
            if !old.exists() || std::fs::remove_file(&old).is_ok() {
                return;
            }
            std::thread::sleep(Duration::from_millis(500));
        }
    });
}

/// An in-app notice and a journal line.
pub fn note(app: &AppHandle, text: String) {
    app.state::<AppState>().dl.note("update", text.clone());
    *NOTE.lock().unwrap() = Some(text.clone());
    let _ = app.emit("update-note", text);
}

pub fn take_note() -> Option<String> {
    NOTE.lock().unwrap().take()
}

/// A note plus a system notification, once per version.
fn tell(app: &AppHandle, version: &str, text: String) {
    TOLD.lock().unwrap().push(version.into());
    crate::tray::tell(app, "update", &text);
    note(app, text);
}

/// Cleans up after a portable update, then checks at start and every few hours while the switch is on.
pub fn start(app: &AppHandle) {
    let Ok(exe) = std::env::current_exe() else { return };
    remove_old(exe);
    if cfg!(debug_assertions) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut at_start = true;
        loop {
            if app.state::<AppState>().settings.lock().unwrap().check_updates {
                round(&app, at_start).await;
            }
            at_start = false;
            tokio::time::sleep(EVERY).await;
        }
    });
}

async fn check(app: &AppHandle) -> tauri_plugin_updater::Result<Option<Update>> {
    let mut builder = app.updater_builder();
    if std::env::current_exe().is_ok_and(|exe| portable(&exe)) {
        builder = builder.target(PORTABLE);
    }
    builder.build()?.check().await
}

// A failed check says nothing: the next one tries again.
async fn round(app: &AppHandle, at_start: bool) {
    let Ok(Some(update)) = check(app).await else { return };
    let v = update.version.clone();
    let told = TOLD.lock().unwrap().contains(&v);
    match decide(at_start, app.state::<AppState>().dl.any_active(), told) {
        Act::Install => {
            if let Err(text) = install(app, &update).await {
                tell(app, &v, text);
            }
        }
        Act::Tell => tell(app, &v, available(&v)),
        Act::Nothing => {}
    }
}

/// Downloads the update, which checks its signature, installs it and restarts. Gives the note to show when it could not.
async fn install(app: &AppHandle, update: &Update) -> Result<(), String> {
    let v = &update.version;
    let bytes = update.download(|_, _| {}, || {}).await.map_err(|_| available(v))?;
    let state = app.state::<AppState>();
    // A download may have started meanwhile.
    if state.dl.any_active() {
        return Err(available(v));
    }
    let exe = std::env::current_exe().map_err(|_| available(v))?;
    if portable(&exe) {
        swap(&exe, &bytes).map_err(|_| format!("version {v} is available · get it from the releases page"))?;
        app.request_restart();
        return Ok(());
    }
    state.save();
    // On success this starts the installer and exits; the installer starts the app again.
    update.install(bytes).map_err(|_| available(v))
}

/// The "check now" button. It only tells, also when the switch is off.
pub async fn check_now(app: &AppHandle) -> Result<String, ApiError> {
    if cfg!(debug_assertions) {
        return Ok("dev builds do not update".into());
    }
    match check(app).await {
        Ok(Some(update)) => Ok(available(&update.version)),
        Ok(None) => Ok("up to date".into()),
        Err(_) => Err(ApiError::local("LOCAL", "could not check for updates")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn installs_only_at_start_with_nothing_downloading() {
        assert_eq!(decide(true, false, false), Act::Install);
        assert_eq!(decide(true, true, false), Act::Tell);
        assert_eq!(decide(false, false, false), Act::Tell);
        assert_eq!(decide(false, false, true), Act::Nothing);
        assert_eq!(decide(false, true, true), Act::Nothing);
    }

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hakobu-update-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn swaps_the_exe_and_keeps_the_old_one() {
        let dir = temp("swap");
        let exe = dir.join("hakobu.exe");
        std::fs::write(&exe, b"old").unwrap();
        std::fs::write(dir.join("hakobu.old.exe"), b"older").unwrap();
        let portable_before = portable(&exe);
        let ok = swap(&exe, b"new");
        let files = (std::fs::read(&exe).unwrap(), std::fs::read(dir.join("hakobu.old.exe")).unwrap(), dir.join("hakobu.new.exe").exists());
        std::fs::write(dir.join("uninstall.exe"), b"").unwrap();
        let installed = !portable(&exe);
        let _ = std::fs::remove_dir_all(&dir);
        assert!(ok.is_ok() && portable_before && installed);
        assert_eq!(files, (b"new".to_vec(), b"old".to_vec(), false));
    }

    #[test]
    fn a_failed_swap_leaves_the_old_exe() {
        let dir = temp("fail");
        let exe = dir.join("hakobu.exe");
        std::fs::write(&exe, b"old").unwrap();
        // A folder that cannot be removed where the old exe would go makes the rename fail.
        std::fs::create_dir_all(dir.join("hakobu.old.exe").join("x")).unwrap();
        let failed = swap(&exe, b"new").is_err();
        let files = (std::fs::read(&exe).unwrap(), dir.join("hakobu.new.exe").exists());
        let _ = std::fs::remove_dir_all(&dir);
        assert!(failed);
        assert_eq!(files, (b"old".to_vec(), false));
    }
}
