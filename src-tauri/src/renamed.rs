// The app had another name and identifier before 0.3.0. On the first start under the new one its
// settings folder moves over, so settings, downloads, the journal and the wallpaper carry on.
// The key moves in `auth.rs`, the magnet link registration in `handler::refresh`.

use std::path::Path;

pub const OLD_ID: &str = "app.torboxclient.desktop";
pub const ID: &str = "app.hakobu.desktop";

fn has_data(dir: &Path) -> bool {
    dir.join("settings.json").exists() || dir.join("state.json").exists()
}

/// Moves what is in `old` into `dir`, unless `dir` already holds settings. True when something moved.
fn adopt(old: &Path, dir: &Path) -> bool {
    if has_data(dir) {
        return false;
    }
    let Ok(entries) = std::fs::read_dir(old) else { return false };
    let _ = std::fs::create_dir_all(dir);
    let mut moved = false;
    for e in entries.flatten() {
        moved |= std::fs::rename(e.path(), dir.join(e.file_name())).is_ok();
    }
    let _ = std::fs::remove_dir(old);
    moved
}

/// Run once at start, before settings load. True on the start that moved the old folder in.
/// A copy running under another identifier (a dev copy) leaves the old folder alone.
pub fn move_in(identifier: &str, dir: &Path) -> bool {
    let Some(old) = dir.parent().map(|p| p.join(OLD_ID)) else { return false };
    if identifier != ID || !old.is_dir() || has_data(dir) {
        return false;
    }
    // Both versions would resume the same downloads and write the same part files.
    if old_running() {
        tell("An earlier version of this app is still running. Quit it from its tray menu, then start hakobu again, so your settings and downloads move over.");
        std::process::exit(0);
    }
    adopt(&old, dir)
}

#[cfg(windows)]
#[link(name = "kernel32")]
unsafe extern "system" {
    fn OpenMutexW(access: u32, inherit: i32, name: *const u16) -> *mut std::ffi::c_void;
    fn CloseHandle(handle: *mut std::ffi::c_void) -> i32;
}

#[cfg(windows)]
#[link(name = "user32")]
unsafe extern "system" {
    fn MessageBoxW(owner: *mut std::ffi::c_void, text: *const u16, caption: *const u16, kind: u32) -> i32;
}

#[cfg(windows)]
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

/// The single-instance plugin holds a mutex named after the identifier while the app runs.
#[cfg(windows)]
fn old_running() -> bool {
    const SYNCHRONIZE: u32 = 0x0010_0000;
    let handle = unsafe { OpenMutexW(SYNCHRONIZE, 0, wide(&format!("{OLD_ID}-sim")).as_ptr()) };
    if handle.is_null() {
        return false;
    }
    unsafe { CloseHandle(handle) };
    true
}

// The dialog plugin's blocking dialogs wait on the event loop, which is not running yet at this point.
#[cfg(windows)]
fn tell(text: &str) {
    const MB_ICONINFORMATION: u32 = 0x40;
    unsafe { MessageBoxW(std::ptr::null_mut(), wide(text).as_ptr(), wide("hakobu").as_ptr(), MB_ICONINFORMATION) };
}

#[cfg(not(windows))]
fn old_running() -> bool {
    false
}

#[cfg(not(windows))]
fn tell(_text: &str) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn old_folder_moves_in_once_and_never_over_existing_settings() {
        let root = std::env::temp_dir().join(format!("hakobu-test-renamed-{}", std::process::id()));
        let (old, dir) = (root.join("old"), root.join("new"));
        std::fs::create_dir_all(old.join("wallpaper")).unwrap();
        std::fs::write(old.join("settings.json"), "{\"cap\":4}").unwrap();
        std::fs::write(old.join("wallpaper").join("a.png"), "x").unwrap();
        // An empty new folder is no reason to skip.
        std::fs::create_dir_all(&dir).unwrap();

        assert!(adopt(&old, &dir));
        assert_eq!(std::fs::read_to_string(dir.join("settings.json")).unwrap(), "{\"cap\":4}");
        assert!(dir.join("wallpaper").join("a.png").exists());
        assert!(!old.exists());

        std::fs::create_dir_all(&old).unwrap();
        std::fs::write(old.join("settings.json"), "{\"cap\":9}").unwrap();
        assert!(!adopt(&old, &dir));
        assert_eq!(std::fs::read_to_string(dir.join("settings.json")).unwrap(), "{\"cap\":4}");
        assert!(old.join("settings.json").exists());

        // A dev copy under another identifier never takes the real folder.
        let other = root.join("other");
        assert!(!move_in("app.hakobu.devcopy", &other));
        std::fs::remove_dir_all(&root).unwrap();
    }
}
