mod api;
mod auth;
mod commands;
mod downloader;
mod handler;
mod magnet;
mod paths;
mod settings;
mod state;
mod window;

use api::ApiError;
use downloader::{Config, Downloader, Event, Links, State};
use settings::{Saved, Settings};
use state::{AppState, Entry, JOURNAL_LEN};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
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

/// Turns downloader events into journal lines and UI events, saves the state file on changes,
/// and sends progress about 4 times a second while something is saving.
async fn forward(app: AppHandle, mut rx: UnboundedReceiver<Event>) {
    let mut tick = tokio::time::interval(Duration::from_millis(250));
    let mut ticks = 0u32;
    loop {
        tokio::select! {
            ev = rx.recv() => {
                let state = app.state::<AppState>();
                match ev {
                    None => break,
                    Some(Event::Journal(kind, text)) => {
                        let entry = Entry { at: downloader::now_ms(), kind, text };
                        let mut journal = state.journal.lock().unwrap();
                        journal.push_front(entry.clone());
                        journal.truncate(JOURNAL_LEN);
                        drop(journal);
                        let _ = app.emit("journal", entry);
                    }
                    Some(Event::Changed) => {
                        state.save();
                        let _ = app.emit("dl-progress", commands::progress(&state));
                    }
                }
            }
            _ = tick.tick() => {
                let state = app.state::<AppState>();
                if state.dl.any_active() {
                    let _ = app.emit("dl-progress", commands::progress(&state));
                    // Today's byte count is saved now and then, so a crash loses little of it.
                    ticks += 1;
                    if ticks % 40 == 0 {
                        state.save();
                    }
                }
            }
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // First, so a second launch hands its arguments over and quits before anything else starts.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
            }
            if let Some(m) = handler::incoming(args) {
                let _ = app.emit("magnet", m);
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .on_webview_event(commands::on_webview_event)
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            let settings_file = dir.join("settings.json");
            let state_file = dir.join("state.json");
            let settings = settings::load::<Settings>(&settings_file).clamped();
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
                journal: Mutex::new(Default::default()),
                wallpaper_dir: app.path().app_data_dir()?.join("wallpaper"),
                magnet_in: Mutex::new(handler::incoming(std::env::args())),
            });
            tauri::async_runtime::spawn(forward(app.handle().clone(), rx));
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
            window::resize_window,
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
            commands::take_magnet,
            commands::open_default_apps,
            commands::note_cached,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
