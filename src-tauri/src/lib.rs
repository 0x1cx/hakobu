mod api;
mod auth;
mod commands;
mod downloader;
mod handler;
mod magnet;
mod paths;
mod renamed;
mod settings;
mod state;
mod tray;
mod update;

use api::ApiError;
use downloader::{Config, Downloader, Event, Links, State};
use settings::{Saved, Settings};
use state::{AppState, Entry, JOURNAL_LEN};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, RunEvent};
use tokio::sync::mpsc::UnboundedReceiver;

/// Download links come from `requestdl`. The link carries a secret, so it goes straight to the downloader and nowhere else.
fn links(http: reqwest::Client) -> Links {
    Arc::new(move |torrent_id, file_id| {
        let http = http.clone();
        Box::pin(async move {
            let url = api::request_dl(&http, &auth::require()?, torrent_id, file_id).await?;
            if !url.starts_with("https://") {
                return Err(ApiError::local("BAD_LINK", "torbox sent a download link that is not https"));
            }
            Ok(url)
        })
    })
}

/// Turns downloader events into journal lines, notifications and UI events, saves the state file on
/// changes, and sends progress about 4 times a second while something is saving. The tray tooltip
/// shows the total speed, updated once a second.
async fn forward(app: AppHandle, mut rx: UnboundedReceiver<Event>) {
    let mut tick = tokio::time::interval(Duration::from_millis(250));
    let mut ticks = 0u32;
    let mut seen = tray::seen(&app.state::<AppState>().dl.records());
    let mut tip = tray::IDLE.to_string();
    loop {
        tokio::select! {
            ev = rx.recv() => {
                let state = app.state::<AppState>();
                match ev {
                    None => break,
                    Some(Event::Journal(kind, text)) => {
                        let entry = Entry::new(downloader::now_ms(), kind, &text);
                        let mut journal = state.journal.lock().unwrap();
                        journal.push_front(entry.clone());
                        journal.truncate(JOURNAL_LEN);
                        drop(journal);
                        state.save();
                        let _ = app.emit("journal", entry);
                    }
                    Some(Event::Changed) => {
                        state.save();
                        let records = state.dl.records();
                        tray::notify(&app, &seen, &records);
                        seen = tray::seen(&records);
                        let _ = app.emit("dl-progress", commands::progress(&state));
                    }
                }
            }
            _ = tick.tick() => {
                let state = app.state::<AppState>();
                ticks += 1;
                let active = state.dl.any_active();
                let mut speed = None;
                if active {
                    let p = commands::progress(&state);
                    speed = Some(p.jobs.iter().map(|j| j.speed).sum());
                    let _ = app.emit("dl-progress", p);
                    // Today's byte count is saved now and then, so a crash loses little of it.
                    if ticks % 40 == 0 {
                        state.save();
                    }
                }
                if ticks % 4 == 0 {
                    let text = tray::tooltip(speed);
                    if text != tip {
                        tray::set_tooltip(&app, &text);
                        tip = text;
                    }
                }
            }
        }
    }
}

/// Rounds the window itself on Windows 11, so the native blur gets the same corners as the page. Windows
/// picks the radius. Older Windows refuses the attribute and keeps a square blur.
#[cfg(windows)]
fn round_corners(win: &tauri::WebviewWindow) {
    #[link(name = "dwmapi")]
    unsafe extern "system" {
        fn DwmSetWindowAttribute(hwnd: *mut std::ffi::c_void, attribute: u32, value: *const std::ffi::c_void, size: u32) -> i32;
    }
    const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
    const DWMWA_BORDER_COLOR: u32 = 34;
    const DWMWCP_ROUND: u32 = 2;
    const DWMWA_COLOR_NONE: u32 = 0xFFFF_FFFE;
    let Ok(hwnd) = win.hwnd() else { return };
    // Without the second one Windows draws its own thin border around the rounded window.
    for (attribute, value) in [(DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND), (DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE)] {
        unsafe { DwmSetWindowAttribute(hwnd.0 as _, attribute, (&raw const value).cast(), 4) };
    }
}

#[cfg(not(windows))]
fn round_corners(_win: &tauri::WebviewWindow) {}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    // Before anything can ask for the key.
    auth::init(&context.config().identifier);
    tauri::Builder::default()
        // First, so a second launch hands its arguments over and quits before anything else starts.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            tray::show(app);
            if let Some(m) = handler::incoming(args) {
                let _ = app.emit("magnet", m);
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .on_webview_event(commands::on_webview_event)
        .on_window_event(tray::on_window_event)
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            let renamed = renamed::move_in(&app.config().identifier, &dir);
            let settings_file = dir.join("settings.json");
            let state_file = dir.join("state.json");
            let mut settings = settings::load::<Settings>(&settings_file).clamped();
            // A moved portable exe points the handler at itself again, while the switch is on.
            if let Some(reg) = settings.magnet_registration.as_ref().filter(|_| settings.magnet_handler).and_then(|r| handler::refresh(app.handle(), r, renamed)) {
                settings.magnet_registration = Some(reg);
                settings::save(&settings_file, &settings);
            }
            let version = app.package_info().version.to_string();
            let updated = settings.last_version.as_ref().is_some_and(|v| *v != version);
            if settings.last_version.as_ref() != Some(&version) {
                settings.last_version = Some(version.clone());
                settings::save(&settings_file, &settings);
            }
            let saved: Saved = settings::load(&state_file);
            let http = api::client();
            let (tx, rx) = tokio::sync::mpsc::unbounded_channel();
            let dl = Downloader::new(links(http.clone()), Config { per_file: settings.per_file, ..Config::default() }, settings.cap, tx);
            // Done downloads stay in the queue for the rest of the day they finished.
            let today = downloader::local_day();
            dl.restore(saved.downloads.into_iter().filter(|r| r.state != State::Done || r.done_at.is_some_and(|t| downloader::day_of(t) == today)).collect());
            dl.restore_today(&saved.today.0, saved.today.1);
            let default_dir = app.path().download_dir().or_else(|_| app.path().home_dir())?;
            app.manage(AppState {
                http,
                device: Mutex::new(None),
                next_device: Mutex::new(0),
                dl,
                settings: Mutex::new(settings),
                settings_file,
                state_file,
                default_dir,
                picks: Mutex::new(saved.picks),
                journal: Mutex::new(saved.journal.iter().take(JOURNAL_LEN).map(|e| Entry::new(e.at, &e.kind, &e.text)).collect()),
                wallpaper_dir: app.path().app_data_dir()?.join("wallpaper"),
                magnet_in: Mutex::new(handler::incoming(std::env::args())),
            });
            tray::setup(app.handle())?;
            if let Some(win) = app.get_webview_window("main") {
                round_corners(&win);
            }
            tauri::async_runtime::spawn(forward(app.handle().clone(), rx));
            if updated {
                update::note(app.handle(), format!("updated to {version}"));
            }
            update::start(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::has_key,
            commands::sign_in_start,
            commands::sign_in_open,
            commands::sign_in_wait,
            commands::sign_in_cancel,
            commands::set_key,
            commands::clear_key,
            commands::me,
            commands::list_torrents,
            commands::check_magnets,
            commands::add_magnet,
            commands::add_torrent_file,
            commands::pick_torrents,
            commands::control,
            commands::downloads,
            commands::journal,
            commands::picks,
            commands::get_files,
            commands::pick_later,
            commands::pause_torrent,
            commands::resume_torrent,
            commands::remove_local,
            commands::open_download,
            commands::settings,
            commands::pick_download_dir,
            commands::open_download_dir,
            commands::set_connections,
            commands::set_look,
            commands::pick_wallpaper,
            commands::set_magnet_handler,
            commands::set_behavior,
            commands::take_magnet,
            commands::open_default_apps,
            commands::note_cached,
            commands::check_update,
            commands::take_update_note,
        ])
        .build(context)
        .expect("error while running tauri application")
        .run(|app, ev| {
            if let RunEvent::Exit = ev {
                if let Some(state) = app.try_state::<AppState>() {
                    state.save();
                }
            }
        });
}
