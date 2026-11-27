mod api;
mod auth;
mod commands;
mod magnet;
mod state;
mod window;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(state::AppState::new())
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
