// The tray icon and its menu, closing to the tray, and the system notifications for finished
// and failed downloads.

use crate::downloader::{self, Record, State};
use crate::state::{AppState, no_links};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Window, WindowEvent};
use tauri_plugin_notification::NotificationExt;

pub const IDLE: &str = "hakobu · idle";

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let item = |id: &str, text: &str| MenuItem::with_id(app, id, text, true, None::<&str>);
    let menu = Menu::with_items(app, &[&item("show", "show window")?, &item("pause", "pause all")?, &item("resume", "resume all")?, &PredefinedMenuItem::separator(app)?, &item("quit", "quit")?])?;
    TrayIconBuilder::with_id("main")
        .icon(tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?)
        .tooltip(IDLE)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, ev| match ev.id().as_ref() {
            "show" => show(app),
            "pause" => {
                let state = app.state::<AppState>();
                for r in state.dl.records().into_iter().filter(|r| matches!(r.state, State::Queued | State::Saving)) {
                    state.dl.pause(r.torrent_id, r.file_id);
                }
            }
            "resume" => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    let state = app.state::<AppState>();
                    for r in state.dl.records().into_iter().filter(|r| r.state == State::Paused) {
                        state.dl.resume(r.torrent_id, r.file_id).await;
                    }
                });
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, ev| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
                show(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

pub fn show(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

/// The tray tooltip: the total speed while something is saving, else idle.
pub fn tooltip(speed: Option<f64>) -> String {
    match speed {
        Some(s) => format!("hakobu · ↓ {}/s", downloader::size_text(s as u64)),
        None => IDLE.into(),
    }
}

pub fn set_tooltip(app: &AppHandle, text: &str) {
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_tooltip(Some(text));
    }
}

static TOLD: AtomicBool = AtomicBool::new(false);

/// Closing the window while something downloads hides it to the tray, if the setting says so.
/// The first time in a run, a notification says where the app went.
pub fn on_window_event(win: &Window, ev: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = ev else { return };
    let state = win.state::<AppState>();
    if !state.settings.lock().unwrap().close_to_tray || !state.dl.any_active() {
        return;
    }
    api.prevent_close();
    let _ = win.hide();
    if !TOLD.swap(true, Ordering::Relaxed) {
        send(win.app_handle(), "still downloading", "hakobu keeps going in the tray. quit from the tray menu.");
    }
}

fn send(app: &AppHandle, title: &str, body: &str) {
    let _ = app.notification().builder().title(title).body(no_links(body)).show();
}

/// Notifications are off, or the window is in front.
fn quiet(app: &AppHandle) -> bool {
    !app.state::<AppState>().settings.lock().unwrap().notifications || app.get_webview_window("main").is_some_and(|w| w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false))
}

/// A notification that follows the same rules as the download ones.
pub fn tell(app: &AppHandle, title: &str, body: &str) {
    if !quiet(app) {
        send(app, title, body);
    }
}

/// Notifies about finished and failed downloads, unless notifications are off or the window is in front.
pub fn notify(app: &AppHandle, before: &Seen, now: &[Record]) {
    if quiet(app) {
        return;
    }
    let state = app.state::<AppState>();
    // Only the folder's own name, never its full path.
    let folder = state.download_dir().file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    for (title, body) in news(before, now, &folder) {
        send(app, &title, &body);
    }
}

pub type Seen = HashMap<(i64, i64), State>;

pub fn seen(records: &[Record]) -> Seen {
    records.iter().map(|r| ((r.torrent_id, r.file_id), r.state)).collect()
}

/// What changed since `before` that is worth a notification: a torrent whose files are now all
/// saved, and each file that just failed for good. Gives (title, body) pairs.
pub fn news(before: &Seen, now: &[Record], folder: &str) -> Vec<(String, String)> {
    let newly = |r: &Record, s: State| r.state == s && before.get(&(r.torrent_id, r.file_id)) != Some(&s);
    let mut out = Vec::new();
    for r in now.iter().filter(|r| newly(r, State::Failed)) {
        let file = r.name.rsplit(['/', '\\']).next().unwrap_or(&r.name);
        out.push(("download failed".into(), format!("{file}: {}", r.error.as_deref().unwrap_or("it stopped"))));
    }
    let mut torrents: Vec<i64> = now.iter().filter(|r| newly(r, State::Done)).map(|r| r.torrent_id).collect();
    torrents.sort();
    torrents.dedup();
    for id in torrents {
        let files: Vec<&Record> = now.iter().filter(|r| r.torrent_id == id).collect();
        if files.iter().all(|r| r.state == State::Done) {
            let n = files.len();
            let place = if folder.is_empty() { String::new() } else { format!(" in {folder}") };
            out.push(("all files saved".into(), format!("{} · {n} {}{place}", files[0].torrent_name, if n == 1 { "file" } else { "files" })));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rec(torrent_id: i64, file_id: i64, state: State) -> Record {
        Record { torrent_id, file_id, torrent_name: format!("torrent {torrent_id}"), name: format!("folder/file {file_id}.mkv"), path: "x".into(), size: 1, state, error: (state == State::Failed).then(|| "the server kept failing".into()), done_at: None }
    }

    #[test]
    fn tells_when_a_torrent_is_all_saved() {
        let before = seen(&[rec(1, 1, State::Done), rec(1, 2, State::Saving), rec(2, 1, State::Saving)]);
        // Torrent 1 has every file saved now; torrent 2 still has one saving.
        let now = [rec(1, 1, State::Done), rec(1, 2, State::Done), rec(2, 1, State::Done), rec(2, 2, State::Saving)];
        assert_eq!(news(&before, &now, "Downloads"), [("all files saved".to_string(), "torrent 1 · 2 files in Downloads".to_string())]);
        // Nothing new: no second notification.
        assert!(news(&seen(&now), &now, "Downloads").is_empty());
    }

    #[test]
    fn tells_once_when_a_file_fails() {
        let before = seen(&[rec(1, 1, State::Saving)]);
        let now = [rec(1, 1, State::Failed), rec(3, 1, State::Failed)];
        assert_eq!(news(&before, &now, ""), [("download failed".to_string(), "file 1.mkv: the server kept failing".to_string()), ("download failed".to_string(), "file 1.mkv: the server kept failing".to_string())]);
        assert!(news(&seen(&now), &now, "").is_empty());
        // Restored downloads that were already done or failed say nothing at start.
        let restored = [rec(4, 1, State::Done), rec(5, 1, State::Failed)];
        assert!(news(&seen(&restored), &restored, "").is_empty());
    }

    #[test]
    fn tooltip_text() {
        assert_eq!(tooltip(None), "hakobu · idle");
        assert_eq!(tooltip(Some(52.4 * 1024.0 * 1024.0)), "hakobu · ↓ 52.4 MB/s");
    }
}
